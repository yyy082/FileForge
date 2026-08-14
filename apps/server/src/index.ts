/**
 * FileForge 后端 API。
 *
 * M2 阶段:上传分析 + 同步转换。任务接口已按"job"形状设计,
 * M3 把转换换成任务队列 + SSE 进度时,前端契约不变。
 */
import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import multipart from '@fastify/multipart'
import { sniffFile, validTargets, convertFile } from '@fileforge/core'
import { randomUUID } from 'node:crypto'
import { createWriteStream, createReadStream } from 'node:fs'
import { mkdir, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const WORK_DIR = process.env.FILEFORGE_WORK_DIR ?? path.join(PROJECT_ROOT, '.work')
const UPLOAD_DIR = path.join(WORK_DIR, 'uploads')
const OUTPUT_DIR = path.join(WORK_DIR, 'outputs')
const HOST = process.env.FILEFORGE_HOST ?? '127.0.0.1'
const PORT = Number(process.env.FILEFORGE_PORT ?? 3000)

interface Upload {
  id: string
  path: string
  fileName: string
  size: number
}

interface Job {
  id: string
  status: 'running' | 'done' | 'error'
  progress: number
  inputName: string
  targetExt: string
  outputPath?: string
  outputName?: string
  error?: string
  createdAt: number
}

const uploads = new Map<string, Upload>()
const jobs = new Map<string, Job>()

const app: FastifyInstance = Fastify({ logger: true })

await app.register(cors, { origin: true })
await app.register(multipart, { limits: { fileSize: 1024 * 1024 * 1024 } })

// POST /api/analyze — 上传文件并嗅探,返回合法目标格式
app.post('/api/analyze', async (req, reply) => {
  const part = await req.file()
  if (!part) return reply.code(400).send({ error: '缺少文件字段 file' })

  const id = randomUUID()
  const dir = path.join(UPLOAD_DIR, id)
  await mkdir(dir, { recursive: true })
  const filePath = path.join(dir, part.filename)
  await pipeline(part.file, createWriteStream(filePath))

  const info = await sniffFile(filePath)
  const size = (await stat(filePath)).size
  uploads.set(id, { id, path: filePath, fileName: part.filename, size })

  return {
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
  }
})

// POST /api/jobs — 创建转换任务(M2 同步执行,任务完成后立即返回)
app.post('/api/jobs', async (req, reply) => {
  const { uploadId, targetExt } = req.body as { uploadId?: string; targetExt?: string }
  if (!uploadId || !targetExt) return reply.code(400).send({ error: '缺少 uploadId 或 targetExt' })
  const upload = uploads.get(uploadId)
  if (!upload) return reply.code(404).send({ error: '上传不存在或已过期' })

  const job: Job = {
    id: randomUUID(),
    status: 'running',
    progress: 0,
    inputName: upload.fileName,
    targetExt,
    createdAt: Date.now(),
  }
  jobs.set(job.id, job)

  try {
    const outDir = path.join(OUTPUT_DIR, job.id)
    await mkdir(outDir, { recursive: true })
    const { outputPath } = await convertFile(upload.path, targetExt, outDir)
    job.status = 'done'
    job.progress = 100
    job.outputPath = outputPath
    job.outputName = path.basename(outputPath)
  } catch (err) {
    job.status = 'error'
    job.error = (err as Error).message
  }

  return { jobId: job.id }
})

// GET /api/jobs/:id — 任务状态(不外泄磁盘绝对路径)
app.get('/api/jobs/:id', async (req, reply) => {
  const job = jobs.get((req.params as { id: string }).id)
  if (!job) return reply.code(404).send({ error: '任务不存在' })

  const payload: Record<string, unknown> = {
    id: job.id,
    status: job.status,
    progress: job.progress,
    inputName: job.inputName,
    targetExt: job.targetExt,
    error: job.error ?? null,
    createdAt: job.createdAt,
    downloadUrl: job.status === 'done' ? `/api/download/${job.id}` : null,
  }
  return payload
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

// 定期清理过期任务与上传(24h 过期;内存态,M3 任务队列化后可换持久化)
setInterval(() => {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  for (const [id, j] of jobs) if (j.createdAt < cutoff) jobs.delete(id)
  for (const [id, u] of uploads) {
    const age = Date.now() - (jobs.get(id)?.createdAt ?? 0)
    if (age < cutoff) uploads.delete(u.id)
  }
}, 30 * 60 * 1000).unref()

await mkdir(UPLOAD_DIR, { recursive: true })
await mkdir(OUTPUT_DIR, { recursive: true })
await app.listen({ host: HOST, port: PORT })
