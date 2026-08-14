/**
 * prepare-winCodeSign.cjs — 预解压 winCodeSign 缓存,绕过 electron-builder 的 symlink bug。
 *
 * 背景:electron-builder 25.1.8 的 app-builder 在解压 winCodeSign-2.6.0.7z 时,
 * 硬编码了 `7za x -snld`。该参数本意是"禁用符号链接存储",但写法错误(正确为
 * `-snl-`),导致它尝试在 Windows 上创建 winCodeSign 包内 darwin/ 目录下的
 * libcrypto.dylib / libssl.dylib 符号链接 —— 普通用户无 SeCreateSymbolicLinkPrivilege
 * 权限,7za 报错返回 exit 2,app-builder 视为致命错误反复重试后放弃。
 *
 * 本脚本用正确的 `-snl-` 参数把 winCodeSign 预解压到 app-builder 的缓存目录
 * (Cache\winCodeSign\winCodeSign-2.6.0),app-builder 检测到缓存已就绪即跳过下载,
 * 不再触发该 bug。这些 darwin .dylib 仅用于 macOS 签名,Windows 打包用不到。
 *
 * 用法:node scripts/prepare-winCodeSign.cjs  (在 apps/desktop 下)
 */
const { spawnSync } = require('node:child_process')
const { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const VERSION = '2.6.0'
const MIRROR = process.env.ELECTRON_BUILDER_BINARIES_MIRROR || 'https://npmmirror.com/mirrors/electron-builder-binaries/'

function cacheRoot() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache')
  }
  return path.join(os.homedir(), '.cache', 'electron-builder')
}

async function main() {
  const finalDir = path.join(cacheRoot(), 'winCodeSign', `winCodeSign-${VERSION}`)
  // 已就绪(含 Windows 打包必需的 rcedit-x64.exe)则直接返回
  if (existsSync(path.join(finalDir, 'rcedit-x64.exe'))) {
    console.log(`prepare-winCodeSign: 缓存已就绪 ${finalDir}`)
    return
  }

  const url = `${MIRROR}winCodeSign-${VERSION}/winCodeSign-${VERSION}.7z`
  console.log(`prepare-winCodeSign: 下载 ${url}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}: ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())

  const tmpDir = path.join(cacheRoot(), 'winCodeSign', `.tmp-${process.pid}`)
  const tmp7z = path.join(cacheRoot(), 'winCodeSign', `.tmp-${process.pid}.7z`)
  mkdirSync(path.dirname(tmp7z), { recursive: true })
  writeFileSync(tmp7z, buf)

  const z7a = path.join(
    process.cwd(),
    '..', '..', 'node_modules', '7zip-bin', 'win', 'x64', '7za.exe',
  )
  // 用 -snl- 禁用符号链接存储:把 .dylib symlink 当普通条目提取,避免权限错误
  const r = spawnSync(z7a, ['x', '-snl-', '-bd', '-y', tmp7z, `-o${tmpDir}`], { stdio: 'inherit' })
  rmSync(tmp7z, { force: true })
  if (r.status !== 0) {
    rmSync(tmpDir, { recursive: true, force: true })
    throw new Error(`7za 解压失败 exit=${r.status}`)
  }

  // 解压产物直接就是缓存根;原子地落到最终目录
  rmSync(finalDir, { recursive: true, force: true })
  mkdirSync(path.dirname(finalDir), { recursive: true })
  // 重命名临时目录到最终位置(同盘 rename 原子)
  const { renameSync } = require('node:fs')
  renameSync(tmpDir, finalDir)
  console.log(`prepare-winCodeSign: 已解压到 ${finalDir}`)
}

main().catch((err) => {
  console.error(`prepare-winCodeSign: ${err.message}`)
  process.exit(1)
})
