/**
 * FileForge 后端应用工厂:所有路由 + 静态服务,组装成 Fastify 实例。
 *
 * 纯构造,不监听端口——这样 Electron 主进程可以进程内嵌入(单进程桌面版),
 * dev 脚本 / 独立部署则用 run.ts 负责 listen。
 *
 * 路由:
 * - POST /api/analyze  一次上传一个或多个文件,逐一嗅探返回合法目标格式
 * - POST /api/jobs     立即入队返回 jobId,由任务队列限量并发处理
 * - GET /api/jobs/:id/events  SSE 推送实时进度
 * - GET /api/jobs/:id  轮询兜底
 * - GET /api/download/:id 下载结果
 * - 其余 GET 由 @fastify/static 服务 web 构建产物(单端口,免 CORS)
 */
import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import fastifyStatic from '@fastify/static'
import { sniffFile, validTargets, convertFile } from '@fileforge/core'
import type { MediaInfo, ProgressEvent } from '@fileforge/core'
import { randomUUID } from 'node:crypto'
import { createWriteStream, createReadStream } from 'node:fs'
import { mkdir, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 当前模块所在目录。
 * ESM(独立运行)用 import.meta.url;esbuild 打进 CJS 的桌面版里
 * import.meta 为空,退回 __dirname(两种形态下都有正确的路径)。
 */
function moduleDir(): string {
  const url = (import.meta as unknown as { url?: string }).url
  return url ? path.dirname(fileURLToPath(url)) : __dirname
}

const SERVER_DIR = path.resolve(moduleDir(), '..')
const PROJECT_ROOT = process.env.FILEFORGE_ROOT ?? path.resolve(SERVER_DIR, '..', '..')
const WORK_DIR = process.env.FILEFORGE_WORK_DIR ?? path.join(PROJECT_ROOT, '.work')
const UPLOAD_DIR = path.join(WORK_DIR, 'uploads')
const OUTPUT_DIR = path.join(WORK_DIR, 'outputs')
// web 构建产物位置:dev 指向 apps/web/dist;打包时由桌面主进程注入
const WEB_DIST = process.env.FILEFORGE_WEB_DIST ?? path.resolve(SERVER_DIR, '..', 'web', 'dist')
// 并发转码数:ffmpeg/sharp 都吃 CPU,默认 2 个同时跑,避免拖垮机器
const CONCURRENCY = Number(process.env.FILEFORGE_CONCURRENCY ?? 2)

interface Upload {
  id: string
  path: string
  fileName: string
  size: number
  info: MediaInfo
}

type JobStatus = 'queued' | 'running' | 'done' | 'error'

interface Job {
  id: string
  uploadId: string
  status: JobStatus
  /** 0-100(排队中为 0) */
  progress: number
  inputName: string
  targetExt: string
  outputPath?: string
  outputName?: string
  error?: string
  createdAt: number
  /** SSE 订阅者:收到事件帧直接 write 到客户端 */
  listeners: Set<(frame: string) => void>
}

/** 给某任务的所有 SSE 订阅者广播一条事件(JSON 已序列化) */
function broadcast(job: Job, ev: object): void {
  const frame = `data: ${JSON.stringify(ev)}\n\n`
  for (const send of job.listeners) {
    try {
      send(frame)
    } catch {
      job.listeners.delete(send)
    }
  }
}

export function buildApp(): FastifyInstance {
  const uploads = new Map<string, Upload>()
  const jobs = new Map<string, Job>()
  const queue: string[] = []
  let running = 0

  /** 从队列拉任务执行,直到并发占满或队列清空 */
  function pump(): void {
    while (running < CONCURRENCY && queue.length > 0) {
      const jobId = queue.shift()!
      const job = jobs.get(jobId)
      if (!job) continue
      running++
      void runJob(job, uploads, broadcast).finally(() => {
        running--
        pump()
      })
    }
  }

  const app: FastifyInstance = Fastify({ logger: true })

  void app.register(cors, { origin: true })
  void app.register(multipart, { limits: { fileSize: 1024 * 1024 * 1024 } })

  // POST /api/analyze — 一次上传一个或多个文件,逐一嗅探,返回各自的合法目标格式
  app.post('/api/analyze', async (req, reply) => {
    const results: Array<Record<string, unknown>> = []
    const parts = req.parts()
    for await (const part of parts) {
      // 非文件字段(表单普通字段)已被解析器缓冲,无需处理
      if (part.type !== 'file') continue
      const id = randomUUID()
      const dir = path.join(UPLOAD_DIR, id)
      await mkdir(dir, { recursive: true })
      const filePath = path.join(dir, part.filename)
      await pipeline(part.file, createWriteStream(filePath))

      const info = await sniffFile(filePath)
      const size = (await stat(filePath)).size
      uploads.set(id, { id, path: filePath, fileName: part.filename, size, info })
      results.push({
        uploadId: id,
        fileName: part.filename,
        size,
        kind: info.kind,
        mime: info.mime ?? null,
        detectedExt: info.ext ?? null,
        width: info.width ?? null,
        height: info.height ?? null,
        durationSec: info.durationSec ?? null,
        targets: validTargets(info),
      })
    }
    if (results.length === 0) return reply.code(400).send({ error: '未收到任何文件' })
    return { files: results }
  })

  // POST /api/jobs — 创建转换任务并立即入队(不阻塞请求)
  app.post('/api/jobs', async (req, reply) => {
    const { uploadId, targetExt, quality } = req.body as { uploadId?: string; targetExt?: string; quality?: number }
    if (!uploadId || !targetExt) return reply.code(400).send({ error: '缺少 uploadId 或 targetExt' })
    const upload = uploads.get(uploadId)
    if (!upload) return reply.code(404).send({ error: '上传不存在或已过期' })

    // 入队前预校验目标合法,避免浪费一次转码
    const targets = validTargets(upload.info)
    if (!targets.some((t) => t.ext === targetExt)) {
      return reply.code(400).send({
        error: `不支持将 ${upload.info.kind}(${upload.info.ext ?? '未知'})转为 ${targetExt}`,
      })
    }

    const job: Job = {
      id: randomUUID(),
      uploadId,
      status: 'queued',
      progress: 0,
      inputName: upload.fileName,
      targetExt,
      createdAt: Date.now(),
      listeners: new Set(),
    }
    jobs.set(job.id, job)
    queue.push(job.id)
    pump()
    return { jobId: job.id }
  })

  // GET /api/jobs/:id/events — SSE 实时进度
  app.get('/api/jobs/:id/events', (req, reply) => {
    const job = jobs.get((req.params as { id: string }).id)
    if (!job) return reply.code(404).send({ error: '任务不存在' })

    const res = reply.raw
    reply.hijack()
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    const send = (frame: string) => {
      try {
        res.write(frame)
      } catch {
        /* 客户端已断开 */
      }
    }
    job.listeners.add(send)

    // 首连即推送当前快照,覆盖"任务已结束才连上"的竞态;也兼作断线重连恢复
    send(`data: ${JSON.stringify({ type: 'status', status: job.status, progress: job.progress })}\n\n`)
    if (job.status === 'done') {
      send(`data: ${JSON.stringify({ type: 'done', downloadUrl: `/api/download/${job.id}`, outputName: job.outputName })}\n\n`)
    } else if (job.status === 'error') {
      send(`data: ${JSON.stringify({ type: 'error', error: job.error })}\n\n`)
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n')
      } catch {
        clearInterval(heartbeat)
      }
    }, 25_000)

    req.raw.on('close', () => {
      clearInterval(heartbeat)
      job.listeners.delete(send)
    })
  })

  // GET /api/jobs/:id — 任务状态轮询兜底(不外泄磁盘绝对路径)
  app.get('/api/jobs/:id', async (req, reply) => {
    const job = jobs.get((req.params as { id: string }).id)
    if (!job) return reply.code(404).send({ error: '任务不存在' })
    return {
      id: job.id,
      status: job.status,
      progress: job.progress,
      inputName: job.inputName,
      targetExt: job.targetExt,
      error: job.error ?? null,
      createdAt: job.createdAt,
      downloadUrl: job.status === 'done' ? `/api/download/${job.id}` : null,
    }
  })

  // GET /api/download/:id — 下载转换结果
  app.get('/api/download/:id', async (req, reply) => {
    const job = jobs.get((req.params as { id: string }).id)
    if (!job?.outputPath) return reply.code(404).send({ error: '任务不存在或未完成' })
    reply.header(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(job.outputName ?? 'output')}`,
    )
    return reply.send(createReadStream(job.outputPath))
  })

  // 定期清理过期任务与上传(24h 过期;内存态,后续里程碑可换持久化)
  setInterval(() => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000
    for (const [id, j] of jobs) if (j.createdAt < cutoff) jobs.delete(id)
    for (const [id, u] of uploads) {
      const age = Date.now() - (jobs.get(id)?.createdAt ?? 0)
      if (age < cutoff) uploads.delete(u.id)
    }
  }, 30 * 60 * 1000).unref()

  // 静态服务 web 产物(需在 API 路由之后注册,避免抢占 /api)
  void app.register(fastifyStatic, { root: WEB_DIST })

  return app
}

async function runJob(
  job: Job,
  uploads: Map<string, Upload>,
  emit: (job: Job, ev: object) => void,
): Promise<void> {
  job.status = 'running'
  emit(job, { type: 'status', status: 'running', progress: 0 })
  const upload = uploads.get(job.uploadId)
  if (!upload) {
    job.status = 'error'
    job.error = '上传文件已过期,请重新上传'
    emit(job, { type: 'error', error: job.error })
    return
  }
  try {
    const outDir = path.join(OUTPUT_DIR, job.id)
    await mkdir(outDir, { recursive: true })
    const { outputPath } = await convertFile(upload.path, job.targetExt, outDir, {
      onProgress: (ev: ProgressEvent) => {
        if (ev.percent != null) job.progress = ev.percent
        emit(job, { type: 'progress', percent: ev.percent, stage: ev.stage })
      },
    })
    job.status = 'done'
    job.progress = 100
    job.outputPath = outputPath
    job.outputName = path.basename(outputPath)
    emit(job, { type: 'done', downloadUrl: `/api/download/${job.id}`, outputName: job.outputName })
  } catch (err) {
    job.status = 'error'
    job.error = (err as Error).message
    emit(job, { type: 'error', error: job.error })
  }
}
