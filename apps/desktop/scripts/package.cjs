/**
 * package.cjs — 以 npmRebuild=false 调用 electron-builder 打包 NSIS 安装包。
 *
 * 前置:scripts/stage-native.mjs 已把原生依赖闭包物理落到 apps/desktop/node_modules。
 *
 * 为什么这样调:
 *  - npmRebuild=false:electron-builder 会直接跳过"生产依赖安装"步骤(源码里
 *    installAppDependencies 在此分支提前 return),否则它会在 appDir 跑
 *    `npm install --production`,而桌面端是 workspace 成员,npm 会爬到根去
 *    prune 掉 electron / electron-builder,导致后续无法再打包。
 *  - electronDist 指向根 node_modules 里的本地 electron dist,避免再从镜像下载 120MB。
 *  - ELECTRON_BUILDER_BINARIES_MIRROR 走国内镜像下载 NSIS / winCodeSign 等工具。
 *
 * 用法:node scripts/package.cjs  (在 apps/desktop 下)
 */
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { existsSync } = require('node:fs')

const desktopDir = path.resolve(__dirname, '..')
const rootNodeModules = path.resolve(desktopDir, '../..', 'node_modules')
const electronDist = path.join(rootNodeModules, 'electron', 'dist')

if (!existsSync(path.join(electronDist, 'electron.exe'))) {
  console.error(`package.cjs: 缺少本地 electron dist: ${electronDist}`)
  process.exit(1)
}
if (!existsSync(path.join(desktopDir, 'node_modules', 'sharp'))) {
  console.error('package.cjs: 缺少 apps/desktop/node_modules(先跑 node scripts/stage-native.mjs)')
  process.exit(1)
}

const env = {
  ...process.env,
  ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
}

// 预解压 winCodeSign 缓存(绕过 app-builder 的 -snld symlink bug)
{
  const prepare = spawnSync(process.execPath, [path.join(__dirname, 'prepare-winCodeSign.cjs')], {
    cwd: desktopDir,
    env,
    stdio: 'inherit',
  })
  if (prepare.status !== 0) {
    console.error('package.cjs: prepare-winCodeSign.cjs 失败')
    process.exit(prepare.status == null ? 1 : prepare.status)
  }
}

const args = [
  path.join(rootNodeModules, 'electron-builder', 'cli.js'),
  '--win',
  '-c.npmRebuild=false',
  `-c.electronDist=${electronDist}`,
]

console.log(`package.cjs: node ${path.basename(args[0])} ${args.slice(1).join(' ')}`)
const r = spawnSync(process.execPath, args, {
  cwd: desktopDir,
  env,
  stdio: 'inherit',
})
process.exit(r.status == null ? 1 : r.status)
