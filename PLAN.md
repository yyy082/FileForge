# FileForge 实现方案

**一句话**:一个"浏览器界面 + 双击即用桌面软件"合一的全能文件转换工具,编排成熟引擎(FFmpeg / sharp),外加自研的格式嗅探与参数推断智能层。本地 + 局域网自用,MIT 开源发布到 GitHub。

> 本文件是 2026-08-14 烤问会话的产出物。状态:设计已确认,逐里程碑实现中。

## 一、锁定决策

| 维度 | 决策 |
|---|---|
| 范围 | 全能型(图片/音视频/文档),但 = 编排外部引擎 + 自研智能层,不自己写编码器 |
| 形态 | Web 核心 + **Electron** 壳(Web 是唯一事实源,桌面只是壳) |
| 访问 | 仅自己 + 局域网,**不做公网** |
| 技术栈 | Node/TypeScript 全栈 + **Vue 3** + **Electron**(从 Tauri 改选,避免 Rust/MSVC ~10GB 安装) |
| 引擎交付 | 分层捆绑:sharp + ffmpeg-static/ffprobe-static 进包;LibreOffice 后置可选 |
| 智能层 | 格式嗅探 → 引擎路由 → 参数自动推断 → 任务队列 + 实时进度 |
| 许可证 | **MIT**(引擎独立进程调用,README 声明各引擎许可证) |
| MVP | 先**图片 + 音视频**,文档(pandoc)/Office(LibreOffice)后置 |
| 命名 | **FileForge**,目录 `E:\ClaudeCode\FileForge` |
| CI | 最小发布:打 tag 自动出 Windows 安装包 |

## 二、架构

```
                    ┌─────────────────────────────────────┐
  浏览器 / Electron │           FileForge Server (Node)   │
 ┌───────────────┐  │  ┌───────────┐  ┌─────────────────┐  │
 │ Vue 3 前端     │──▶│  REST API   │  │  任务队列         │  │
 │ 拖拽上传       │  │  /convert   │  │  并发限制+取消    │  │
 │ 目标格式选择    │◀─▶│  SSE 进度    │  │  (MVP 内存态)    │  │
 │ 进度/下载      │  │  /jobs/:id  │  └────────┬────────┘  │
 └───────────────┘  │  └───────────┘           │            │
                    │         智能层            │            │
                    │  格式嗅探(file-type)      │            │
                    │  参数自动推断             │            │
                    │  引擎路由                 │            │
                    │        │                  │            │
                    │        ▼                  ▼            │
                    │  ┌──────────┐   ┌───────────────────┐  │
                    │  │  sharp    │   │ FFmpeg (static)   │  │
                    │  │  图片引擎  │   │ ffprobe 音视频引擎 │  │
                    │  └──────────┘   └───────────────────┘  │
                    └─────────────────────────────────────┘
```

## 三、目录结构(npm workspaces)

```
FileForge\
├── package.json               # workspaces 根
├── README.md / LICENSE        # MIT
├── .github/workflows/release.yml   # M5
├── packages/core/             # 转换核心:嗅探 + 路由 + 参数推断 + 队列(纯 TS)
├── apps/server/               # Fastify API + SSE + job 管理(M2)
├── apps/web/                  # Vue 3 + Vite + TS 前端(M2)
└── apps/desktop/              # Electron 壳 + electron-builder 打包(M4)
```

## 四、智能层(差异化卖点,调研确认是市场空白)

1. **格式嗅探**:按 magic bytes 识别真实类型(`file-type`),不看扩展名
2. **引擎路由**:只展示合法目标格式(上传 MKV → 只给视频目标格式)
3. **参数自动推断**:图片按源元数据定质量预设;视频给"通用兼容/高压缩/无损"预设
4. **任务队列 + SSE 实时进度**:并发上限、可取消、进度条

## 五、里程碑

- **M0** 初始化 monorepo + TS 骨架 + git ✅
- **M1** core:嗅探 + sharp/FFmpeg 单文件转换(命令行 + 冒烟测试)✅
- **M2** server API + Vue 前端:浏览器里拖文件 → 选格式 → 转 → 下载 ✅
- **M3** 参数推断预设 + 任务队列 + 进度 + 批量 ✅
- **M4** Electron 壳 + electron-builder 打包 → 双击即用的 Windows 软件
- **M5** 发布:README + LICENSE + GitHub Actions,打 tag 出安装包
- **后置** 文档转换(pandoc)→ Office(LibreOffice 可选模块)

## 六、风险与取舍

1. Electron 安装包 ~100-200MB(内置 Chromium),换来打包路径全程无雷
2. sharp 原生模块在 Electron 用 electron-rebuild 适配(标准做法)
3. 局域网开放默认只绑 127.0.0.1;开放时配可选共享 token
4. "全部都要"的剩余部分按里程碑后置,用节奏管住范围膨胀
