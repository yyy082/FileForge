# FileForge

全能型文件格式转换工具 — 编排 FFmpeg / sharp 成熟引擎,外加自研的格式嗅探与参数推断智能层。

> 状态:开发中(M0/M1 完成)。详细设计见 [PLAN.md](PLAN.md)。

- Web 界面 + Electron 桌面壳合一,同一套代码两种形态
- 本地 + 局域网自用,默认只绑 `127.0.0.1`
- 格式嗅探按真实文件内容识别,不看扩展名
- 只展示合法目标格式,转换参数自动推断

## License

MIT.转换引擎由各自许可证保护,以独立进程调用(FFmpeg LGPL/GPL、sharp Apache-2.0)。
