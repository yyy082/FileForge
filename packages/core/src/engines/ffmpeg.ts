/**
 * 音视频引擎:基于 ffmpeg-static(npm 自带的静态 FFmpeg 二进制)。
 * 每个目标格式映射一组默认编码参数;参数推断(预设档位)在 M3 完善。
 */
import ffmpegStatic from 'ffmpeg-static'
import { spawn } from 'node:child_process'
import type { AudioFormat, VideoFormat } from '../formats.js'

export interface FfmpegConvertOptions {
  /** 0-100,映射为码率/CRF(暂未接线,M3 参数推断时启用) */
  quality?: number
}

/** 音频目标格式 → 编码参数 */
const AUDIO_ARGS: Record<AudioFormat, string[]> = {
  mp3: ['-c:a', 'libmp3lame', '-b:a', '192k'],
  m4a: ['-c:a', 'aac', '-b:a', '192k'],
  wav: ['-c:a', 'pcm_s16le'],
  ogg: ['-c:a', 'libvorbis', '-q:a', '4'],
  opus: ['-c:a', 'libopus', '-b:a', '128k'],
  flac: ['-c:a', 'flac'],
  aac: ['-c:a', 'aac', '-b:a', '192k'],
}

/** 视频目标格式 → 编码参数(默认"通用兼容"档,M3 加"高压缩/无损") */
const VIDEO_ARGS: Record<VideoFormat, string[]> = {
  mp4: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart'],
  webm: ['-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '32', '-c:a', 'libopus', '-b:a', '128k'],
  mkv: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-c:a', 'aac', '-b:a', '128k'],
  mov: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k'],
  avi: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-c:a', 'aac', '-b:a', '128k'],
  gif: [], // 视频→gif 走调色板专用分支,见下方
}

/** 跑一条 ffmpeg 命令;stderr 保留尾部用于报错 */
export function runFfmpeg(args: string[]): Promise<void> {
  const bin = ffmpegStatic
  if (!bin) throw new Error('ffmpeg-static 未提供二进制路径')
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args)
    let stderr = ''
    child.stderr.on('data', (d: Buffer) => { stderr += d })
    child.on('error', reject)
    child.on('close', (code: number | null) => {
      if (code === 0) resolve()
      else reject(new Error(`FFmpeg 退出码 ${code}: ${stderr.slice(-600)}`))
    })
  })
}

/** 视频 → gif(调色板法,两步;MVP 用固定帧率与宽度) */
async function videoToGif(input: string, output: string): Promise<void> {
  const vf = 'fps=15,scale=480:-1:flags=lanczos'
  await runFfmpeg(['-y', '-i', input, '-vf', `${vf},palettegen`, '-y', (output + '.pal.png')])
  await runFfmpeg(['-y', '-i', input, '-i', (output + '.pal.png'), '-lavfi', `${vf}[x];[x][1:v]paletteuse`, output])
}

export async function convertWithFfmpeg(
  input: string,
  output: string,
  kind: 'audio' | 'video',
  targetExt: AudioFormat | VideoFormat,
  _opts: FfmpegConvertOptions = {},
): Promise<void> {
  if (kind === 'video' && targetExt === 'gif') {
    await videoToGif(input, output)
    return
  }
  const codecArgs = kind === 'audio' ? AUDIO_ARGS[targetExt as AudioFormat] : VIDEO_ARGS[targetExt as VideoFormat]
  if (!codecArgs) throw new Error(`不支持的${kind}目标格式: ${targetExt}`)
  const mapArgs = kind === 'audio' ? ['-vn'] : []
  await runFfmpeg(['-y', '-i', input, ...mapArgs, ...codecArgs, output])
}
