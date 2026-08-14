/**
 * 音视频引擎:基于 ffmpeg-static(npm 自带的静态 FFmpeg 二进制)。
 *
 * - 编码参数由参数推断层(MediaParams)提供,这里只负责把参数拼成 ffmpeg 参数
 * - 支持实时进度:加 `-progress pipe:1` 解析 out_time,换算成 0-100
 */
import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import type { AudioFormat, VideoFormat } from '../formats.js'
import type { MediaParams, ProgressCallback } from '../params.js'

export interface FfmpegConvertOptions {
  params: MediaParams
  /** 源媒体时长(秒),用于把 out_time 换算成百分比 */
  durationSec?: number
  onProgress?: ProgressCallback
}

/** 音频目标格式 → 编码参数(从推断参数取值,带格式内置默认) */
function buildAudioArgs(format: AudioFormat, p: MediaParams): string[] {
  switch (format) {
    case 'mp3': return ['-c:a', 'libmp3lame', '-b:a', p.audioBitrate ?? '192k']
    case 'm4a': return ['-c:a', 'aac', '-b:a', p.audioBitrate ?? '192k']
    case 'aac': return ['-c:a', 'aac', '-b:a', p.audioBitrate ?? '192k']
    case 'wav': return ['-c:a', 'pcm_s16le']
    case 'ogg': return ['-c:a', 'libvorbis', '-q:a', String(p.audioQuality ?? 4)]
    case 'opus': return ['-c:a', 'libopus', '-b:a', p.audioBitrate ?? '128k']
    case 'flac': return ['-c:a', 'flac']
  }
}

/** 视频目标格式 → 编码参数(VP9 的 CRF 比 x264 高约 9 档才是同一画质) */
function buildVideoArgs(format: VideoFormat, p: MediaParams): string[] {
  const preset = p.preset ?? 'medium'
  const crf = String(p.crf ?? 23)
  const aBit = p.audioBitrate ?? '128k'
  switch (format) {
    case 'mp4':
      return ['-c:v', 'libx264', '-preset', preset, '-crf', crf, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', aBit, '-movflags', '+faststart']
    case 'mkv': case 'mov': case 'avi':
      return ['-c:v', 'libx264', '-preset', preset, '-crf', crf, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', aBit]
    case 'webm':
      return ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String((p.crf ?? 23) + 9), '-c:a', 'libopus', '-b:a', aBit]
    case 'gif':
      return [] // 视频→gif 走调色板专用分支
  }
}

/**
 * 跑一条 ffmpeg 命令。
 * 提供 durationSec + onProgress 时启用 `-progress pipe:1` 实时解析。
 */
export function runFfmpeg(
  args: string[],
  opts: { durationSec?: number; onProgress?: ProgressCallback } = {},
): Promise<void> {
  const bin = ffmpegStatic
  if (!bin) throw new Error('ffmpeg-static 未提供二进制路径')
  const { durationSec, onProgress } = opts
  const trackProgress = !!onProgress && durationSec && durationSec > 0
  const fullArgs = trackProgress ? ['-progress', 'pipe:1', ...args] : args

  return new Promise((resolve, reject) => {
    const child = spawn(bin, fullArgs)
    let stderr = ''

    if (trackProgress) {
      onProgress!({ percent: 0, stage: 'started' })
      child.stdout.on('data', (d: Buffer) => {
        const text = d.toString()
        const m = /out_time_ms=(\d+)/.exec(text)
        if (m) {
          const pct = Math.min(99, Math.round((Number(m[1]) / 1000 / durationSec) * 100))
          if (pct > 0) onProgress!({ percent: pct, stage: 'encoding' })
        }
      })
    }

    child.stderr.on('data', (d: Buffer) => { stderr += d })
    child.on('error', reject)
    child.on('close', (code: number | null) => {
      if (code === 0) {
        if (onProgress) onProgress({ percent: 100, stage: 'done' })
        resolve()
      } else {
        reject(new Error(`FFmpeg 退出码 ${code}: ${stderr.slice(-600)}`))
      }
    })
  })
}

/** 视频 → gif(调色板法两步;palettegen 无进度,第二遍 paletteuse 才有时长可算) */
async function videoToGif(
  input: string,
  output: string,
  p: MediaParams,
  opts: Omit<FfmpegConvertOptions, 'params'>,
): Promise<void> {
  const fps = p.gifFps ?? 15
  const w = p.gifScaleWidth ?? 480
  const vf = `fps=${fps},scale=${w}:-1:flags=lanczos`
  await runFfmpeg(['-y', '-i', input, '-vf', `${vf},palettegen`, (output + '.pal.png')])
  await runFfmpeg(
    ['-y', '-i', input, '-i', (output + '.pal.png'), '-lavfi', `${vf}[x];[x][1:v]paletteuse`, output],
    { durationSec: opts.durationSec, onProgress: opts.onProgress },
  )
}

export async function convertWithFfmpeg(
  input: string,
  output: string,
  kind: 'audio' | 'video',
  targetExt: AudioFormat | VideoFormat,
  opts: FfmpegConvertOptions,
): Promise<void> {
  const { params, durationSec, onProgress } = opts
  if (kind === 'video' && targetExt === 'gif') {
    await videoToGif(input, output, params, { durationSec, onProgress })
    return
  }
  const codecArgs = kind === 'audio' ? buildAudioArgs(targetExt as AudioFormat, params) : buildVideoArgs(targetExt as VideoFormat, params)
  if (!codecArgs) throw new Error(`不支持的${kind}目标格式: ${targetExt}`)
  const mapArgs = kind === 'audio' ? ['-vn'] : []
  await runFfmpeg(['-y', '-i', input, ...mapArgs, ...codecArgs, output], { durationSec, onProgress })
}
