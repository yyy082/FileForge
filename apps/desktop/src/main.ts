/**
 * FileForge 桌面主进程。
 *
 * 构建方式:esbuild 打包成单一 CJS bundle(dist/main.cjs)。
 * 关键原因:Electron 33 的 Node 20 ESM 加载器无法预解析 sharp 的 CJS 导出
 * (cjsPreparseModuleExports bug),必须让 sharp 走 CJS require。esbuild 把
 * server/core/fastify 全部内联进 CJS,sharp/ffmpeg-static 标记 external,
 * 运行时 require() 加载 → 完美兼容 Electron。
 *
 * 环境变量(由 esbuild --banner 在模块求值前注入):
 * - FILEFORGE_WORK_DIR:打包后指向 userData/work(asar 内只读,不能写 .work)
 * - FILEFORGE_WEB_DIST:dev 与打包均为 <desktop>/web-dist
 *
 * 自测模式:FILEFORGE_SELFTEST=1 electron . → 验证 sharp 可用后退出。
 */
import { app, BrowserWindow, shell } from 'electron'
import path from 'node:path'

async function main(): Promise<void> {
  const { buildApp } = await import('@fileforge/server')

  // 自测:验证 sharp 在 Electron 运行时可用(CJS require,免 electron-rebuild)
  if (process.env.FILEFORGE_SELFTEST) {
    const { convertFile } = await import('@fileforge/core')
    const { mkdtemp } = await import('node:fs/promises')
    const os = await import('node:os')
    const sharp = (await import('sharp')).default
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'fileforge-selftest-'))
    const png = path.join(tmp, 'in.png')
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#f00' } }).png().toFile(png)
    const { outputPath } = await convertFile(png, 'webp', tmp)
    console.log(`SELFTEST OK sharp 可用, 产物=${outputPath}`)
    app.exit(0)
    return
  }

  await app.whenReady()
  const server = buildApp()
  await server.listen({ host: '127.0.0.1', port: 0 })
  const port = (server.server.address() as { port: number }).port
  console.log(`FileForge server 已启动: http://127.0.0.1:${port}`)

  const win = new BrowserWindow({
    width: 1120,
    height: 780,
    title: 'FileForge',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  })
  await win.loadURL(`http://127.0.0.1:${port}`)

  // 窗口内打开的站外链接交给系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  win.on('closed', () => {
    void server.close()
  })
}

void main().catch((err) => {
  console.error('FileForge 启动失败:', err)
  app.exit(1)
})

app.on('window-all-closed', () => {
  app.quit()
})
