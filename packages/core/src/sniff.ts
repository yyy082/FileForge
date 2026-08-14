/**
 * 格式嗅探:按文件真实内容(magic bytes + ffprobe)识别类型,不信任扩展名。
 */
import { fileTypeFromFile } from 'file-type'
import ffprobe from 'ffprobe-static'
import { spawn } from 'node:child_process'
import type { MediaKind } from './formats.js'

export interface MediaInfo {
  path: string
  kind: MediaKind
  /** file-type 识别出的 MIME */
  mime?: string
  /** file-type 识别出的扩展名 */
  ext?: string
  /** 以下字段来自 ffprobe(音视频) */
  width?: number
  height?: number
  durationSec?: number
  codec?: string
  streamType?: 'video' | 'audio'
}

/** 用 ffprobe 读取媒体元数据;失败时静默返回空对象(图片/未知文件无此能力) */
function probeWithFfprobe(filePath: string): Promise<Partial<MediaInfo>> {
  return new Promise((resolve) => {
    const child = spawn(ffprobe.path, [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ])
    let out = ''
    child.stdout.on('data', (d: Buffer) => { out += d })
    child.on('error', () => resolve({}))
    child.on('close', () => {
      try {
        const json = JSON.parse(out)
        const streams: Array<{
          codec_type?: string
          codec_name?: string
          width?: number
          height?: number
          duration?: string
        }> = json.streams ?? []
        const first = streams[0]
        const format: { duration?: string } = json.format ?? {}
        resolve({
          width: first?.width,
          height: first?.height,
          durationSec: parseFloat(format?.duration ?? first?.duration ?? '') || undefined,
          codec: first?.codec_name,
          streamType: first?.codec_type === 'video' || first?.codec_type === 'audio' ? first.codec_type : undefined,
        })
      } catch {
        resolve({})
      }
    })
  })
}

export async function sniffFile(filePath: string): Promise<MediaInfo> {
  const ft = await fileTypeFromFile(filePath).catch(() => undefined)
  const probe = await probeWithFfprobe(filePath)

  let kind: MediaKind = 'unknown'
  if (ft) {
    if (ft.mime.startsWith('image/')) kind = 'image'
    else if (ft.mime.startsWith('audio/')) kind = 'audio'
    else if (ft.mime.startsWith('video/')) kind = 'video'
  }
  // file-type 认不出的场景,用 ffprobe 兜底
  if (kind === 'unknown' && probe.streamType) {
    kind = probe.streamType
  }

  return {
    path: filePath,
    kind,
    mime: ft?.mime,
    ext: ft?.ext,
    ...probe,
  }
}
