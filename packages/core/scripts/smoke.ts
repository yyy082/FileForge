/**
 * M1 冒烟测试:全自动生成样本 → 真实转换 → 断言输出存在。
 * 运行: npm run smoke
 */
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, access, rm } from 'node:fs/promises'
import sharp from 'sharp'
import { runFfmpeg } from '../src/engines/ffmpeg.js'
import { convertFile, sniffFile, inferParams } from '../src/index.js'
import type { ProgressEvent } from '../src/index.js'

const tmp = await mkdtemp(path.join(os.tmpdir(), 'fileforge-'))
const results: string[] = []

async function step(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn()
    results.push(`✅ ${label}`)
  } catch (err) {
    results.push(`❌ ${label} -> ${(err as Error).message}`)
    throw err
  }
}

// 1. 生成测试图片(PNG)→ 转 webp
const pngPath = path.join(tmp, 'sample.png')
await sharp({
  create: { width: 320, height: 200, channels: 4, background: { r: 200, g: 60, b: 90, alpha: 1 } },
}).png().toFile(pngPath)

let webpPath = ''
await step('图片 png→webp', async () => {
  const info = await sniffFile(pngPath)
  if (info.kind !== 'image') throw new Error(`嗅探应为 image,实际 ${info.kind}`)
  const r = await convertFile(pngPath, 'webp', tmp)
  webpPath = r.outputPath
  await access(webpPath)
})

// 2. 生成测试视频(FFmpeg testsrc 视频 + sine 音频)→ 转 webm
const mp4Path = path.join(tmp, 'sample.mp4')
await runFfmpeg([
  '-y',
  '-f', 'lavfi', '-i', 'testsrc=duration=1:size=320x240:rate=10',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1',
  '-shortest',
  '-pix_fmt', 'yuv420p',
  '-c:v', 'libx264',
  '-c:a', 'aac',
  mp4Path,
])

let webmPath = ''
await step('视频 mp4→webm', async () => {
  const info = await sniffFile(mp4Path)
  if (info.kind !== 'video') throw new Error(`嗅探应为 video,实际 ${info.kind}`)
  const r = await convertFile(mp4Path, 'webm', tmp)
  webmPath = r.outputPath
  await access(webmPath)
})

// 3. 音频抽取:从视频转 mp3(验证 audio 路径)
let mp3Path = ''
await step('视频→音频 mp3', async () => {
  const r = await convertFile(mp4Path, 'mp3', tmp)
  mp3Path = r.outputPath
  await access(mp3Path)
})

// 4. 不合法目标应报错
await step('非法目标报错', async () => {
  let threw = false
  try {
    await convertFile(pngPath, 'mp4', tmp)
  } catch {
    threw = true
  }
  if (!threw) throw new Error('应拒绝 image→mp4')
})

// 5. M3.1 参数自动推断:分辨率→CRF、质量倾向→CRF/码率、默认音频码率
const imgInfo = await sniffFile(pngPath)
const vidInfo = await sniffFile(mp4Path)
await step('推断:低分辨率视频默认 CRF=30', () => {
  const p = inferParams(vidInfo, 'mp4')
  if (p.crf !== 30) throw new Error(`320x240 应推断 CRF=30,实际 ${p.crf}`)
})
await step('推断:质量 100 → CRF=18', () => {
  const p = inferParams(vidInfo, 'mp4', { quality: 100 })
  if (p.crf !== 18) throw new Error(`质量 100 应 CRF=18,实际 ${p.crf}`)
})
await step('推断:音频默认 192k', () => {
  const p = inferParams(vidInfo, 'mp3')
  if (p.audioBitrate !== '192k') throw new Error(`mp3 默认应 192k,实际 ${p.audioBitrate}`)
})
await step('推断:avif 小图 effort=4', () => {
  const p = inferParams(imgInfo, 'avif')
  if (p.imageEffort !== 4) throw new Error(`320px 宽应 effort=4,实际 ${p.imageEffort}`)
})

// 6. M3.3 进度回调:图片路径应收到 started→done,ffmpeg 路径应收到编码百分比
await step('进度:图片转换收到 started/done', async () => {
  const events: ProgressEvent[] = []
  await convertFile(pngPath, 'webp', tmp, { onProgress: (e) => events.push(e) })
  if (events.length < 2) throw new Error(`图片应至少收到 2 个进度事件,实际 ${events.length}`)
  const last = events[events.length - 1]
  if (last.percent !== 100) throw new Error(`最后事件应为 100%,实际 ${last.percent}`)
})
await step('进度:ffmpeg 转码收到百分比事件', async () => {
  const events: ProgressEvent[] = []
  await convertFile(mp4Path, 'webm', tmp, { onProgress: (e) => events.push(e) })
  const encoding = events.filter((e) => e.percent !== null)
  if (encoding.length < 2) throw new Error(`ffmpeg 应收到至少 2 个带百分比事件,实际 ${encoding.length}`)
  const last = events[events.length - 1]
  if (last.percent !== 100) throw new Error(`最后事件应为 100%,实际 ${last.percent}`)
})

console.log(results.join('\n'))
console.log(`\n产物保留在(可直接检查): ${tmp}\n  - ${path.basename(webpPath)}\n  - ${path.basename(webmPath)}\n  - ${path.basename(mp3Path)}`)

// 手动清理可执行: rm -rf <上面的路径>
