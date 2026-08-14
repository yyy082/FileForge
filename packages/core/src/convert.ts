/**
 * 单文件转换编排:嗅探 → 参数推断 → 路由 → 调用对应引擎。
 * 进度通过 onProgress 回调逐条上报(sharp 图片处理精确进度,ffmpeg 转码实时百分比)。
 */
import path from 'node:path'
import { sniffFile } from './sniff.js'
import type { MediaInfo } from './sniff.js'
import { convertImage } from './engines/sharp.js'
import { convertWithFfmpeg } from './engines/ffmpeg.js'
import { validTargets } from './router.js'
import { isImageFormat, isAudioFormat, isVideoFormat } from './formats.js'
import { inferParams } from './params.js'
import type { ProgressCallback } from './params.js'

export interface ConvertOptions {
  /** 用户质量倾向 0-100;不传则按源文件属性自动推断 */
  quality?: number
  onProgress?: ProgressCallback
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

  // M3:参数自动推断——引擎拿到的都是"算好的"参数,而非硬编码默认值
  const params = inferParams(info, targetExt, { quality: opts.quality })
  const base = path.basename(inputPath, path.extname(inputPath))
  const outputPath = path.join(outDir, `${base}.${targetExt}`)

  // 引擎按"目标格式"分发,而非源类型:
  // - 图片目标只接受图片源
  // - 音频目标接受音频源,也接受视频源(抽音频)
  // - 视频目标只接受视频源
  if (isImageFormat(targetExt)) {
    // sharp 无逐像素进度,percent 传 null,前端显示不确定进度条
    opts.onProgress?.({ percent: null, stage: 'started' })
    await convertImage(inputPath, outputPath, targetExt as never, {
      quality: params.imageQuality,
      effort: params.imageEffort,
    })
    opts.onProgress?.({ percent: 100, stage: 'done' })
  } else if (isAudioFormat(targetExt)) {
    await convertWithFfmpeg(inputPath, outputPath, 'audio', targetExt as never, {
      params,
      durationSec: info.durationSec,
      onProgress: opts.onProgress,
    })
  } else if (isVideoFormat(targetExt)) {
    await convertWithFfmpeg(inputPath, outputPath, 'video', targetExt as never, {
      params,
      durationSec: info.durationSec,
      onProgress: opts.onProgress,
    })
  } else {
    throw new Error(`不支持的目标格式: ${targetExt}`)
  }

  return { outputPath, info }
}
