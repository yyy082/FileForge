/**
 * 图片引擎:基于 sharp(npm 原生包,免系统依赖)。
 * 负责图片目标格式的转换与默认质量参数。
 */
import sharp from 'sharp'
import type { ImageFormat } from '../formats.js'

export interface ImageConvertOptions {
  /** 0-100,影响有损格式质量 */
  quality?: number
  /** avif 压缩 effort 0-9 */
  effort?: number
}

export async function convertImage(
  input: string,
  output: string,
  targetExt: ImageFormat,
  opts: ImageConvertOptions = {},
): Promise<void> {
  const q = opts.quality
  switch (targetExt) {
    case 'jpeg':
      // 透明图片转 jpeg 会失真,白底压平更符合直觉
      await sharp(input)
        .flatten({ background: { r: 255, g: 255, b: 255 } })
        .jpeg({ quality: q ?? 82 })
        .toFile(output)
      break
    case 'png':
      await sharp(input).png({ compressionLevel: 6 }).toFile(output)
      break
    case 'webp':
      await sharp(input).webp({ quality: q ?? 82, effort: opts.effort }).toFile(output)
      break
    case 'avif':
      await sharp(input)
        .avif({ quality: q ?? 50, effort: opts.effort ?? 4 })
        .toFile(output)
      break
    case 'gif':
      // sharp 输出静态 gif;动画 gif 输入默认只取第一帧(M3 再做动画处理)
      await sharp(input).gif().toFile(output)
      break
    case 'tiff':
      await sharp(input).tiff({ compression: 'lzw' }).toFile(output)
      break
    default: {
      const _exhaustive: never = targetExt
      throw new Error(`不支持的图片目标格式: ${String(_exhaustive)}`)
    }
  }
}
