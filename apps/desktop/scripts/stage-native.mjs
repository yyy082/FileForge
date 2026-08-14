/**
 * stage-native.mjs — 把 sharp / ffmpeg-static / ffprobe-static 的运行时闭包
 * 从根 node_modules 物理复制到 apps/desktop/node_modules(保持相对布局)。
 *
 * 背景:桌面端是 npm workspace 成员,依赖被 hoist 到根;而 electron-builder
 * 要求被打包的依赖必须物理位于 appDir 内,否则报 "must be under appDir"。
 * 本脚本在打包前把闭包落到 appDir,electron-builder 随后以 npmRebuild=false
 * 打包(不会跑 `npm install --production`,自然也不会爬到 workspace 根去 prune)。
 *
 * 用法:node scripts/stage-native.mjs  (在 apps/desktop 下)
 */
import { createRequire } from 'node:module'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const desktopDir = resolve(scriptDir, '..')
const rootDir = resolve(desktopDir, '../..')
const rootNodeModules = join(rootDir, 'node_modules')
const destNodeModules = join(desktopDir, 'node_modules')

const TOP_DEPS = ['sharp', 'ffmpeg-static', 'ffprobe-static']
// 解析基准必须锚定在根 node_modules,否则二次运行时会把上一次复制的本地副本误当成源
const requireFromRoot = createRequire(join(rootDir, 'package.json'))

function depsOf(pkgDir) {
  const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  return { ...(pkg.dependencies || {}), ...(pkg.optionalDependencies || {}) }
}

// BFS 收集闭包(按真实路径,跳过未安装的其它平台 optional 包)
const seen = new Set()
const collected = []
function enqueue(pkgDir) {
  const real = resolve(pkgDir)
  if (seen.has(real)) return
  seen.add(real)
  collected.push(real)
}

for (const name of TOP_DEPS) {
  let pj
  try {
    pj = requireFromRoot.resolve(`${name}/package.json`)
  } catch {
    throw new Error(`无法从根解析 ${name}:先执行根目录 npm install`)
  }
  enqueue(dirname(resolve(pj)))
}

let head = 0
while (head < collected.length) {
  const dir = collected[head++]
  const req = createRequire(join(dir, 'package.json'))
  for (const depName of Object.keys(depsOf(dir))) {
    try {
      const pj = req.resolve(`${depName}/package.json`)
      enqueue(dirname(resolve(pj)))
    } catch {
      // 平台相关的 optionalDependencies 未安装,跳过
    }
  }
}

// 复制:保持相对 root node_modules 的布局(嵌套依赖也原样保留)
rmSync(destNodeModules, { recursive: true, force: true })
mkdirSync(destNodeModules, { recursive: true })

let copied = 0
for (const dir of collected) {
  const rel = relative(rootNodeModules, dir)
  if (rel.startsWith('..') || resolve(rootNodeModules, rel) !== dir) {
    throw new Error(`闭包包不在根 node_modules 下: ${dir}`)
  }
  const src = join(rootNodeModules, rel)
  if (!existsSync(src)) throw new Error(`源包缺失: ${src}`)
  const dest = join(destNodeModules, rel)
  mkdirSync(dirname(dest), { recursive: true })
  cpSync(src, dest, { recursive: true, force: true })
  copied++
}

// 验证三个顶层依赖从桌面端可解析
const check = createRequire(join(desktopDir, 'package.json'))
const missing = TOP_DEPS.filter((n) => {
  try { check.resolve(`${n}/package.json`); return false } catch { return true }
})
if (missing.length) {
  throw new Error(`复制后仍无法从桌面端解析: ${missing.join(', ')}`)
}

console.log(`stage-native: 已复制 ${copied} 个包到 apps/desktop/node_modules,${TOP_DEPS.join('/')} 均可解析`)
