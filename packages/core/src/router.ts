/**
 * 引擎路由:根据嗅探结果,给出该文件"能转成什么"的合法目标格式列表。
 * 前端只展示这里的选项——上传 MKV 不会出现"转成 Word"。
 */
import type { MediaInfo } from './sniff.js'
import { IMAGE_FORMATS, AUDIO_FORMATS, VIDEO_FORMATS } from './formats.js'

export interface TargetFormat {
  ext: string
  kind: 'image' | 'audio' | 'video'
}

export function validTargets(info: MediaInfo): TargetFormat[] {
  switch (info.kind) {
    case 'image':
      return IMAGE_FORMATS.map((ext) => ({ ext, kind: 'image' }))
    case 'audio':
      return AUDIO_FORMATS.map((ext) => ({ ext, kind: 'audio' }))
    case 'video':
      // 视频可以转成其他视频格式,也可以抽音频(如 MKV→mp3)
      return [...VIDEO_FORMATS, ...AUDIO_FORMATS].map((ext) => ({
        ext,
        kind: (VIDEO_FORMATS as readonly string[]).includes(ext) ? 'video' : 'audio',
      }))
    default:
      return []
  }
}
