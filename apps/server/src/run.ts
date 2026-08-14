/**
 * 独立运行入口(dev / 裸部署):构建应用并监听端口。
 * Electron 打包版不经过这里——桌面主进程直接 buildApp() 进程内嵌。
 */
import { buildApp } from './app.js'

const HOST = process.env.FILEFORGE_HOST ?? '127.0.0.1'
const PORT = Number(process.env.FILEFORGE_PORT ?? 3000)

const app = buildApp()
await app.listen({ host: HOST, port: PORT })
