/**
 * 命令行单文件转换,验证 core 核心路径。
 * 用法: npm run convert -- <输入文件> <目标扩展名> [输出目录]
 */
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
import { sniffFile, convertFile, validTargets } from '../src/index.js'

const [, , input, target, outDir] = process.argv
if (!input || !target) {
  console.error('用法: npm run convert -- <输入文件> <目标扩展名> [输出目录]')
  process.exit(1)
}

const info = await sniffFile(input)
console.log(`识别: ${info.kind}  ${info.mime ?? ''} ${info.ext ? `(${info.ext})` : ''}${info.width ? ` ${info.width}x${info.height}` : ''}`)

const targets = validTargets(info)
if (!targets.some((t) => t.ext === target)) {
  console.error(`不支持将 ${info.kind} 转为 ${target}。可用目标: ${targets.map((t) => t.ext).join(', ')}`)
  process.exit(1)
}

const dir = path.resolve(outDir || '.')
await mkdir(dir, { recursive: true })
const { outputPath } = await convertFile(input, target, dir)
console.log(`完成: ${outputPath}`)
