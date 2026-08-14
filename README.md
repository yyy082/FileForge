# FileForge

全能型本地文件格式转换工具 —— 图片 / 音频 / 视频一站转换。

编排 [FFmpeg](https://ffmpeg.org/) 与 [sharp](https://sharp.pixelplumbing.com/) 成熟引擎,叠加自研的**格式嗅探**与**参数推断**智能层:按文件真实内容识别格式(不信任扩展名),按源文件属性自动选择质量 / 码率 / 编码器。

## 特性

- 🖼️ 图片 / 🎵 音频 / 🎬 视频三大类转换,共 19 种格式
- 🔍 格式嗅探按真实文件内容识别,不看扩展名
- 🎯 参数自动推断:根据源文件属性选质量 / 码率 / 编码器
- 📦 多文件批量转换,逐个进度、一键全部
- 📡 SSE 实时进度(FFmpeg `progress` 解析)
- 🖥️ Web 界面 + Electron 桌面壳,同一套代码两种形态
- 🔒 本地优先:默认只绑 `127.0.0.1`,可局域网自用

## 支持的格式

| 类别 | 格式 |
|---|---|
| 图片 | JPEG · PNG · WebP · AVIF · GIF · TIFF |
| 音频 | MP3 · M4A · WAV · OGG · Opus · FLAC · AAC |
| 视频 | MP4 · WebM · MKV · MOV · AVI · GIF |

## 技术栈

| 层 | 技术 |
|---|---|
| core(转换引擎) | Node.js + TypeScript,sharp / FFmpeg |
| server(后端) | Fastify 5,API + 静态服务 + SSE |
| web(前端) | Vue 3 + Vite |
| desktop(桌面壳) | Electron 33,内嵌 server 双击即用 |

## 目录结构

npm workspaces monorepo:

```
packages/core    # 转换引擎:格式嗅探、参数推断、sharp/FFmpeg 编排
apps/server      # Fastify 后端:转换 API + 任务队列 + SSE + 静态服务
apps/web         # Vue 3 前端
apps/desktop     # Electron 桌面壳:内嵌 server,esbuild 打包为单文件
```

## 快速开始

```bash
npm install

# Web 形态(浏览器里转换)
npm run dev:server    # 后端 http://127.0.0.1:3000
npm run dev:web       # 前端 http://localhost:5173(Vite 代理 /api)

# 桌面形态(开发模式)
npm run dev:desktop

# 打包 Windows 安装包(产出 apps/desktop/release/)
npm run dist:desktop
```

## License

[MIT](LICENSE) © 2026 yyy082

转换引擎由各自许可证保护:FFmpeg(LGPL/GPL)、sharp(Apache-2.0)。
