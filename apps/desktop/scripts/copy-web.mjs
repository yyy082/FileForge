/**
 * 把 apps/web 的构建产物复制到 apps/desktop/web-dist。
 * dev 与打包共用同一路径约定,桌面主进程用 ../web-dist 找到它。
 */
import { cp, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url)) // apps/desktop/scripts
const root = path.resolve(scriptDir, '..', '..', '..')
const src = path.join(root, 'apps', 'web', 'dist')
const dest = path.join(root, 'apps', 'desktop', 'web-dist')

await rm(dest, { recursive: true, force: true })
await cp(src, dest, { recursive: true })
console.log(`web-dist 已复制: ${dest}`)
