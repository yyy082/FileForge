/**
 * 参数自动推断层:FileForge 的"智能大脑"。
 *
 * 不依赖用户手动调参——根据源文件属性(分辨率、时长、类型)和用户质量倾向,
 * 为每个目标格式推断合理的编码参数(CRF / 码率 / 画质 / effort)。
 * 引擎只消费这里的结果,不内置任何魔法数字。
 */
import type { MediaInfo } from './sniff.js'
import { isImageFormat, isAudioFormat, isVideoFormat } from './formats.js'

/** 转换进度事件;percent 为 null 表示无法精确计算(如 sharp 处理图片) */
export interface ProgressEvent {
  percent: number | null
  stage: 'queued' | 'started' | 'encoding' | 'done'
}

export type ProgressCallback = (ev: ProgressEvent) => void

export interface ConvertPreset {
  /** 用户质量倾向 0-100;不传则按源文件属性自动推断 */
  quality?: number
}

/** 推断出的编码参数(引擎据此拼 ffmpeg/sharp 参数) */
export interface MediaParams {
  /** 图片有损质量 0-100 */
  imageQuality?: number
  /** avif 压缩 effort 0-9(越大越慢越小) */
  imageEffort?: number
  /** 视频 CRF(越小越清晰,体积越大) */
  crf?: number
  /** 视频编码 preset */
  preset?: 'ultrafast' | 'medium' | 'veryslow'
  /** 音频目标码率,如 '192k' */
  audioBitrate?: string
  /** vorbis 等 -q:a 值 */
  audioQuality?: number
  /** 视频→gif 参数 */
  gifFps?: number
  gifScaleWidth?: number
}

/** 用户质量 0-100 → x264 CRF:0→33(小体积),50→26(标准),100→18(高质量) */
function crfFromQuality(q: number): number {
  return Math.max(18, Math.min(33, Math.round(33 - q * 0.15)))
}

/** 无用户倾向时,按分辨率推断 CRF:分辨率越高信息量越大,CRF 应越低以保画质 */
function crfFromResolution(info: MediaInfo): number {
  const px = (info.width ?? 0) * (info.height ?? 0)
  if (px >= 3_686_400) return 21 // 4K
  if (px >= 2_073_600) return 23 // 1080p
  if (px >= 921_600) return 25   // 720p
  if (px >= 307_200) return 28   // 480p
  return 30                      // 更低分辨率
}

/** 质量 0-100 → 有损音频码率:base + (range × q/100) */
function audioBitrateFromQuality(base: number, range: number, q: number): string {
  const kbps = Math.round(base + (range * q) / 100)
  return `${kbps}k`
}

export function inferParams(info: MediaInfo, targetExt: string, preset: ConvertPreset = {}): MediaParams {
  const { quality } = preset

  if (isImageFormat(targetExt)) {
    if (targetExt === 'avif') {
      return {
        imageQuality: quality ?? 50,
        // 大图用更高 effort 换体积,小图低 effort 换速度
        imageEffort: (info.width ?? 0) > 2000 ? 6 : 4,
      }
    }
    if (targetExt === 'gif') return {} // 静态 gif,sharp 默认参数即可
    const p: MediaParams = {}
    if (quality !== undefined) p.imageQuality = quality
    return p
  }

  if (isAudioFormat(targetExt)) {
    if (quality === undefined) {
      // 无用户倾向:各格式给稳定默认值
      switch (targetExt) {
        case 'mp3': return { audioBitrate: '192k' }
        case 'm4a': case 'aac': return { audioBitrate: '192k' }
        case 'opus': return { audioBitrate: '128k' }
        case 'ogg': return { audioQuality: 4 }
        default: return {} // wav / flac 无损
      }
    }
    switch (targetExt) {
      case 'mp3': return { audioBitrate: audioBitrateFromQuality(96, 224, quality) }      // 96k~320k
      case 'm4a': case 'aac': return { audioBitrate: audioBitrateFromQuality(96, 224, quality) }
      case 'opus': return { audioBitrate: audioBitrateFromQuality(48, 208, quality) }     // 48k~256k
      case 'ogg': return { audioQuality: Math.max(0, Math.min(10, Math.round(quality / 10))) }
      default: return {}
    }
  }

  if (isVideoFormat(targetExt)) {
    if (targetExt === 'gif') {
      return { gifFps: 15, gifScaleWidth: 480 }
    }
    return {
      crf: quality === undefined ? crfFromResolution(info) : crfFromQuality(quality),
      preset: 'medium',
      audioBitrate: quality === undefined ? '128k' : audioBitrateFromQuality(96, 128, quality),
    }
  }

  return {}
}
