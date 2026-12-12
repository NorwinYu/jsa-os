# 应用清单与系统集成度

这份清单回答一个问题：**每个应用是「真的在用模拟系统」，还是只是本地 UI？**

判定依据：应用是否通过系统调用（`sys.*`）访问文件、进程、窗口、网络、剪贴板等内核能力；纯本地计算/绘制的应用不需要系统调用也能工作。

| 应用 | 名称 | 类别 | 用到的系统调用 | 权限 |
|---|---|---|---|---|
| `activity` | 活动监视器 / Activity Monitor | 深度集成（内核） | dialog.message, proc.kill, proc.list | system=True |
| `agent` | 智能体 / Agent | 深度集成（内核） | fs.readText, fs.writeText, net.fetch | fs=/home, spawn=True, net=example.com/httpbin.org/*.openai.com/api.openai.com/*.anthropic.com/api.deepseek.com/*.deepseek.com, install=True |
| `appstore` | 应用商店 / App Store | 深度集成（内核） | dialog.message, fs.mkdir, fs.readFile, fs.readText, fs.readdir, fs.rmdir, fs.stat, fs.unlink, fs.writeText, images.install, images.list, net.fetch, proc.spawn, settings.set | fs=/apps//system//home, spawn=True, settings=True, net=localhost/127.0.0.1, install=True |
| `automation` | 自动化 / Automations | 深度集成（内核） | fs.readText, fs.writeText, images.list | fs=/home, spawn=True |
| `backup` | 备份 / Backup | 深度集成（内核） | dialog.message, fs.mkdir, fs.readFile, fs.readText, fs.readdir, fs.stat, fs.writeFile, fs.writeText | fs=/home |
| `calculator` | 计算器 / Calculator | 深度集成（内核） | fs.readText, fs.writeText | fs=/home |
| `calendar` | 日历 / Calendar | 深度集成（内核） | dialog.saveFile, fs.readText, fs.writeText | fs=/home |
| `clock` | 时钟 / Clock | 深度集成（内核） | fs.readText, fs.writeText | fs=/home |
| `console-demo` | 控制台演示 / Console demo | 控制台程序（无窗口，走 TTY） | fs.writeText, proc.exit, tty.readInput, tty.write | fs=/home |
| `converter` | 单位换算 / Converter | 纯本地 UI（不调用系统） | — | — |
| `dictionary` | 词典 / Dictionary | 纯本地 UI（不调用系统） | — | — |
| `disk` | 磁盘工具 / Disk Utility | 深度集成（内核） | disk.cache, fs.readdir, fs.stat, fs.statfs, fs.sync | fs=/ |
| `files` | 文件 / Files | 深度集成（内核） | clipboard.write, dialog.message, fs.close, fs.mkdir, fs.open, fs.readFile, fs.readText, fs.readdir, fs.rename, fs.rmdir, fs.stat, fs.statfs, fs.unlink, fs.unwatch, fs.watch, fs.writeFile, fs.writeText, images.install, proc.open, proc.spawn, settings.get, settings.set, win.setTitle | fs=/, spawn=True, settings=True, install=True |
| `game2048` | 2048 / 2048 | 深度集成（内核） | fs.readText, fs.writeText | fs=/home |
| `hello` | Hello / Hello | 深度集成（内核） | dialog.message, dialog.openFile, dialog.saveFile, fs.readText, fs.stat, fs.writeText, proc.exit, proc.spawn, time.now, win.setTitle | fs=/home//tmp |
| `imageviewer` | 预览 / Preview | 深度集成（内核） | dialog.openFile, dialog.saveFile, fs.readFile, fs.readdir, fs.stat, fs.writeFile, win.setTitle | fs=/home//tmp |
| `logs` | 系统日志 / Console | 深度集成（内核） | log.list | — |
| `mail` | 邮件 / Mail | 深度集成（内核） | fs.mkdir, fs.readText, fs.readdir, fs.writeText | fs=/home |
| `maps` | 地图 / Maps | 纯本地 UI（不调用系统） | — | — |
| `minesweeper` | 扫雷 / Minesweeper | 纯本地 UI（不调用系统） | — | — |
| `music` | 音乐 / Music | 纯本地 UI（不调用系统） | — | — |
| `notes` | 备忘录 / Notes | 深度集成（内核） | dialog.message, dialog.saveFile, fs.mkdir, fs.readText, fs.readdir, fs.rename, fs.unlink, fs.unwatch, fs.watch, fs.writeText, win.setTitle | fs=/home |
| `paint` | 画图 / Paint | 深度集成（内核） | dialog.message, dialog.openFile, dialog.saveFile, fs.readFile, fs.writeFile, proc.exit, win.setTitle | fs=/home//tmp |
| `photos` | 相册 / Photos | 深度集成（内核） | dialog.message, fs.readFile, fs.readdir, fs.unlink, fs.unwatch, fs.watch, proc.open, proc.spawn, settings.set | fs=/home, spawn=True, settings=True |
| `pi-console` | Pi 控制台 / Pi console | 控制台程序（无窗口，走 TTY） | fs.readText, fs.writeText, proc.exit, tty.readInput, tty.size, tty.write | fs=/home, net=api.deepseek.com/*.deepseek.com/api.openai.com/*.openai.com |
| `reminders` | 提醒事项 / Reminders | 深度集成（内核） | fs.readText, fs.writeText | fs=/home |
| `settings` | 设置 / Settings | 深度集成（内核） | dialog.openFile, fs.mkdir, fs.readText, fs.readdir, fs.statfs, fs.unlink, fs.writeText, net.fetch, settings.get, settings.set, system.switchProfile | fs=/apps//home//system, settings=True, net=api.deepseek.com/*.deepseek.com/api.openai.com/*.openai.com |
| `terminal` | 终端 / Terminal | 深度集成（内核） | args.length, clipboard.read, clipboard.write, fs.close, fs.mkdir, fs.open, fs.readFile, fs.readText, fs.readdir, fs.rename, fs.rmdir, fs.stat, fs.statfs, fs.unlink, fs.write, fs.writeFile, fs.writeText, proc.exit, proc.kill, proc.list, proc.open, proc.spawn, tty.alloc, tty.free, tty.input, tty.read, tty.readInput, tty.resize, tty.write | fs=/, spawn=True |
| `textedit` | 文本编辑 / TextEdit | 深度集成（内核） | clipboard.write, dialog.message, dialog.openFile, dialog.saveFile, fs.readText, fs.stat, fs.writeText, proc.exit, win.setTitle | fs=/home//tmp |
| `trash` | 回收站 / Trash | 深度集成（内核） | dialog.message, fs.mkdir, fs.readText, fs.readdir, fs.rename, fs.rmdir, fs.stat, fs.unlink, fs.writeText | fs=/home |
| `vault` | 密码管理 / Passwords | 深度集成（内核） | clipboard.write, fs.readText, fs.writeText | fs=/home |

## 结论

- **真正依赖内核的应用**：文件、终端、文本编辑、画图、相册、预览、备忘录、应用商店、设置、回收站、邮件、备份、活动监视器、磁盘工具、系统日志、密码管理、自动化、时钟、日历、提醒事项、计算器、2048、Hello、智能体、以及两个控制台程序（console-demo / pi-console）。
- **纯本地应用**：单位换算、词典、地图、音乐、扫雷。它们跑在同样的沙箱里、遵守同样的窗口/生命周期，但功能不需要文件或进程，因此没有任何 `sys.*` 调用。
- **示例/调试镜像**：`hello`、`console-demo`、`pi-console` 不是日常应用，用于演示系统调用、TTY 与 pi 控制台；默认不在 Dock 上。

## pi 到底装上了没有

结论：**装上了，并且是真实的 pi-ai 依赖 + 真实模型调用链路**，但需要用户自己填 Key。

- `package.json` 依赖：`@earendil-works/pi-ai@1.9.1`、`@earendil-works/pi-agent-core@1.9.1`；`node_modules/@earendil-works/` 下已实际安装（含 pi-schema、pi-telemetry 等传递依赖）。
- 代码中真实 import：`src/apps/agent/lib/pi-openai.ts` 引入 `pi-ai` 与 `openaiProvider` / `deepseekProvider`，不是自写的假适配。
- 三个入口：智能体应用（TUI，`/model`、`/provider`、`/sessions` 等）、终端里的 `pi` 命令、以及 `pi-console` 控制台程序。
- 验证记录：`docs/progress.md` 里「真实模型跑通（DeepSeek）」与「真实模型进终端」两行记录了用 `deepseek-flash` 跑通工具调用（写文件/列目录）与终端内对话；当时 Key 只写入测试浏览器的虚拟磁盘 `/home/.agent.json`，**从未进入仓库**。
- 需要 Key 才能用真实模型；没填 Key 时自动回退到「本地演示模型」（mock），工具循环仍可跑。
- Key 的存储位置：`/home/.agent.json`（虚拟磁盘，明文，仅本机浏览器）；仓库内没有任何 `sk-` 开头的密钥（`git grep sk-` 为空）。

## 模拟层审计（2026-12）

问题：是不是所有应用都走模拟层？有没有偷偷用浏览器原生能力？

扫描范围：`src/apps/**` 全部 TS/TSX，检查 `localStorage` / `sessionStorage` / `indexedDB` /
`document.cookie` / `navigator.clipboard` / 文件选择器 / `WebSocket` / `XMLHttpRequest` /
原生 `fetch` / `navigator.storage` / `canvas` / `AudioContext`。

结论：**数据通路全部走内核系统调用**，没有应用自己读写浏览器存储或直连网络。

| 项目 | 结果 |
|---|---|
| 浏览器存储（localStorage/IndexedDB/cookie） | 0 处 |
| 原生剪贴板、文件选择器、Worker、WebSocket、XHR | 0 处 |
| 原生 `fetch` | 仅 `agent`（已从构建中排除）的自检按钮；其余网络都走 `sys.net.fetch` |
| 浏览器存储配额（`navigator.storage`） | 0 处：设置页「存储」已改为读取虚拟磁盘 `sys.fs.statfs` |
| `canvas` | 画图、预览、地图、终端：纯渲染（像素、图片、地图、字符网格） |
| 宿主信息（`navigator.userAgent/platform/hardwareConcurrency`） | 设置「本机」里只读展示，已明确标注为「宿主平台 / 宿主 CPU 线程」 |
| `AudioContext` | 0 处应用内使用：音乐改为 `sys.audio.tone` 走内核音频设备（`src/devices/audio.ts`），WebAudio 只出现在设备实现里 |

### 应用分类（30 个镜像）

- **走系统调用：25 个**（23 个窗口应用 + `console-demo` / `pi-console` 两个控制台程序）。
- **纯前端、零系统调用：5 个**：单位换算、词典、地图、扫雷、音乐。它们不需要文件/进程，
  但仍运行在同一个 sandbox iframe + CSP 里，生命周期、窗口与主题由内核管理。
- **示例镜像**：`hello`、`console-demo`、`pi-console`，默认不在 Dock / Launchpad。

## pi 在终端里的能力（对照已移除的图形版）

| 能力 | 图形版（已移除） | 终端 `pi`（pi-console） |
|---|---|---|
| 真实模型（pi-ai / DeepSeek） | ✅ | ✅ 读取 `/home/.agent.json`，默认 `deepseek-flash` |
| 工具调用（读写文件、列目录等） | ✅ | ✅ 同一套 `TOOL_SPECS` / `runTool` |
| 流式输出 | ✅ | ✅ |
| 切换模型 | `/model`、下拉框 | `/model <name>` |
| 切换 provider | 下拉框（5 种） | ✅ 按需求精简为 `deepseek` / `mock`：`/provider deepseek\|mock`，写回 `/home/.agent.json` |
| 清屏 / 新会话 | `/clear`、`/new` | ✅ `/clear`、`/new` |
| 多会话列表 / 恢复 | `/sessions`、`/resume` | ✅ 会话存 `/home/.pi-sessions/<id>.json`，`/sessions` 列出、`/resume <id 前缀>` 恢复 |
| 工具清单 | `/tools` | ✅ `/tools`；工具集：read_file、write_file、edit_file、install_app、list_dir、**web_search**、**fetch_url**、make_dir、delete_file、move_file |
| 自检 | 按钮 | ✅ `/self-test`：发一次最小请求，显示耗时与回复 |
| 完成后通知 | ✅ | ✅ `sys.notify` |

实测（2026-12-12，开发实例）：终端输入 `pi` → 横幅 `pi · pi-deepseek · deepseek-flash`；
输入「列出 /home 目录，用一句话总结」→ 模型先调用 `list_dir`（输出 `● list_dir → d 文档`），
再用中文总结目录内容。说明真实模型 + 工具回环在终端里可用。

审计过程中发现并修复一个缺陷：流式输出时最终回答被打印两次（流式增量一次 + 事件回放一次）。
现在工具行即时打印、`onAssistant` 文本只在不流式时补打，顺序变为「工具行 → 回答」；
同时终端启动会从 `/home/.pi-console-history.json` 恢复最近对话（输出「已恢复 N 消息」）。
