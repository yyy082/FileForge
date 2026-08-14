/**
 * 单文件转换编排:嗅探 → 路由 → 调用对应引擎。
 * M3 会把参数推断、任务队列接进来;这里是纯同步的核心路径。
 */
import path from 'node:path'
import { sniffFile } from './sniff.js'
import type { MediaInfo } from './sniff.js'
import { convertImage } from './engines/sharp.js'
import { convertWithFfmpeg } from './engines/ffmpeg.js'
import { validTargets } from './router.js'
import { isImageFormat, isAudioFormat, isVideoFormat } from './formats.js'

export interface ConvertOptions {
  quality?: number
}

export interface ConvertResult {
  outputPath: string
  info: MediaInfo
}

export async function convertFile(
  inputPath: string,
  targetExt: string,
  outDir: string,
  opts: ConvertOptions = {},
): Promise<ConvertResult> {
  const info = await sniffFile(inputPath)
  if (info.kind === 'unknown') {
    throw new Error(`无法识别文件类型: ${inputPath}`)
  }

  const targets = validTargets(info)
  if (!targets.some((t) => t.ext === targetExt)) {
    throw new Error(
      `不支持将 ${info.kind}(${info.ext ?? '未知扩展名'})转为 ${targetExt}。可用目标: ${targets.map((t) => t.ext).join(', ')}`,
    )
  }

  const base = path.basename(inputPath, path.extname(inputPath))
  const outputPath = path.join(outDir, `${base}.${targetExt}`)

  // 引擎按"目标格式"分发,而非源类型:
  // - 图片目标只接受图片源
  // - 音频目标接受音频源,也接受视频源(抽音频)
  // - 视频目标只接受视频源
  if (isImageFormat(targetExt)) {
    await convertImage(inputPath, outputPath, targetExt as never, { quality: opts.quality })
  } else if (isAudioFormat(targetExt)) {
    await convertWithFfmpeg(inputPath, outputPath, 'audio', targetExt as never, { quality: opts.quality })
  } else if (isVideoFormat(targetExt)) {
    await convertWithFfmpeg(inputPath, outputPath, 'video', targetExt as never, { quality: opts.quality })
  } else {
    throw new Error(`不支持的目标格式: ${targetExt}`)
  }

  return { outputPath, info }
}
