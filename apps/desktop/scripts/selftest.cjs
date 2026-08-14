/**
 * 自测入口:设置 FILEFORGE_SELFTEST=1 后走 launch.cjs 拉起 Electron。
 * main.cjs 检测到该变量会验证 sharp 可用(免 electron-rebuild)后退出。
 */
process.env.FILEFORGE_SELFTEST = '1'
require('./launch.cjs')
