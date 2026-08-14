/**
 * M1 冒烟测试:全自动生成样本 → 真实转换 → 断言输出存在。
 * 运行: npm run smoke
 */
import os from 'node:os'
import path from 'node:path'
import { mkdtemp, access, rm } from 'node:fs/promises'
import sharp from 'sharp'
import { runFfmpeg } from '../src/engines/ffmpeg.js'
import { convertFile, sniffFile } from '../src/index.js'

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

console.log(results.join('\n'))
console.log(`\n产物保留在(可直接检查): ${tmp}\n  - ${path.basename(webpPath)}\n  - ${path.basename(webmPath)}\n  - ${path.basename(mp3Path)}`)

// 手动清理可执行: rm -rf <上面的路径>
