/**
 * 格式目录:FileForge 支持的全部目标格式。
 *
 * 图片走 sharp,音视频走 FFmpeg。后续里程碑扩展文档(pandoc)。
 */

export type MediaKind = 'image' | 'audio' | 'video' | 'unknown'

/** sharp 支持的图片目标格式 */
export const IMAGE_FORMATS = ['jpeg', 'png', 'webp', 'avif', 'gif', 'tiff'] as const

/** FFmpeg 支持的音频目标格式 */
export const AUDIO_FORMATS = ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac', 'aac'] as const

/** FFmpeg 支持的视频目标格式 */
export const VIDEO_FORMATS = ['mp4', 'webm', 'mkv', 'mov', 'avi', 'gif'] as const

export const ALL_FORMATS = [...IMAGE_FORMATS, ...AUDIO_FORMATS, ...VIDEO_FORMATS] as const

export type ImageFormat = (typeof IMAGE_FORMATS)[number]
export type AudioFormat = (typeof AUDIO_FORMATS)[number]
export type VideoFormat = (typeof VIDEO_FORMATS)[number]

export function isImageFormat(ext: string): ext is ImageFormat {
  return (IMAGE_FORMATS as readonly string[]).includes(ext)
}

export function isAudioFormat(ext: string): ext is AudioFormat {
  return (AUDIO_FORMATS as readonly string[]).includes(ext)
}

export function isVideoFormat(ext: string): ext is VideoFormat {
  return (VIDEO_FORMATS as readonly string[]).includes(ext)
}
