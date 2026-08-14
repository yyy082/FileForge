/**
 * 桌面主进程构建:esbuild 打包成单一 CJS bundle。
 *
 * 打包成 CJS 是刻意的——Electron 33 的 Node 20 ESM 加载器对 sharp 的 CJS
 * 导出有预解析 bug,必须让 sharp 走 CJS require。esbuild 把 server/core/fastify
 * 内联进 CJS,sharp/ffmpeg-static 等标记 external(运行时 require 解析)。
 *
 * banner 在最顶部注入环境变量,早于 bundle 内任何模块求值,
 * 确保 server 的 FILEFORGE_WORK_DIR / FILEFORGE_WEB_DIST 在读取前就位。
 */
import { build } from 'esbuild'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const desktop = path.resolve(scriptDir, '..')

const banner = [
  "const path = require('node:path');",
  "const electron = require('electron');",
  "if (electron.app.isPackaged) process.env.FILEFORGE_WORK_DIR = path.join(electron.app.getPath('userData'), 'work');",
  "process.env.FILEFORGE_WEB_DIST = path.join(__dirname, '..', 'web-dist');",
].join('')

await build({
  entryPoints: [path.join(desktop, 'src', 'main.ts')],
  outfile: path.join(desktop, 'dist', 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  banner: { js: banner },
  // sharp/@img 是 NAPI 原生模块,ffmpeg-static/ffprobe-static 是二进制,
  // electron 由运行时提供——全部 external,走 node_modules CJS require
  external: ['electron', 'sharp', '@img/*', 'ffmpeg-static', 'ffprobe-static'],
  sourcemap: true,
  logLevel: 'info',
})

console.log('main.cjs 已构建')
