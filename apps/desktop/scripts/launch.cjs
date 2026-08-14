/**
 * 桌面启动器:以真实 Electron 主进程拉起应用。
 *
 * 为什么需要它:某些 shell 环境(如 Claude Code 的 Git Bash)会注入
 * ELECTRON_RUN_AS_NODE=1。Electron 检测到该变量就会以"纯 Node"模式启动,
 * 导致主进程里 require('electron') 拿不到 API(返回二进制路径字符串),
 * app/BrowserWindow 全部不可用。该变量由 Electron 的 C++ 在 JS 执行前读取,
 * 无法在 JS 内部清除,只能在拉起 electron.exe 之前删除。
 *
 * 直接双击安装后的 exe 不会遇到此问题,此启动器仅用于开发期 npm 脚本。
 */
const { spawn } = require('node:child_process')
const path = require('node:path')

delete process.env.ELECTRON_RUN_AS_NODE

// 普通 Node 下 require('electron') 返回 electron.exe 的路径字符串
const electron = require('electron')

// 以 apps/desktop 为工作目录启动,Electron 会读取 package.json 的 main 字段
const cwd = path.join(__dirname, '..')

const child = spawn(electron, ['.'], { cwd, stdio: 'inherit', env: process.env })

child.on('close', (code, signal) => {
  if (code === null) {
    console.error('Electron 异常退出, signal:', signal)
    process.exit(1)
  }
  process.exit(code)
})

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig)
  })
}
