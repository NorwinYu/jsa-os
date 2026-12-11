# JS Anything

一个运行在浏览器里的模拟操作系统。页面里是一台台式电脑：窗口、Dock、菜单栏、虚拟磁盘、文件系统、进程和系统调用都是真的在跑，旁边还有一块可以实时观察内核动作的监视面板。

应用跑在沙箱 iframe 里，只能通过系统调用访问文件、窗口和对话框。磁盘是一个 64 MiB 的块设备，文件系统 JSFS 直接读写 IndexedDB。

## 运行

需要 Node.js 22 或更高（开发时使用 23.11.0）。npm 10.9.2 安装这组依赖会崩溃，用 `npx -y npm@latest install`。

```sh
npm install
npm run dev
```

打开开发服务器给出的地址即可。首次启动会格式化虚拟磁盘并安装内置应用。

| 命令 | 作用 |
|---|---|
| `npm run dev` | 构建应用镜像并启动开发服务器 |
| `npm run build` | 构建镜像和站点，输出到 `dist` |
| `npm run build:apps` | 只重新构建 `src/apps` 下的应用镜像 |
| `npm run typecheck` | TypeScript 类型检查 |
| `npm test` | 单元测试（Vitest） |

修改 `src/apps` 里的应用后需要重新运行 `npm run build:apps` 并刷新页面，系统发现镜像哈希变化后会重新安装。

## 现在能做什么

- 多窗口桌面：拖动、八向缩放、最小化/最大化、窗口层级、拖到左右边缘半屏/顶部最大化、锁屏、Dock、菜单栏、系统对话框、崩溃提示。
- 虚拟磁盘：64 MiB、块缓存、JSFS（超级块、位图、索引节点、直接/一级/二级间接块）、`fsck`。
- 文件管理器：浏览、新建、重命名、删除、排序、目录订阅自动刷新，Ctrl/Cmd 点选或 Shift 范围多选后批量删除，图片文件在列表里显示缩略图；拖拽文件到文件夹/面包屑/侧栏即可移动，支持 Cmd/Ctrl+Shift+N 新建文件夹、F2 重命名、多选后批量重命名（`{n}` 序号）、Cmd/Ctrl+Shift+H 显示/隐藏以点开头的隐藏文件，右键“打开方式…”可选择用哪个应用打开文件，也可以设为默认或恢复自动选择。
- 终端：内置 `pi` 命令，在终端里以控制台程序运行智能体（`/help`、`/model`、`/provider`、`/status`、`/clear`，流式输出）（TTY 设备、无窗口进程、ANSI 颜色），读取设置里的 Key 后用真实模型，Ctrl+C 中断，历史自动保存/恢复
- 终端：ls / cd / cat / mkdir / touch / rm / mv / cp / echo 重定向 / open / df / date / grep / wc / sort / uniq / head / tail / tree / du / find / export / unset / alias / unalias / source 等，grep 支持 -i/-v/-n、find 支持 -name/-type、ls 支持 -l，路径支持 `~` 与 `cd -`，环境变量和别名保存在 `/home/.shellrc`；支持 `history`（含 `-c` 清空）与 `!!` 重复上一条命令，支持历史、Tab 补全（命令名、别名和路径）、相对路径、变量展开（`$HOME`、`$PWD`）和管道（`ls /home | wc`）。
- 计算器：表达式求值（括号、优先级、百分比），历史保存在 `/home/计算器历史.json`，支持键盘输入和清空历史。
- 预览：打开 PNG，同一目录内上一张/下一张（← →），适应窗口 / 实际大小 / 缩放，状态栏显示序号、尺寸、文件大小和修改时间。
- 相册：递归扫描 `/home/图片`（最多 3 层，支持 PNG/JPEG/WebP/GIF/BMP/AVIF）显示缩略图，按文件夹筛选，支持按名称/日期/大小排序、切换缩略图大小、上一张/下一张、幻灯片播放（间隔可选 3/5/10 秒，可暂停），←/→ 快速切换选中，双击用预览打开，“位置”按钮在文件管理器中定位到该图片，“壁纸”按钮把该图片设为桌面背景。
- 备忘录：左侧列表、右侧编辑，新建/重命名/删除，自动保存到 `/home/备忘录`，支持按名称和内容搜索（Ctrl+F），可导出为 Markdown 到 `/home/文档`。
- 时钟：大号时钟与秒表（计次、重置）。
- 日历：月视图/周视图切换、切换月份或周、回到今天、选中日期；每个日期可以添加/删除日程，保存在 `/home/日程.json`，有日程的日期显示小圆点，可导出 `.ics` 到 `/home/文档`。
- 应用安装：在文件管理器里右键一个含 `manifest.json` + `main.js` 的目录，选“安装为应用”，镜像会复制到 `/apps/<id>`、自动加入 Dock，重启后仍在；安装需要 `permissions.install`。
- 智能体：内置一个编程智能体应用（`agent`），可配置 OpenAI 兼容端点/模型/密钥，提供 `read_file` / `write_file` / `edit_file` / `list_dir` / `install_app` 工具，读写全部走系统调用；支持“本地演示模型”（无需密钥即可验证工具循环）和 OpenAI 兼容端点（流式输出），以及 **Pi（pi-ai faux / DeepSeek / OpenAI）** 模型来源；默认是类终端的 TUI（`/help`、`/model`、`/provider`、`/tools`、`/clear`、`/new`、`/sessions`、`/resume`、`/chat`），会话自动存到 `/home/.pi-sessions` 并可恢复，设置应用里可以直接填自己的 API Key（只存在本机虚拟磁盘）（用 pi-ai 真实的 provider/事件流驱动同一套工具；真实端点在浏览器里受 CORS 限制，见 docs/progress.md），另有“工具自检”“网络自检”“网络桥自检”；容器里的 `fetch` 被桥接到内核 `net.fetch`，第三方库（如 pi-ai）可直接复用。
- 设置：系统信息、强调色（蓝/紫/粉/橙/绿）、壁纸（选图/恢复默认渐变）、本机信息（浏览器/平台/屏幕/核心/时区/浏览器存储）、磁盘占用、已安装应用列表、快捷键说明，可切换浅色/深色/跟随系统外观、Dock 显示的应用和扩展名的默认打开方式（`sys.settings`）。
- 深色外观会同步到应用内容：容器启动时带上主题，切换时通过 `theme.change` 事件即时更新，无需刷新。
- 文本编辑：打开/保存/另存为、未保存提示、2 MiB 上限。
- 画图：七个工具、撤销/重做、PNG 保存与打开。
- 监视面板：磁盘块图、中断、进程、系统调用流、窗口缩略图、缓存统计、慢速模式。
- 全屏（含 Keyboard Lock 尝试）与全局快捷键 `Ctrl+Alt+M`、`Ctrl+Alt+F`。

## 浏览器支持

开发和验收的基准是桌面版 Chrome（当前验证到 Chrome 159）。Edge、Safari、Firefox 还没有走查，下面这些点在其它浏览器里可能不同：

- 沙箱 iframe 是否与主页面在不同进程里（决定一个应用死循环时桌面是否还能操作）。
- 全屏快捷键和 Keyboard Lock 能拦截哪些组合。
- 中文输入法在沙箱 iframe 里的候选框位置和组字过程。

详见 [docs/design.md](docs/design.md) 的“还没有验证的假设”。

## 已知限制

- 看不到 CPU 内部，也看不到像素级屏幕刷新。
- 应用里的按键由浏览器交给应用，内核收到的是加载器上报的副本。
- 所有系统调用都是异步的；无法限制单个应用的 CPU 和内存。
- 一个应用死循环时，其它应用会暂停，直到在 Dock 里强制退出它。
- 部分浏览器/系统快捷键无法拦截，Esc 会退出全屏。
- 数据只存在当前浏览器里，清除站点数据后丢失。
- 页面崩溃时最多丢失最近一个时钟节拍（1 秒）内未落盘的修改。

## 目录

```
src/shared     协议类型、事件总线、错误码、路径工具
src/devices    块设备、时钟、输入
src/fs         JSFS、块缓存、fsck
src/kernel     进程表、系统调用、权限、Vfs、镜像、启动流程
src/shell      桌面、窗口管理器、菜单栏、Dock、对话框、监视面板
src/sdk        应用使用的 SDK
src/apps       内置应用：files、textedit、paint，以及调试用的 hello
docs           设计总览、规格、实施计划、进度
```

## 测试

```sh
npm test
```

当前 146 条测试，覆盖路径规则、事件总线、内核生命周期、系统调用分发、镜像校验与安装、设置的读写与降级、权限与授权、块设备、块缓存、JSFS（含 2000 步随机模型对照和 `fsck`）、Vfs。

## 文档

- [docs/design.md](docs/design.md)：设计总览、关键决定、已验证与未验证的假设。
- [docs/spec-kernel.md](docs/spec-kernel.md)：事件总线、进程与容器、消息协议、系统调用、SDK。
- [docs/spec-storage.md](docs/spec-storage.md)：块设备、块缓存、磁盘格式、文件系统算法、镜像安装。
- [docs/spec-ui.md](docs/spec-ui.md)：外观、外壳、窗口管理器、对话框、三个应用、监视面板。
- [docs/plan.md](docs/plan.md)：工程搭建、目录结构、任务拆分、验收标准。
- [docs/progress.md](docs/progress.md)：每个阶段的实现状态和验收记录。
- [docs/acceptance.md](docs/acceptance.md)：可勾选的验收清单，区分已自动验证和需要人工确认的项。
