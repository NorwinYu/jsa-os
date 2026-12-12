# 实现进度

状态：阶段 0–3 已完成，阶段 4 的代码已完成，跨浏览器走查待做。本文档记录每一项的实际状态和验证方式，规格本身不变。

验证环境：macOS，Chrome 159（headless，通过 CDP 驱动），Node.js 23.11.0，npm 12.2.3。

## 阶段 0：工程搭建

| 编号 | 状态 | 验证 |
|---|---|---|
| P0-1 | 完成 | `npm run build`、`npm run typecheck`、`npm test` 均成功；占位应用 `hello` 被构建成单个 `main.js` |
| P0-2 | 完成 | `src/shared/path.ts` 覆盖 spec-storage 5.1 的每条规则，13 条测试通过 |

## 阶段 1：内核、容器、窗口

| 编号 | 状态 | 说明 |
|---|---|---|
| P1-1 | 完成 | `src/shared/bus.ts`，环形缓冲区 5000 条；测试覆盖顺序、上限、监听函数抛异常 |
| P1-2 | 完成 | `src/devices/clock.ts`、`src/devices/input.ts`；主页面按键和指针进入 `irq.*`，指针移动每帧最多一条 |
| P1-3 | 完成 | 加载器、进程表、`spawn`、`containerLoaded`、`kill`、`StaticImageSource`；启动超时、载入失败、容器跳转三种崩溃路径都有测试 |
| P1-4 | 完成 | `time.now`、`proc.exit`、`proc.spawn`、`win.setTitle`、`dialog.message`；测试用一对 `MessagePort` 覆盖成功、`ENOSYS`、`EINVAL` 和格式错误的消息 |
| P1-5 | 完成 | `src/sdk/index.ts`；`hello` 里五个系统调用都可用 |
| P1-6 | 完成 | `src/apps/hello`：每个系统调用一个按钮、一个 `<textarea>`、一个“死循环 5 秒”按钮 |
| P1-7 | 完成 | 屏幕、壁纸、菜单栏、Dock（含右键菜单）、窗口管理器、提示对话框、系统提示、启动画面 |
| P1-8 | 部分 | 监视面板做了中断、进程、系统调用三个区；磁盘、缓存、窗口、控制四个区随阶段 2、4 加入 |
| P1-9 | 未做 | 需要真实浏览器和中文输入法的人工验证，见下文 |

### 阶段验收（Chrome 159，CDP 驱动）

| 项 | 结果 | 证据 |
|---|---|---|
| 启动画面到桌面 | 通过 | `boot` 覆盖层在 `shell.start` 后 600 毫秒淡出 |
| 点击 Dock 启动应用 | 通过 | 进程 1 出现，窗口标题为 Hello |
| 三个窗口依次错开 | 通过 | 左上角 380/404/428，每次 +24 |
| 拖动窗口 | 通过 | 拖动 160×106 后窗口位置一致 |
| 缩放窗口 | 通过 | 右下角手柄拖动后 480×360 → 570×420，最小尺寸由测试覆盖 |
| 最小化、最大化、还原、双击标题栏 | 通过 | 最小化后 `visibility: hidden`；最大化填满工作区；双击可切换 |
| 点击后面窗口不会重新载入应用 | 通过 | 切换焦点后 `<textarea>` 内容保持 |
| 系统调用按钮 | 通过 | `time.now`、`win.setTitle`、`dialog.message`、`proc.spawn`、`proc.exit` 均返回正确结果，监视面板出现对应行 |
| 键盘指示灯 | 通过 | 在容器里打字时监视面板键盘计数增长（容器上报路径） |
| 死循环时外壳可操作 | 通过 | 容器死循环期间主页面 3 毫秒内响应，Dock 菜单可用 |
| 强制退出 | 通过 | 强制退出后窗口和进程消失，用时 14 毫秒 |
| 关闭按钮 | 通过 | 窗口关闭，进程从监视面板消失 |

### 还没做的验证

- P1-9 的全部项目：Edge、Safari、Firefox 的行为，中文输入法，真实键盘的按住不放和组合键，全屏快捷键，Keyboard Lock。这些需要人工在有界面的浏览器里走一遍，结果要写回 design.md 的“还没有验证的假设”。

## 阶段 2：存储和文件管理器

| 编号 | 状态 | 说明 |
|---|---|---|
| P2-1 | 完成 | `MemoryDisk`、`IndexedDbDisk`；8 条测试覆盖未写块、批量往返、缓冲区别名、越界、快照恢复、销毁重开 |
| P2-2 | 完成 | `CachedDisk`：命中/未命中事件、脏块不落盘直到 flush、单批排序写入、失败保留脏块、LRU 不淘汰脏块，8 条测试 |
| P2-3 | 完成 | `layout.ts`、`jsfs.ts`、`fsck.ts`；T1–T19 全部实现（含 2000 步固定种子的随机模型对照），共 20 条测试 |
| P2-4 | 完成 | `VfsImpl` 与全部 `fs.*` 系统调用、权限、`proc.open`；15 条 Vfs 测试 + 6 条内核带磁盘的集成测试 |
| P2-5 | 完成 | 启动流程接入磁盘：`disk.open` → `fs.mount` → `fs.format` → `images.install` → `settings.load`；镜像装到 `/apps`，设置存在 `/system/settings.json` |
| P2-6 | 完成 | `FileDialog`：侧栏、路径、排序、扩展名过滤、新建文件夹、重名替换确认；`dialog.openFile` / `dialog.saveFile` 返回的路径加入授权集合（`fs.stat` 验证通过） |
| P2-7 | 完成 | `src/apps/files`：工具栏（前进/后退/上一级/面包屑/新建文件夹）、侧栏、四列可排序列表、右键菜单、内联重命名、递归删除、`fs.watch` 自动刷新、状态栏可用空间、系统文件夹保护 |
| P2-8 | 完成 | 监视面板增加磁盘区（128×128 方块图、事件闪烁、图例、统计）和缓存区（缓存数、脏块、命中率、上次落盘） |

阶段 2 已在 Chrome 159 里验证的部分：

- 文件管理器显示 `/home`，新建文件夹后立即进入内联重命名，`fs.mkdir` 和 `fs.rename` 在系统调用日志里可见。
- 删除文件夹弹出确认，确认后 `fs.unlink`/`fs.rmdir` 执行，状态栏项目数变化。
- `dialog.openFile` 打开文件对话框，选中“欢迎.txt”后返回 `/home/文档/欢迎.txt`，应用随后 `fs.stat` 该路径成功（授权生效）。
- `dialog.saveFile` 显示“存储为”输入框和新建文件夹按钮，输入的文件名被接受。

- 首次打开会格式化磁盘、安装镜像；刷新后不再格式化（步骤序列里没有 `fs.format`）。
- 通过 `kernel.vfs` 写入 `/home/keep.txt`，刷新后内容仍在（`persisted`）。
- `/home/文档/欢迎.txt` 与 `/apps/hello` 都在磁盘上，Dock 从磁盘镜像读图标并启动应用。
- 监视面板显示已用 121 块、空闲 16263 块、索引节点 16/1024，磁盘图能看到位图和索引节点表。

## 阶段 3：文本编辑和画图

| 编号 | 状态 | 说明 |
|---|---|---|
| P3-1 | 完成 | `src/apps/textedit`：打开/保存/另存为、Ctrl+S、Ctrl+O、Tab 插入制表符、行列与字符数状态栏、2 MiB 上限、`isComposing` 保护、未保存标记、关闭前询问（取消/不保存/保存） |
| P3-2 | 完成 | `src/apps/paint`：七个工具、预览画布、Shift 约束、扫描线填充（容差 32）、20 步撤销/重做、清空、PNG 保存与打开、4096 上限 |
| P3-3 | 完成 | 默认 Dock 只显示设置里的三个应用；`hello` 仍安装，调试时可用 `kernel.spawn('hello', [], 0)` 启动 |

阶段 3 已在 Chrome 159 里验证的部分：

- 文件管理器双击“欢迎.txt”通过 `proc.open` 启动文本编辑，内容正确显示，标题是文件名。
- 输入后标题变成“欢迎.txt（已编辑）”，Ctrl+S 保存后恢复，磁盘上的文件内容同步更新。
- 关闭未命名文档时弹出“要保存对‘未命名’的修改吗？”三个按钮，选“保存”后进入存储对话框；确认路径后文件写入并退出进程。
- 状态栏显示行列、字符数和已保存/已编辑状态。
- 画图：画笔拖出一段 300×200 的斜线，标题变成“未命名（已编辑）”；撤销后画布清空且“撤销”变灰、“重做”可选；重做后线段恢复。
- 保存为 PNG：`fs.write(3, <14361 bytes>)`，磁盘上的文件以 `89 50 4E 47` 开头，IHDR 里宽高是 800×600。
- 在文件管理器里双击刚保存的“测试.png”，`proc.open` 启动新的画图进程，画布上出现同一条线，标题为“测试.png”。

## 阶段 4：外观、全屏、慢速模式

| 编号 | 状态 | 说明 |
|---|---|---|
| P4-1 | 完成 | 一体机、16:10 屏幕、屏幕最小 800×500（空间不足时页面滚动）、监视面板显示/隐藏、面板收起后一体机占满。布局测量现在为下巴和支架预留空间，两种状态下整台机器都不会溢出页面 |
| P4-2 | 部分 | 全屏按钮、`requestFullscreen`、Keyboard Lock 尝试、全屏时监视面板改为右侧浮层且默认隐藏、退出后恢复原状态；headless Chrome 拒绝 `requestFullscreen`（`TypeError: not granted`），真实全屏和 Keyboard Lock 需要在有界面的浏览器里人工确认 |
| P4-3 | 完成 | 慢速模式开关与 50–1000 ms 滑块（控制区）；窗口缩略图区按 `z` 叠放、当前窗口描边；实测开启后系统调用耗时 301/302/606/304/310 ms |
| P4-4 | 完成 | `visibilitychange` 隐藏时落盘（代码路径，未单独人工验证） |
| P4-5 | 未做 | 需要真实浏览器：全屏快捷键、Keyboard Lock、其它浏览器的进程模型 |
| P4-6 | 部分 | README 已写；Edge/Safari/Firefox 走查未做 |

本轮验证（Chrome 159，headless + CDP）：

- 监视面板现在有七个区：磁盘、中断、进程、系统调用（含暂停开关和按进程过滤）、窗口、缓存、控制。
- 慢速模式打开后，文件管理器的 `fs.stat`/`fs.watch`/`fs.readdir`/`win.setTitle`/`fs.statfs` 每条耗时约 300 ms，日志里逐条出现。
- 用脚本模拟 `fullscreenchange`（headless 无法真正全屏）验证了：进入全屏后侧栏面板隐藏，点菜单栏“监视”出现右侧浮层，退出后恢复进入前的状态。
- 焦点在画图容器里时，`Ctrl+Alt+M` 被加载器拦截并上报，监视面板成功切换（全局快捷键路径可用）。

补做的走查（同一轮稍后）：

- 画图其余工具：矩形和椭圆都能拖出轮廓；选红色后填充只填满椭圆内部、没有越过描边；取色点到红色后工具回到填充、颜色变成 `#ff3b30`，随后用直线工具画出的线段是红色；按住 Shift 的直线被吸附到水平方向。
- 窗口位置持久化：拖动画图窗口后 `/system/settings.json` 的 `windows.paint` 随之更新，刷新页面重新打开画图，窗口回到拖动后的位置。
- 监视面板的窗口缩略图随窗口移动和最大化同步变化，当前窗口用强调色描边。
- Dock 右键菜单：对画图点“新建窗口”会开出第二个进程（两个窗口都叫“未命名”），点“退出”后两个进程都正常退出，窗口和进程表清零。
- 布局：面板显示时屏幕 1152×720、收起时 1305×816，两种状态下 `#bezel` 的底边都在页面高度以内（920 / 968，页面 1000），不再出现整机溢出和滚动。
- 保存对话框对已存在的文件显示“已存在。要替换吗？”，选“替换”后内容被覆盖，标题更新为新文件名。
- 文件管理器空白处右键菜单（修复：原来是横向排列，点不到第二项）、新建文本文件后立即进入重命名，回车得到 `/home/笔记.txt`。
- 在根目录对 `apps` 按 Delete，提示“系统文件夹不能修改。”，`/apps/paint` 仍然存在。
- 点击“修改日期”列头排序，表头出现 ▲ 指示，顺序正确。
- 文本编辑有未保存修改时按 Ctrl+O，先弹出“要保存对‘欢迎.txt’的修改吗？”，取消后窗口保留。
- 输入法（用 CDP `Input.imeSetComposition` 模拟）：在沙箱 iframe 的文本编辑里组字 “nihao” 能正常显示带下划线的候选文本，组字期间内核没有收到键盘上报（`irq.key` 计数保持 0）；提交“你好，世界”后保存，磁盘上的文件内容正是这五个字。真实输入法的候选框位置仍需人工确认。
- 崩溃提示：用 `kernel.kill(pid, 'crashed', '测试崩溃')` 结束 Hello 进程后，窗口关闭并弹出“‘Hello’意外退出 / 测试崩溃”，点“好”后消失。
- 监视面板磁盘图悬停：块 0 显示“超级块”，块 1 显示“块位图”，块 3 显示“索引节点表 · 索引节点 32–63”，数据块显示“数据区 · 空闲”。
- 文件管理器右键菜单在窗口右下角弹出时会被夹回窗口内，不会越界。
- 监视面板的磁盘图改为缓存静态底图，每帧只重绘事件高亮；像素颜色和悬停提示验证无变化。

## 已知与规格的偏差

- 文件对话框（`dialog.openFile`、`dialog.saveFile`）目前只显示“存储阶段加入”的占位提示，阶段 2 实现。
- 监视面板的“窗口”“磁盘”“缓存”“控制”四个区未实现，分别在阶段 2 和阶段 4 加入。
- 阶段 1 没有磁盘，启动流程只发 `devices` 和 `shell.start` 两个步骤，设置使用默认值（spec-kernel 9 允许）。

## 扩展应用（v1 之后）

在三个内置应用之外又补了一批更接近日常操作系统的应用，都跑在同样的容器和 SDK 上：

| 应用 | 说明 | 验证 |
|---|---|---|
| 终端 | `ls / cd / cat / mkdir / touch / rm [-r] / mv / cp / echo >|>> / open / df / date / help / clear / exit`，相对路径、命令历史（↑/↓）、错误码翻译 | 从 Dock 打开后直接输入 `pwd`、`ls /home`、`echo 你好 > /home/终端测试.txt`、`cat`、`df`，文件确实写到磁盘 |
| 计算器 | 表达式求值（括号、优先级、%、正负号）、历史记录、鼠标与键盘 | `(1+2)*3` 得到 9，`50%*8` 得到 4，历史里可点回表达式 |
| 时钟 | 大号时钟 + 秒表（开始/暂停/计次/重置） | 时间每秒刷新，秒表走动 |
| 设置 | 系统信息、磁盘占用与索引节点、已安装应用及体积、快捷键表 | 显示 64 MB / 已用 / 可用，列出 8 个镜像与体积 |

顺带修了一个真实缺陷：**新打开的窗口从来没有把键盘焦点交给容器**，所以“点 Dock 打开应用后直接打字”没有反应。现在容器加载完成时会把焦点交给 iframe，Shell 的 `focusWindow` 也会在对话框未打开时调用 `iframe.focus()`；终端还会在收到 `win.focus` 事件时把焦点放到输入行。

设置里的 Dock 顺序会保留用户原有顺序，新版本新增的内置应用追加到末尾。


## 阶段 5：桌面能力与日常应用

v1 之后的工作都围绕"更像一台真机器"和"应用更好用"两条线推进，全部在真实 Chrome（headless + CDP）里逐项验证过。

| 能力 | 说明 | 验证 |
|---|---|---|
| 锁屏 / 登录 | 启动先显示大时钟、日期、头像；有壁纸时背景用同款壁纸并压暗；无 PIN 时点击/回车解锁，设置页可设 4 位 PIN（输入框 + 错误提示与抖动），解锁带 280ms 淡出；菜单“锁定屏幕”随时锁屏 | 设置 PIN 1234 后锁屏出现输入框；输 0000 提示“PIN 不正确”并保持锁定，输 1234 后进入桌面 |
| 贴边分屏 | 拖动标题栏松手时贴左/右边缘→半屏，贴顶部→最大化 | 文件窗口分别落在左半屏、右半屏、最大化 |
| 桌面壁纸 | 设置新增 `wallpaper`；相册“壁纸”一键设置，设置页可换图/恢复默认渐变；Shell 读 VFS 贴图，失败回退渐变 | 设为 `测试.png` 后立即生效，刷新后保持，恢复默认后渐变回来 |
| 强调色 | 蓝/紫/粉/橙/绿五色；Shell 与容器共享 `--accent`，10 个 CSS 文件改用它 | 切紫色后监视按钮、文件选中行同步变紫，切回蓝色恢复 |
| 文件管理器 | 多选（Cmd/Shift）、拖拽移动、批量重命名（`{n}`）、显示/隐藏点文件、图片缩略图、打开方式与默认应用、Cmd+Shift+N、F2 | 批量重命名 4 个文件得到 `假期-01…04.txt`；默认应用设/恢复后双击行为随之改变 |
| 预览 | PNG/JPEG/WebP/GIF/BMP/AVIF、旋转/水平翻转、另存为 PNG、文件夹内翻页、大小与修改时间 | 800×600 右旋另存为后为 600×800；JPG 正常显示 |
| 相册 | 递归子文件夹与筛选、名称/日期/大小排序、缩略图三档、幻灯片间隔 3/5/10 秒、←/→ 选中、位置、壁纸 | 10 秒间隔 5 秒后不切换，3 秒间隔 3 秒后切换 |
| 备忘录 | 搜索（名称+内容）、就地重命名、导出 Markdown | 搜“电影”只留内容匹配的备忘录；导出文件带 `# 标题` |
| 日历 | 月/周视图切换；每日日程持久化、圆点标记、导出 `.ics`（转义特殊字符） | 周视图显示“12 月 6 日 – 12 月 12 日”，各天带日程条；点 9 日页脚切到 9 日；下一周只显示“下周计划” |
| 终端 | `grep -i/-v/-n`、`find -name/-type`、`ls -l`、`wc -l/-w/-c`、`~` 展开、`cd -`、`history`/`!!`、命令与别名 Tab 补全 | 逐条实测输出与真实 shell 一致 |
| 真实模型跑通（DeepSeek） | 修好 pi-ai 适配层：维护完整 transcript，工具结果按 `ToolResultMessage`（`toolCallId`/`toolName`）回填，不再出现 `totalTokens` 崩溃；新增“Pi（pi-ai DeepSeek）”来源，端点 `api.deepseek.com` 已加入清单白名单 | 用 `deepseek-flash` 完成两轮：模型先调 `write_file` 写入 `/home/pi-deepseek.txt`（内容“来自 DeepSeek 的问候”），再回复“已写入…”；监视面板有两次 `net.fetch` |
| 控制台程序跑通 | 根因：容器导入期间的 syscall 在 `ready` 之前到达，内核 `dispatch` 只接受 `running` 状态 → 丢弃。内核改为把 `starting` 期间的调用排队，`ready` 时按序重放；`console-demo` 随之在终端里输出并回显，`bye` 也能显示后再退出 | 终端里 `run console-demo`：出现横幅、回显“你好，控制台”、`bye`、`控制台程序已结束`；监视面板可见 `tty.write/readInput` 与 `proc.spawn("console-de…")` |
| 控制台流式输出 | `pi-console` 把 provider 的 `onDelta` 增量直接写入 tty（串行泵，避免交错），完成后补换行；mock 提供者也改成按 8 段流式输出（每段 25ms），无 Key 也能看到打字效果 | 终端里 `pi` → 输入“列目录”，任务进行中截图可看到半截 `我会调用 list_di`；结束后变成完整文本与工具行 |
| 控制台 pi 命令 | `pi-console` 增加 slash 命令：`/help`、`/model <name>`、`/provider mock|openai`、`/status`、`/clear`；切换 provider 会按已保存的 Key 重建 provider，否则提示先到设置里填 Key；状态栏/恢复提示按语言显示 | 终端里 `pi` → `/help` 列出命令 → `/status` 显示 `mock · local demo model · 0 messages` → `/model gpt-test` 提示 `No API key saved: open Settings → Agent first.` |
| 通知点击跳转 | 通知面板条目改为按钮：点击后用 `shell.launch(appId)` 打开或聚焦来源应用，并关闭面板 | 触发一条来自文件管理器的通知 → 打开铃铛面板 → 点击条目：面板关闭、文件管理器窗口出现/前移（截图 `phase5-notify-launch.png`） |
| 崩溃通知 | 内核在 `finish(..., 'crashed')` 时发 `notify` 事件（带 `crash: true` 与错误信息）；Shell 用本地化标题「应用崩溃 · <应用名>」显示吐司与通知面板条目，原有崩溃对话框保持不变 | 通过内核把文件管理器以 `crashed` 杀掉：右上角吐司「应用崩溃 · 文件 / 模拟崩溃」，铃铛角标 1，同时出现原有「“文件”意外退出」对话框（截图 `phase5-notify-crash.png`） |
| 通知持久化 | 通知变化时立即写入 `/home/.notifications.json`（最多 50 条）；启动时在磁盘就绪后轮询读取，恢复列表与未读角标。此前尝试"用 effect 防抖写盘"会与首次加载竞争、把文件覆盖成 `[]`，改为"产生通知即写"后消除竞态 | 触发一条通知 → 刷新页面 → 菜单栏铃铛角标仍为 1，通知面板显示「持久化测试 / 刷新后应该还在 / 文件 · 01:33:03」（截图 `phase5-notify-persist.png`） |
| 通知接入更多事件 | 文件管理器安装应用后发「已安装应用」，终端 `pi` 每次任务完成发「智能体任务完成」并带首行摘要 | 终端里 `pi` → “列目录”：右上角吐司「智能体任务完成 / 工具返回：d 文档」，铃铛角标 +1（截图 `phase5-notify-pi.png`）；安装通知代码同路径，未单独截图 |
| 全局搜索 | 新增 Spotlight 覆盖层：`Ctrl+Shift+Space` 全局唤出（走 `GLOBAL_SHORTCUTS` → loader 上报 → 内核 InputDevice，因此应用窗口聚焦时也生效），菜单栏放大镜同样可开；搜索应用名（中/英）与 `/home` 下文件（递归 3 层），↑↓ 选择、回车打开、Esc 关闭；文件通过新的 `kernel.openPathAsShell()` 打开 | 打开文件管理器后再按 Ctrl+Shift+Space：搜索框出现，输入“最近”得到 `FILE 最近文档.json /home/最近文档.json`；输入“文件”回车打开文件管理器窗口（截图 `phase5-spotlight.png`、`phase5-spotlight-file.png`） |
| 通知中心 | 新增 `notify` 系统调用（bus 事件 `notify`）；Shell 订阅后显示右上角吐司（4.5s 自动消失）、菜单栏铃铛与未读角标、通知面板（应用名 + 时间、清空）；文件管理器删除后发送“已移到回收站”通知，中英双语 | 文件管理器删除 `notify-test.txt` 后：右上角出现吐司「已移到回收站 / notify-test.txt」，铃铛角标为 1；点击铃铛打开面板，条目显示「已移到回收站 … 文件 · 01:17:13」；截图 `phase5-notify.png` |
| 拖文件到桌面 | 文件管理器拖拽时额外写入 `application/x-jsa-paths`（绝对路径）；桌面壁纸监听 dragover/drop，把文件或目录**递归复制**到 `/home/桌面`（重名自动加序号），图标随后刷新 | 用带该 MIME 的 DragEvent 把 `/home/最近文档.json` 放到桌面：`/home/桌面` 出现 `最近文档.json`，图标列表同步显示（截图 `phase5-desktop-drop.png`）。真实鼠标拖拽链路未单独验证 |
| 画图工具栏 | 窄窗口下工具栏原本换行两排。撤销/重做/清空/填充形状改为 28px 图标按钮（↶ ↷ ⌫ ◧，保留 title/aria-label），色板 18→16px、取色器 24px、粗细滑杆 84px，工具栏固定单行 38px 高 | 860px 窗口下工具栏一行显示：打开/保存/三个图标/颜色/粗细（截图 `phase5-paint.png`） |
| 主题泄漏审计 | 新增 `scripts/audit-theme.mjs`（`npm run audit:theme`）：解析每个应用 CSS 的规则链，找出「浅色应用里没有 `[data-theme='dark']` 作用域的深色 background」并列出；用它清掉 4 个应用 5 处泄漏（文件选择器的取消按钮、画图工具栏按钮、备忘录保存禁用态、相册状态栏）——这些在浅色模式下曾渲染成深色块 | 审计输出 `no unscoped dark backgrounds`（exit 0）；相册状态栏与画布工具按钮恢复浅色（截图 `phase5-theme-audit.png`） |
| 相册视觉 | 工具栏改为无边框按钮 + 悬停底色，尺寸切换改为分段控件（选中项白底），空相册加图标与提示；缩略图圆角 9 + 悬停抬升阴影。又发现同一类缺陷：`.photos-grid`、`.photos-interval` 的深色样式写在全局，浅色模式下相册主体黑底、间隔选择器黑底，已改为仅 `[data-theme='dark']` 生效并补浅色默认 | 向 `/home/图片` 放 3 张测试图：浅色相册白底、3 张缩略图带名称、分段尺寸控件与浅色间隔下拉正常（截图 `phase5-photos.png`） |
| 设置分栏导航 | 设置页改为「左侧分组导航 + 右侧内容」：通用（关于/外观/Dock/默认打开/启动项/快捷键）、安全（安全/权限/用户）、系统（本机/磁盘/自动锁屏/回收站/勿扰）、智能体；点击滚动到对应分区，滚动时高亮当前分区（scroll spy）；两栏独立滚动；窗口默认 760×560，窄窗口（<520px）自动降级为顶部横向导航 | 打开设置：左栏 4 组 15 项，点「外观」滚动并高亮，右侧只滚动内容区（截图 `phase5-settings-nav.png`） |
| 视觉第二轮 | 设置/商店/终端统一观感：设置分区卡片圆角 12+细边框、行高 30 与分隔线、输入框/按钮圆角 7 + 聚焦光环、控件加宽（来源 190px、端点 210px）；商店卡片描边/悬停抬升、推荐卡虚线区分；终端改等宽字体、行高与更暗底色。另修一个真实缺陷：`.pin-input`/`.theme-button` 把**深色主题样式写在了全局作用域**，浅色模式下输入框文字接近白色（看起来像禁用），已改为仅 `[data-theme='dark']` 生效并补浅色默认值 | 浅色设置页：端点/模型/Key 文字清晰、按钮正常；商店卡片悬停有抬升（截图 `phase5-polish2.png`） |
| 视觉第一轮 | 引入共享设计 token（字体栈、圆角 12/8/20、三级文字色、窗影/边框）；重做窗口 chrome（30px 标题栏、细分隔线、非激活态灰标题、分层阴影）、Dock（semi-blur 容器、46px 图标、悬停上浮、分隔线、启动台按钮）、文件管理器（行高 28、悬停/选中色、侧栏 140px、工具按钮圆角）；备忘录列表行圆角与悬停 | 打开文件/备忘录：标题栏层次清楚、Dock 图标悬停上浮、文件行可选中有底色（截图 `phase5-polish.png`） |
| Dock 去重加固 | 查清「Dock 出现两个相同应用」：`dock` 只是字符串数组，历史上安装/开关/拖拽几条路径都直接 append，不校验是否已存在；旧配置里就留下了重复项。现在四层保证：设置加载去重、`updateSettings` 去重、设置面板勾选不再重复追加、Dock 渲染前再按 id 去重（手改配置也不怕）。新增 1 条单元测试 | 往用户配置里写 `['files','files','notes','files','terminal','notes']` 后重载：`settings.dock` 收敛为唯一列表，Dock 渲染 0 重复（截图 `phase5-dock.png`） |
| 全部应用入口 | 新增 Launchpad：Dock 末尾 ▦ 按钮打开全屏应用浏览器，列出所有已安装的可视化应用（当前 28 个），支持按名称/id 搜索、显示总数、点击启动、Esc 关闭。修掉「只知道 Dock 上那几个应用」的问题 | 点 ▦：显示「共 28 个应用」，输入「文件」只剩文件管理（截图 `phase5-launchpad.png`） |
| 智能体只留终端 | 按用户要求移除图形版「智能体」应用：`scripts/build-apps.mjs` 排除 `src/apps/agent`（源码与 lib 保留给 `pi-console` 复用），默认 Dock 去掉 `agent`，启动时自动清理 Dock 中已不存在的应用；终端 `pi` 仍是唯一 TUI 入口 | 重建后镜像 31 → 30、Launchpad 29 → 28，Dock 无智能体图标；`pi` 命令仍可启动 pi-console |
| 应用安装自愈 | 修「应用显示不全」的根因：构建期间 dev server 对缺失文件回退 index.html，被当作 manifest/icon 写进 `/apps` 并记录 hash，之后永远跳过重装。现在安装前校验 manifest 与 icon，fetch 加 `?v=hash` 破缓存，启动时检测已记录但文件损坏的应用并强制重装 | 故意保留损坏的 `/apps/files/manifest.json` 后重载：自愈重装，30/30 图标有效、`images.list()` 从 4 恢复到 30；新增「文件被错误页覆盖时重装」单元测试（218 → 219） |
| 恢复已卸载应用 | 商店新增「已卸载的应用」区：从 `/system/disabled.json` 读出被卸载的内置应用，点「恢复」调用新系统调用 `images.restore`（从 `/images` 或 `/store` 重新拷贝镜像到 `/apps`）并移出禁用列表；解决了「卸载内置应用后无法找回」的问题 | 卸掉单位换算后商店出现「已卸载的应用 / converter / 恢复」；点恢复 → 提示「已恢复: 单位换算」，卡片消失、应用回到网格（截图 `phase5-store-restore.png`）；顺带发现并修掉初版只认 `/images` 导致可选应用恢复失败的 bug |
| 文件属性 | 文件管理器右键菜单新增「属性」：弹窗显示路径、种类、大小、修改时间（目录大小显示 —）；顺带清掉了 i18n 字典里两个重复 key（`fm.modified` / `fm.kind` 等） | 右键 `log-test.txt` → 属性：显示 `/home/log-test.txt`、文本、1 B、`2026/12/12 07:31:46`（截图 `phase5-file-properties.png`） |
| 目录版本一致性检查 | 安装时解析下载的 `manifest.json`，若其 `version` 与目录条目不一致则取消安装并提示「目录版本与包内版本不一致 (a ≠ b)」；之前只改目录版本会导致「更新后版本不变」的困惑 | 把服务端天气目录改成 0.2.0、包内仍 0.1.0：点安装 → 提示 `目录版本与包内版本不一致: weather (0.1.0 ≠ 0.2.0)`，`/apps/weather` 未创建（截图 `phase5-store-version-mismatch.png`） |
| 商店搜索 | 已安装应用上方新增搜索框：按名称或 id 过滤（不区分大小写），与分类分组叠加；只有匹配项的分组才显示 | 输入「计算」：只剩「效率」分组与计算器一张卡片（截图 `phase5-store-search.png`）；顺带修了两处布局问题：分类标题与卡片之间的空白行、单张卡片被拉伸到整行高 |
| 商店分类 | 已安装应用网格按类别分组显示：工具、效率、媒体、游戏、系统（`CATEGORY_OF` 映射，未知归系统），类目标题横跨整行；商店里不再是一长串平铺卡片 | 打开商店：工具组 9 个（文件/终端/磁盘工具/活动监视器/系统日志/密码管理/备份/设置/应用商店），其后是效率、媒体、游戏、系统组，共 30 张卡片（截图 `phase5-store-groups.png`） |
| 整理应用与去重 | 新增 `docs/apps.md`：逐应用列出系统调用与权限、区分「深度集成 / 纯本地 UI / 控制台程序」，并写清 pi 的真实依赖与验证记录。修去重：设置加载时对 `dock` 去重（旧版本可能重复追加）、桌面渲染前再 `Set` 去重、应用商店「推荐」区不再重复列出已同步到「在线目录」的应用、商店网格隐藏 `hello/console-demo/pi-console` 三个示例镜像 | 当前 Dock 17 个图标标题无重复；在线目录只保留下载未安装或有更新的应用（无内容时提示「都已安装且是最新版本」），与下方已安装网格不再重复；商店网格 30 项、名称无重复（截图 `phase5-appstore-dedup.png`） |
| 音乐切歌 | 音乐播放器新增 ‹ / › 上一首、下一首（列表循环），播放自然结束时自动切到下一首并继续播放；播放逻辑抽成 `playTrack(track, autoNext)` | 点 › → 欢乐颂，点 ‹ 两次 → 小星星（首尾循环），激活项高亮随之变化（截图 `phase5-music-nav.png`）；自动连播未单独计时验证 |
| PIN 失败限速 | 锁屏 PIN 连续输错 5 次后锁定 30 秒：输入框与解锁按钮禁用，提示「尝试次数过多，请 N 秒后再试」，倒计时结束自动恢复 | 设置 PIN 后锁屏并连错 5 次：提示「尝试次数过多，请 30 秒后再试」且输入框 disabled（截图 `phase5-lock-cooldown.png`） |
| 通知稍后提醒 | 通知行新增 ⏰「5 分钟后再提醒」：把标题/正文写入 `/home/.snoozed.json` 并移除当前条目；Shell 每 5 秒检查，到期重新发通知。配 1 条单元测试 | 点某条通知的 ⏰：面板条数 13 → 12，文件记录「5 分钟后」的时间戳；种入一条已到期记录后 5 秒内「到期提醒」重新出现（截图 `phase5-notify-snooze.png`） |
| 按应用静音通知 | 新增 `settings.mutedApps`：通知中心每个应用分组标题右侧有 🔔/🔕 按钮，静音后该应用不再弹吐司（仍记录到通知中心与角标）；与全局勿扰独立叠加 | 静音「文件」后触发 files 通知：吐司数 0、通知仍进列表；取消静音后同来源通知重新弹吐司（截图 `phase5-notify-mute.png`） |
| 文件管理器筛选 | 工具栏新增筛选框（Ctrl+F 聚焦、Esc 清空并失焦）：按名称过滤当前目录（不区分大小写），与隐藏文件开关、排序叠加生效 | 在 `/home` 输入「桌面」：列表只剩「桌面」一行，底部显示「1 项」（截图 `phase5-files-filter.png`） |
| i18n 键覆盖测试 | 新增 `src/shared/i18n.test.ts`：扫描 `src/**` 中所有 `t('key')` 与 `tr(language, 'key')` 字面量引用（当前 652 个），断言每个 key 都在字典里，并校验每条都有中英两个非空字符串。防止再出现「锚点写错 → key 不存在 → 静默返回 key 名」的问题 | `npm test`：31 个文件、217 条通过（215 → 217）；缺失 key 列表为空 |
| Hello 示例英文化 | 把 Hello 示例应用的提示、按钮、对话框文案、日志与占位符改为 i18n（新增 `hello.*` 键）；同时修掉一次锚点错误（`hello.hint` 键不在字典里，静默失败） | 切到 English 打开 Hello：正文无中文残留，按钮/提示/占位符均为英文（截图 `phase5-hello-en.png`） |
| 活动监视器排序筛选 | 表头改为可点击排序列（PID/应用/调用数/速率/文件），右上角箭头切换升降序；新增按应用名筛选输入框 | 筛选 `calc` 后只剩两个 calculator 进程；点「应用」表头后按字母排序（activity、calculator、calculator、disk、notes）（截图 `phase5-activity-sort.png`） |
| 磁盘分区占用 | 磁盘工具新增「分区占用」：递归统计 `/home`、`/apps`、`/system` 的文件字节数（带 4000 项预算防失控），用条形图展示相对占比；磁盘应用申请了 `fs: ["/"]` 权限 | 打开磁盘工具：`/home 20.1 KB`、`/apps 11.17 MB`、`/system 681.9 KB`，条形长度与数值一致（截图 `phase5-disk-usage.png`） |
| 会话恢复 | 新增 `settings.sessionApps`：Shell 订阅窗口管理器变化，把打开的 appId 去重后（≤8）持久化；启动时 `restoreSession()` 重新拉起这些应用。新增窗口注册表变化时立即写盘 | 打开计算器与备忘录（设置记录 `["calculator","notes"]`）→ 刷新页面 → 两个窗口自动恢复；截图 `phase5-session-restore.png` |
| 扫雷 | 新增扫雷小游戏：`logic.ts`（布雷、邻居计数、翻开泛洪、插旗、胜利判定）+ 界面（10×10、12 雷、计时、剩余雷数、结束状态、右键插旗），配 5 条单元测试。修了一个真实死循环：随机布雷可能反复命中同一格，改成从剩余空格列表里抽取 | 启动后翻开一格显示数字、右键插旗后剩余雷数变为 11（截图 `phase5-minesweeper.png`）；测试 210 → 215 |
| 2048 游戏 | 新增内置小游戏 2048：`logic.ts`（合并行、四向移动、随机生成、无解检测）+ 应用界面（4×4 棋盘、得分/最高分、新游戏、结束遮罩、方向键/WASD），最高分存 `/home/.2048-best.json`；配 8 条单元测试（合并、四向、无移动、生成、无解） | 启动后按 ←↑→↓←↑：棋盘出现 8/4/2 等方块，得分 16、最高分同步为 16（截图 `phase5-2048.png`）；测试 202 → 210 |
| 在终端中打开 | 文件管理器右键目录（或空白处=当前目录）新增「在终端中打开」，通过 `proc.spawn('terminal', [path])` 传目录；终端启动时读取 `sys.args[0]`，若是目录则切到该目录 | 右键「文档」→ 在终端中打开：终端提示符为 `/home/文档 $`，系统调用流可见 `proc.spawn("terminal", [...])`（截图 `phase5-open-terminal.png`） |
| 全应用冒烟测试 | 新增 `scripts/smoke-apps.mjs`：通过 CDP 依次启动全部已安装应用，检查进程存活与渲染内容（`console-demo`/`pi-console` 是无窗口控制台程序，允许无 DOM），失败时非零退出 | 对 31 个已安装应用逐个启动检查：**31/31 通过**（29 个有界面应用均渲染出内容，2 个控制台程序按预期无窗口） |
| 搜索单位换算 | Spotlight 识别 `<数值> <单位> in/to <单位>`（支持 `->`/`→`），复用单位换算应用的 `UNITS/convert`，同类别时给出结果，单位名随语言显示，点击复制到剪贴板 | `10 km in mi` → `6.213711922 英里`；`100 f to c` → `37.77777778 摄氏度`；点击后剪贴板为结果（截图 `phase5-spotlight-units.png`） |
| 搜索内联计算 | Spotlight 识别算术输入（数字与运算符），用计算器的求值器算出结果作为首条 `=` 结果；支持 `*`/`/` 自动归一化为 `×`/`÷`；点击或回车把结果写入系统剪贴板并关闭。顺带修正菜单栏图标按钮共用了 `.menubar-search` 类导致的混淆（改为 `.menubar-icon`） | 输入 `12*3+4`：首条显示 `40` 与「12*3+4 = 回车复制结果」，点击后 `clipboardRead()` 返回 `40`；`2^10` 显示 `1024`（截图 `phase5-spotlight-calc.png`） |
| 系统日志应用 | 内核新增事件环形缓冲（最近 500 条，过滤 `cache.*`/`disk.*` 高频事件），通过 `log.list` 暴露给应用；新增「系统日志」应用：时间/事件类型/PID/摘要四列，可按类型筛选、每 2 秒刷新 | 打开日志后再启动计算器：列表出现 `proc.spawn`、`win.create`、`win.focus`、`proc.ready`、`sys.enter` 等事件，共 25 条；按类型筛选可用（截图 `phase5-logs.png`） |
| 回收站保留时间 | 设置新增「回收站」保留时间（永久/7/30/90 天，`settings.trashRetentionDays`，内核校验 0–365）；新增 `trash-cleaner.ts`：按索引 `at` 删除过期文件并重写索引，Shell 启动时与每 6 小时执行；配 2 条单元测试 | 种入 40 天前与 2 天前的两条回收站记录（保留 30 天）→ 刷新后 `.trash` 只剩近期那条，设置页显示「回收站保留时间 30 天」（截图 `phase5-trash-retention.png`）；测试 200 → 202 |
| 智能体英文 | 智能体的状态提示、自检提示、模型下拉选项、流式标记等改为 i18n（新增 `ag.*` 键）；顺带修掉「Model来源」这种汉英拼接，改用 `agent.modelSource` | 切到 English 打开智能体：模型设置区与 TUI 全英文，正文扫描无中文残留（截图 `phase5-agent-en.png`） |
| 英文文案补齐 | 把设置页的状态提示、相册的排序/尺寸/数量/空态提示、计算器「清空」等硬编码中文改为 i18n 键（新增 `set.errReadApps`/`set.saved`/`set.agent*`/`set.unknown`/`set.unavailable`/`set.defaultGradient`、`photos.*`、`calc.clearHistory`）；`set.unknown` 重复定义已合并 | 切到 English 后打开设置：正文只剩「中文」语言按钮与用户数据（用户名）是中文；相册工具栏/页脚也变英文（截图 `phase5-photos-en.png`、`phase5-settings-en.png`） |
| 商店版本更新 | 应用商店在线目录比较「目录版本」与「已安装清单版本」（`compareVersions`），更高时按钮变「更新」并显示 `0.1.0 → 0.2.0`；点更新走同一套下载→验签→哈希→权限→安装流程 | 把服务端天气目录与 manifest 都改成 0.2.0：卡片显示「0.1.0 → 0.2.0 更新」，点更新并允许后 `/apps/weather/manifest.json` 变为 0.2.0、按钮回到「已安装」（截图 `phase5-store-update.png`、`phase5-store-updated.png`）；注意只改目录版本、不改包内 manifest 时版本不会变（已记录） |
| 闹钟 | 时钟新增「闹钟」页签：时间 + 标签 + 添加，列表可开关/删除，数据存 `/home/.alarms.json`；Shell 每 20 秒 `fireDueAlarms`，每天到点通知一次并记录 `lastFired` 日期。配 3 条单元测试（到点触发、同日不重复、未到点/停用不触发） | UI 添加「07:30 晨间闹钟」；关闭时钟窗口后种入一条当前时刻的闹钟：25 秒内通知中心出现「系统闹钟测试 / 闹钟 07:07」，文件 `lastFired` 记为当天（截图 `phase5-clock-alarm.png`）；测试 197 → 200 |
| 计算器科学模式 | 求值器拆到 `logic.ts` 并扩展：`^` 幂（右结合）、π/e 常量、sin/cos/tan/log/ln/sqrt/abs 函数、百分号与一元负号保持；错误改为 `calc.*` 键由应用翻译。界面加「科学」开关与一排紧凑按键（sin cos tan log ln √ x^y π），并压缩布局让 6 行键盘在 420 高窗口内完整显示 | 打开科学模式点 π × 2 =：显示 `π×2` → `6.28318530718`；`sqrt(9)` → 3；单测新增 4 条（193 → 197）（截图 `phase5-calculator-sci.png`） |
| 空闲自动锁屏 | 设置新增「自动锁屏」：从不 / 1 / 5 / 15 / 30 分钟（`settings.lockAfterMinutes`，内核校验 0–240）；Shell 监听 pointerdown/keydown/wheel 记录最后活动时间，每 10 秒检查一次，超时进入锁屏 | 设为 1 分钟并停止操作：70 秒后出现锁屏界面；解锁后设置在「自动锁屏」处显示「1 分钟」（截图 `phase5-auto-lock.png`、`phase5-auto-lock-setting.png`） |
| 提醒与索引测试 | 补 `reminder-scheduler`（到期提醒发通知并置 done、已完成不重复、无到期不动文件）与 `search-index`（文件/正文/提醒/备忘录条目、写入索引并在 epoch 未变时复用）单元测试；同时修了测试桩里 `vfs` 双签名调用问题 | `npm test`：25 个文件、193 条通过（189 → 193） |
| 调度器测试 | 为最近两轮的系统调度补单元测试：`automations.isDue`（间隔未到/已到、禁用不触发、每日任务在时间点后触发且当天只触发一次）与 `fireDueTimers`（到期通知并从文件移除、无到期时不动文件） | `npm test`：23 个文件、189 条通过（184 → 189） |
| 终端进程命令 | 终端新增 `ps`（PID/应用/状态/调用数/文件/运行时长，数据来自 `sys.proc.list`）与 `kill <pid>`（`sys.proc.kill`），补进中英文 `help` | 打开计算器 + 终端执行 `ps`：列出 calculator、terminal；`kill 1` 后输出「已结束进程 1」，计算器消失，进程表只剩 terminal（截图 `phase5-terminal-ps.png`） |
| 搜索最近文档 | Spotlight 空查询时先展示 `/home/最近文档.json` 里的最近文档（最多 5 条，副标题标注「最近使用」），点击用默认应用打开 | 写入两条最近文档后打开搜索：前两条为 `说明.md`、`欢迎.txt`，副标题带「最近使用」，其后才是应用与文件（截图 `phase5-spotlight-recent.png`） |
| Markdown 预览 | Quick Look 对 `.md/.markdown` 用内置小渲染器（`markdown.ts`：标题、粗斜体、行内代码、代码块、有序/无序列表、引用、分隔线，HTML 转义）渲染成富文本；配 3 条单元测试 | 打开 `/home/桌面/说明.md`：浮层渲染出「项目说明」一级标题、加粗 Markdown、代码块等（截图 `phase5-markdown-preview.png`）；测试 181 → 184 |
| 快速预览 | 文件管理器选中文件按**空格**弹出 Quick Look：文本显示内容（≤64 KB，超出提示）、图片显示缩略大图、目录显示提示；Esc 或再次空格关闭；文件大小按 B/KB 显示 | 选中 `/home/桌面/预览测试.txt` 按空格：浮层显示「预览测试.txt / 33 B / Quick Look 预览内容…」，Esc 关闭（截图 `phase5-quick-look.png`） |
| 系统级提醒 | 提醒事项的触发从应用 `setTimeout` 移到 Shell：新增 `reminder-scheduler.ts`，每 5 秒扫描 `/home/.reminders.json`，到期的发通知并标记 `done`；应用只负责列表展示与 3 秒轮询刷新 | 在提醒事项未运行的情况下种入 3 秒后的提醒：8 秒后文件 `done: true`，通知中心出现「提醒事项 / 系统级提醒测试」（截图 `phase5-reminder-system.png`） |
| 系统级倒计时 | 倒计时改为写入 `/home/.timers.json`（label/body/at），Shell 每秒 `fireDueTimers` 检查并通知，触发后清空该条；应用启动时读取未到期计时恢复显示，重置会清除。通知正文包含真实时长 | 设 3 秒计时器后立即关闭时钟窗口：文件记录 `at`，约 3 秒后通知中心出现「计时结束 / 设定的 3 秒已经到了」，计时文件清空（截图 `phase5-clock-system-timer.png`） |
| 时钟：计时器与世界时钟 | 时钟应用扩展为四个页签：时钟 / 秒表 / **计时器**（分+秒输入、倒计时、结束触发 `sys.notify`，文案带真实时长）/ **世界时钟**（上海、东京、伦敦、纽约、洛杉矶、悉尼，显示当地时间与跨日偏移）；`clock.timerBody` 由「{n} 分钟」改为按时长单位拼接 | 世界时钟页 6 行时间正确（伦敦/纽约/洛杉矶显示 -1 天）；设 2 秒计时器 → 倒计时归零为 `00:00` → 通知中心出现「计时结束 / 设定的 2 秒已经到了」（截图 `phase5-clock-world.png`、`phase5-clock-timer.png`） |
| 单条通知删除 | 通知中心每条右侧新增「×」，删除后同步更新面板、吐司与持久化文件；条目从 `<button>` 改为「行 + 主按钮 + 删除按钮」，避免按钮嵌套 | 触发 3 条通知后删掉中间一条：面板剩 2 条（通知三、通知一），`.notifications.json` 也剩 2 条（截图 `phase5-notify-dismiss.png`） |
| 通知分组 | 通知中心按来源应用分组：组头显示应用名、条数、折叠箭头，点击组头折叠/展开（多于一才可折叠） | 触发 files×2、backup×1 三条通知：面板显示「备份 1」「文件 2」两组、共 3 条；折叠「文件」后只剩 1 条（截图 `phase5-notify-groups.png`、`phase5-notify-collapsed.png`） |
| 吸附预览 | 拖动窗口靠近边缘/四角时，按目标区域实时显示半透明蓝色预览框（与最终吸附矩形同算法），松手后消失 | 把计算器拖向右下角：拖动过程中出现 564×420 的预览框，松手后窗口吸附到该位置（截图 `phase5-snap-preview.png`） |
| 四角吸附 | 窗口拖到屏幕四角时按象限半宽半高吸附（`snap` 新增 `top-left/top-right/bottom-left/bottom-right`，仍遵守窗口最小尺寸），顶部中央仍是最大化 | 把计算器标题栏拖到右下角：窗口吸附到右下象限（x=580、宽 564，底边贴 Dock 上方）（截图 `phase5-quarter-snap.png`） |
| 公钥固定 | 构建时把 Ed25519 公钥写进 `src/shared/store-public-key.json`（内置到应用商店）；同步目录时比对公钥，不一致直接拒绝并提示「目录公钥与内置公钥不一致」，不再展示条目 | 正常目录：同步显示 3 张卡片并成功安装番茄钟；把 `dist/store/index.json` 的 `publicKey.x` 换掉后同步：提示公钥不一致且「在线目录」不渲染（截图 `phase5-pinned-trusted.png`、`phase5-pinned-reject.png`） |
| 目录签名验签 | `build-apps.mjs` 生成/复用本地 Ed25519 密钥（`scripts/.store-key.json`，gitignore），对 `id:mainHash` 签名并把签名与公钥写进目录；应用商店在线安装时先用 WebCrypto 验签，失败提示「签名校验失败，已取消安装」，再校验 SHA-256 | 正常安装天气成功；篡改目录里番茄钟的签名后安装：提示签名校验失败且 `/apps/pomodoro` 不存在（截图 `phase5-signature-fail.png`） |
| 切换器鼠标交互 | 切换器条目支持鼠标悬停选中、点击直接切到该窗口；图标从 `<img>` 改为首字色块（应用图标在切换器里渲染不可靠） | 打开切换器后点击「计算器」条目：浮层关闭，计算器窗口变为活动窗口（截图 `phase5-switcher.png`） |
| Alt+Tab 切换器 | 桌面新增窗口切换器：按住 Alt 连按 Tab 在窗口间循环（焦点历史排序，最近使用的排最前），Shift+Tab 反向，松开 Alt/回车切到选中窗口，Esc 取消；浮层列出应用图标、名称与窗口标题 | 打开计算器与备忘录后按 Alt+Tab：浮层显示「备忘录 / 计算器」，默认选中计算器，再按 Tab 选中备忘录，松开 Alt 后备忘录窗口获得焦点且浮层消失（截图 `phase5-switcher.png`） |
| 密码强度提示 | 密码管理在密码框下显示强度条与文字（弱/中/强 + 字符类别数）：<10 位或 <2 类为弱，≥10 位且 ≥2 类为中，≥12 位且 ≥3 类为强 | `123` → 「弱 · 1/4」，`abcDEF123!` → 「中 · 4/4」，17 位混合密码 → 「强 · 4/4」（截图 `phase5-vault-strength.png`） |
| 保险库搜索与导入导出 | 密码管理新增条目搜索（按名称/用户名）；导出为 `/home/vault-export.json`（仍是加密格式）；导入从指定路径读取并校验版本，导入后要求重新输入该库主密码 | 搜索 `git` 只剩 GitHub、`zzz` 显示「没有匹配条目」；导出文件 278 字节且**不含明文**；删除 `.vault.json` 后导入导出文件 + 主密码 `test123` → GitHub 条目恢复（截图 `phase5-vault-search.png`、`phase5-vault-import.png`） |
| 密码管理增强 | 新增「随机生成」（16 位、含大小写/数字/符号）与**自动锁定**（1/5/15 分钟可选，按鼠标/键盘活动计时，超时清空内存并提示「已自动锁定」） | 生成 `kScVvBEk9@_vFR-T`；把自动锁定设为 1 分钟并停止操作，65 秒后应用回到主密码界面且提示「已自动锁定」（截图 `phase5-vault-autolock.png`） |
| 密码管理应用 | 新增内置应用「密码管理」：首次设置主密码（≥6 位）→ PBKDF2-SHA256 20 万轮派生 AES-256-GCM 密钥，条目 JSON 加密后写 `/home/.vault.json`（salt/iv 随机）；解锁后可增删改条目、复制密码到系统剪贴板、锁定清空内存 | 创建主密码 `test123` → 添加 GitHub/me@example.com → 磁盘文件只有 salt/iv/密文，**不含明文**；锁定后输错密码提示「主密码不正确」，输入正确后条目恢复（截图 `phase5-vault.png`、`phase5-vault-unlocked.png`） |
| 文档整理 | README 重写「现在能做什么」：27 个镜像的应用表（含智能体）、桌面与窗口、系统能力（通知/搜索/剪贴板/多用户/启动项/权限/备份/自动化）、截图索引与已知限制；测试数更新为 181；修正过期的「内置应用只有 files/textedit/paint」等描述 | 打开 README 可见完整应用清单与能力分组（截图索引指向 `docs/screenshots/`） |
| 自动化动作扩展 | 自动化新增动作：**运行备份**（生成 `/home/.backup-last.json` 并发通知）、**清空回收站**（删除 trash 文件并清空索引）、**锁定屏幕**（发 `system.lock`，Shell 收到后进入锁屏）；界面动作下拉扩展到 5 项 | 种入「每 1 分钟 · 清空回收站」→ 30 秒后 `.trash` 只剩 `.index.json`、收到通知；再种入「每 1 分钟 · 锁定屏幕」→ 30 秒后出现锁屏界面（截图 `phase5-automation.png`） |
| 自动化应用 | 新增内置应用「自动化」：按「每 N 分钟」或「每天 HH:MM」触发「发通知 / 打开应用」，可启用/停用/删除，数据存 `/home/.automations.json`；Shell 每 30 秒用 `runDueAutomations` 检查并执行。顺带修了一个通知 bug：吐司 4.5 秒超时会把通知从历史里一并删掉，改为只隐藏吐司、保留通知中心记录 | 新建「每分钟提醒喝水」→ 写盘；种入一条 `lastRun: 0` 的自动化后等待 30 秒：`lastRun` 被更新，通知中心出现「自动化测试 / 自动化已触发」（截图 `phase5-automation.png`、`phase5-automation-panel.png`） |
| 模糊匹配 | 新增 `src/shared/fuzzy.ts`（Levenshtein + 容错阈值：3–5 字母允许 1 个编辑、更长允许 2 个），Spotlight 的应用名/文件名匹配加入模糊回退；配 5 条单元测试 | 输入 `calender` 命中「日历」，输入 `setings` 命中「设置」；测试总数 177 → 181（截图 `phase5-fuzzy.png`） |
| 片段高亮 | 搜索片段中把命中的查询词用 `<mark>` 包起来高亮（可多次命中），路径部分不高亮 | 搜索「内容标记」：片段里「内容标记」高亮显示（截图 `phase5-highlight.png`） |
| 搜索片段 | 正文命中的文件在结果副标题里显示匹配上下文（前后各截一小段、去换行、两端加省略号），而非只有路径 | 搜索「内容标记」：结果副标题显示 `/home/全文测试.txt · 第一段无关内容。 这是全文搜索的内容标记 42…`（截图 `phase5-snippet.png`） |
| 全文搜索 | 索引对 `.txt/.md/.json/.css/.js/.log` 且 ≤32 KB 的文件额外保存前 4000 字符；Spotlight 匹配时同时看路径与正文，命中即作为 FILE 结果返回 | 新建 `/home/全文测试.txt` 写入「这是全文搜索的内容标记 42」→ 搜索「内容标记」命中 `FILE 全文测试.txt`（截图 `phase5-fulltext.png`） |
| 索引增量失效 | 内核新增 `fsVersion()`（目录变更计数，`notifyDir` 时自增）；索引文件记录 `epoch`，打开搜索时若 epoch 不一致立即重建，不再等 2 分钟 | 打开搜索无「新文件」结果 → 新建 `/home/新文件-增量.txt`（epoch 10→13）→ 再打开搜索即可搜到 `FILE 新文件-增量.txt`（截图 `phase5-index-incremental.png`） |
| 搜索索引持久化 | 新增 `src/shell/search-index.ts`：把文件、提醒、日程、邮件主题、备忘录名收集成索引，写入 `/home/.search-index.json`（含时间戳与 home），2 分钟内复用，过期或缺失时重建；Spotlight 改为读索引而不是每次全量扫描 | 首次打开搜索生成索引（10 条）；删掉索引文件再打开：自动重建且仍能搜到「索引测试提醒」（条目显示来源「提醒事项」）（截图 `phase5-spotlight-index.png`） |
| 磁盘工具应用 | 新增内置应用「磁盘工具」：读取 `fs.statfs`（总/已用/可用、块大小、块数、索引节点）与新的 `disk.cache`（缓存块/脏块/命中率/上次落盘），图形化使用率进度条，支持「立即同步」（`fs.sync`）与每 2 秒刷新 | 打开磁盘工具：`10.40 MB / 64.00 MB · 16.3%`，块 16384、索引节点 184/1024、缓存 2048 块、命中率 91%；点「立即同步」提示「已落盘」（截图 `phase5-disk.png`） |
| 调用速率 | 活动监视器用两次采样的差计算每个进程的**系统调用速率**（次/秒），新增「速率」列；空闲应用为 0.0/s，正在轮询的应用可见非零速率 | 同时开文件管理器与活动监视器：`activity` 行约 0.5/s（自身 `proc.list` 轮询），`files` 空闲 0.0/s（截图 `phase5-activity-rate.png`） |
| 结束进程 | 新增 `permissions.system`（信任的系统应用，仅「活动监视器」持有），`proc.kill` 允许它结束任意进程；活动监视器每行加「×」按钮，确认后结束进程并刷新。设置的应用权限面板与安装确认对话框都会显示「管理系统进程」。踩坑：`validateManifest` 用白名单重建 permissions，最初漏了 `system`，导致运行时报 `spawn is not permitted`——补上后正常 | 打开计算器与活动监视器 → 点计算器行的 × → 弹「结束 “calculator” (PID 1)？未保存的数据会丢失」→ 确认后列表只剩 activity，计算器窗口消失（截图 `phase5-activity-kill.png`） |
| 活动监视器应用 | 新增内置应用「活动监视器」：新增 `proc.list` 系统调用 + SDK `sys.proc.list()`，展示 PID/应用/状态/系统调用数/打开文件数/运行时长，可按 PID 或调用次数排序，每 2 秒自动刷新 | 同时打开文件管理器与活动监视器：表格显示 2 个进程、共 8 次系统调用；`activity` 行调用数随刷新增长，点「调用」按调用数排序（截图 `phase5-activity.png`） |
| Dock 右键菜单 | 菜单项全部本地化（新建窗口/退出/强制退出），新增「显示所有窗口」（多于一个窗口时）与「从 Dock 移除」（写回 `settings.dock`） | 右键 Dock 里的终端：菜单显示「新建窗口 / 从 Dock 移除」；点移除后 `dock` 从 16 项变 15 项且不再包含 terminal（截图 `phase5-dock-menu.png`） |
| Dock 拖动排序 | Dock 图标支持 HTML5 拖拽：拖动到另一图标上即重排 `settings.dock` 并落盘；拖动中的图标半透明 | 把第 2 个图标拖到第 4 个位置：`dock` 从 `files,textedit,paint,terminal…` 变为 `files,paint,textedit,terminal…`（截图 `phase5-dock-order.png`） |
| 目录包哈希校验 | `build-apps.mjs` 为每个可选应用计算 `main.js` 的 SHA-256 写进 `store/index.json`；应用商店在线安装时在下载后用 WebCrypto 重新计算并比对，不一致就提示「校验失败，已取消安装」且不写入 `/apps`（在权限确认之前拦截） | 正常目录安装成功；篡改 `dist/store/pomodoro/main.js` 后重装：提示「校验失败，已取消安装: pomodoro」，`/apps/pomodoro/main.js` 不存在（截图 `phase5-hash-mismatch.png`） |
| 定时勿扰 | 设置新增「定时勿扰」起止时间（HH:MM，支持跨午夜），Shell 每 30 秒计算是否处于时段内，与手动开关取并集后决定吐司是否抑制；清除按钮恢复全天通知。顺带修了一个真 bug：刷新后持久化通知会被重新当成"新吐司"弹出，改为只对本次会话新增的通知显示吐司 | 设置 22:00–08:00（当前 04:39 处于时段内）：菜单栏 ☾ 高亮，触发通知吐司数 0、角标仍增长；清除并刷新后图标回 ☀，且历史通知不再重弹（截图 `phase5-quiet-hours.png`） |
| 应用商店在线目录 | 应用商店新增目录地址输入 + 「同步目录」：通过 `sys.net.fetch` 拉取 `<url>/index.json`（新增 `net: localhost/127.0.0.1` 权限），把条目列在「在线目录」区；点安装会下载 manifest/main.js/style.css/icon 到 `/system/store/<id>`，经权限确认后 `images.install`；已安装的显示「已安装」 | 填入 `http://localhost:5199/store` 同步：显示 2 个条目（番茄钟、天气，天气标记已安装）；先彻底卸载番茄钟后从在线目录安装 → 弹权限确认 → 允许后 `/apps/pomodoro` 恢复（截图 `phase5-online-catalog.png`） |
| 勿扰模式 | 新增设置 `dnd` 与菜单栏 ☀/☾ 开关（随用户档案保存）：开启时通知仍写入列表与角标，但**不显示吐司**；关闭恢复 | 开启勿扰后触发一条通知：吐司数量 0，铃铛角标仍为 2，通知面板可见该条（截图 `phase5-dnd.png`）；再关闭恢复 | 
| 安装前权限确认 | 应用商店在安装（推荐目录或指定文件夹）前读取待装应用的 manifest，把文件/子进程/网络/设置权限列成对话框，用户点「允许并安装」才真正 `images.install`；取消则提示已取消 | 卸载「天气」后从推荐区重新安装：弹出「“天气”请求以下权限：文件: /home」，按钮 取消 / 允许并安装；点允许后 `/apps/weather` 出现（截图 `phase5-install-permissions.png`） |
| 搜索内容而非只有文件名 | Spotlight 除应用与文件外，再索引：提醒文本、日历日程（`/home/日程.json`）、邮件主题（收/发件箱）、备忘录文件名；结果标记为 ITEM 并显示来源应用，回车启动对应应用 | 写入提醒「周四评审设计稿」、日程、邮件主题「设计稿反馈」后搜索「设计」：结果出现 `ITEM 周四评审设计稿 提醒事项` 与 `ITEM 设计稿反馈 邮件`（截图 `phase5-spotlight-content.png`） |
| 邮件应用 | 新增内置应用「邮件」：收件箱/已发送、阅读邮件（未读加粗并自动标记已读）、写信发送（保存到 `/home/邮件/已发送` 并发通知）；首次运行自动建目录并投递一封欢迎邮件；界面明确标注本地演示不联网 | 打开邮件看到「欢迎使用邮件」；写信（收件人 同事、主题 周会安排）→ 发送后切到已发送，列表出现该邮件，`/home/邮件/已发送` 下生成 json 文件，右上角通知「已发送 / 周会安排」（截图 `phase5-mail.png`） |
| 应用权限面板 | 设置新增「应用权限」区：读取 `/apps/*/manifest.json`，按应用列出文件路径、是否可启动子进程、网络主机白名单、是否可读写设置 | 打开设置 → 应用权限：25 行，如「备份 文件: /home / 启动子进程: — / 网络: 无 / 读写设置: —」；字典/单位换算显示「文件: 无」（截图 `phase5-settings-perms.png`） |
| 启动项 | 设置新增 `startup`（最多 12 个应用 id）与「登录时自动打开」勾选列表；Shell 在启动完成（`phase: ready`）后依次 `kernel.spawn` 这些应用 | 设置 `startup: ['files','calculator']` 后刷新：解锁后进程列表为 `files`、`calculator`，桌面出现 home 与计算器两个窗口（截图 `phase5-startup-apps.png`） |
| 日历显示提醒 | 日历读取 `/home/.reminders.json`：有提醒的日期显示圆点，选中日期的事件列表里以「⏰ 时:分 内容」展示；与日历自身事件并存（提醒只读，编辑仍用提醒应用） | 预置一条今天的提醒「和团队同步进度」：日历 12 日有圆点，下方列出「⏰ 05:00 和团队同步进度」（截图 `phase5-calendar-reminders.png`） |
| 提醒事项应用 | 新增内置应用「提醒事项」：输入事项 + 选择 1/5/15/30/60 分钟后提醒；到时发系统通知并标记完成；数据存 `/home/.reminders.json`，打开应用时对已过期未完成项立即触发 | 预置一条 1 分钟前到期的提醒并打开应用：右上角通知「提醒到时间了 / 测试提醒已到期」，条目变「已完成」；再添加「喝水」得到新的待办（截图 `phase5-reminders.png`） |
| 地图应用 | 新增内置应用「地图」：Canvas 绘制示意世界地图（粗略大陆轮廓 + 经纬网格），12 个城市标记，底部显示选中城市与经纬度；支持拖动平移、缩放（− / + / 复位）、点击城市选中 | 打开地图显示 12 个城市，底部默认「北京 39.9°, 116.4°」；点 + 后缩放 120%，复位回 100%（截图 `phase5-maps.png`） |
| 备份与恢复应用 | 新增内置应用「备份」：递归收集 `/home`（目录 + 文件 base64）生成快照 JSON，写入 `/home/.backup-last.json` 并触发浏览器下载；支持「恢复最近备份」（带确认）与「从文件恢复」（文件选择框）；恢复时自动补建目录、覆盖同名文件 | 先建 `/home/备份测试.txt` → 备份（15 项、14.7 KB）→ 删除该文件 → 恢复最近备份：文件内容 `backup me` 回来了，状态显示「恢复完成 · 9 项」（截图 `phase5-backup.png`） |
| 词典应用 | 新增内置应用「词典」：40 条离线计算机英汉词条（词性 + 例句），输入框同时按英文与中文子串过滤，空输入展示前 12 条 | 打开词典：初始 12 条；输入 `kernel` 得到 `kernel n. 内核`；输入 `目录` 得到 `directory n. 目录`（截图 `phase5-dictionary.png`） |
| 音乐应用 | 新增内置应用「音乐」：三首曲目（欢乐颂片段/小星星/上行音阶）用 WebAudio 振荡器实时合成，支持播放/暂停/停止、进度条、音量；无音频文件依赖 | 打开音乐 → 播放「欢乐颂（片段）」：状态变「播放中」、进度 20%、时间 00:01；点暂停变「已暂停」（截图 `phase5-music.png`） |
| 单位换算应用 | 新增内置应用「单位换算」：长度/重量/温度/数据/时间五类单位互转，支持交换单位；换算逻辑抽到 `logic.ts` 并加 4 条单元测试 | 1 m → 100 cm；2.5 m → 250 cm；212 °F → 100 °C（截图 `phase5-converter.png`） |
| 桌面右键菜单 | 在壁纸上右键弹出菜单：新建文件夹、新建文本.txt、排列图标（清空自定义位置）、打开设置；新建时自动避开重名（`名字 2`），菜单点击外部或 Esc 关闭 | 右键壁纸 → 菜单显示四项；点「新建文本.txt」→ `/home/桌面` 出现空文件并显示图标；点「排列图标」可恢复默认网格（截图 `phase5-desktop-menu.png`、`phase5-desktop-new.png`） |
| 桌面图标拖动 | 桌面图标改为绝对定位，可按住拖动（pointer capture，位移 >3px 才视为拖动，双击仍可打开）；位置写入 `/home/.desktop.json`，启动时轮询读取并恢复（同样遇到"内核未就绪"竞态，用重试解决） | 把「欢迎.txt」图标从左上拖到画面中部：`/home/.desktop.json` 记录坐标；刷新页面后图标仍在拖放位置（`left=452px, top=232px`）（截图 `phase5-desktop-drag.png`） |
| 桌面图标 | Shell 每 4 秒读取 `/home/桌面`（按当前用户映射），在桌面右上角显示图标（📁/📄 + 文件名），双击通过 `kernel.openPathAsShell` 用默认应用打开；启动时为每个用户补建 `桌面` 目录 | 在 `/home/桌面/欢迎.txt` 放一个文件：桌面出现「欢迎.txt」图标，双击后文本编辑器打开该文件、显示内容「你好」、标题与路径为 `/home/桌面/欢迎.txt`（截图 `phase5-desktop-icons.png`、`phase5-desktop-open.png`） |
| 独立 home 目录 | 进程新增 `home` 字段（当前用户的真实主目录）：默认用户「我」仍是 `/home`，其它用户是 `/users/<名字>`；`requirePath` 把虚拟 `/home/...` 映射到进程 home 再访问，权限仍按虚拟路径校验；启动时自动为新用户建目录（文档/图片 + 欢迎.txt）；Spotlight 搜索结果也按虚拟 `/home` 显示并打开 | 切到「测试用户」后 `currentHome()` 为 `/users/测试用户`，文件管理器显示 `图片/文档/私密.txt`（虚拟路径仍是 `/home`）；切回「我」后 `/home` 不含 `私密.txt`，两个家目录互不可见（截图 `phase5-user-home.png`） |
| 锁屏多用户 | 锁屏新增用户列表：启动时 shell 读取每个档案的 PIN（`loadUserProfiles`），显示用户卡片；选择其他用户并输入其 PIN 后调用 `kernel.switchProfile`（保存当前档案 → 载入目标 → 重新加载）；当前用户按原 PIN 解锁 | 设置 PIN 1234 并刷新：锁屏出现「我 / 测试用户」两个卡片；选「测试用户」、输入 1234 → 重新加载后 `settings.user = 测试用户`（仍锁定），再次输入 1234 进入桌面；切回「我」并清除 PIN 后恢复正常（截图 `phase5-lock-users.png`） |
| 多用户配置（第一步） | 设置新增用户档案：`/system/users/<名字>.json` 保存快照；内核 `settings.switchProfile` 负责保存当前、加载目标、刷新设置并发 `system.reload`（整页重新加载）；设置界面可新建/切换/删除用户，显示当前用户；语言/主题/壁纸/Dock/默认应用都随档案切换 | 新建「测试用户」→ 点「切换」：页面重新加载后 `settings.user` 变为 `测试用户`，设置里「当前用户」显示 `测试用户`；再切回「我」恢复（截图 `phase5-settings-users.png`） |
| 单元测试补齐 | 为最近的功能补测试：`WindowManager` 的虚拟桌面（新窗口落在活动桌面、切换清空焦点、循环、`moveToDesktop`）、内核剪贴板的写入/读取/去重事件；测试数 168 → 171 | `npm test`：18 个文件、171 条通过 |
| 终端接入剪贴板 | 终端屏幕允许选中；Ctrl/Cmd+Shift+C 把选中文本写入系统剪贴板，Ctrl/Cmd+Shift+V 把系统剪贴板内容插入命令行。修了一个 React 事件 bug：`event.currentTarget` 在异步回调里已被置空，改为用 `inputRef` 并在 await 前读取选区 | 选中终端首行横幅 → Ctrl+Shift+C：监视面板出现 `clipboard.write(...)`；再按 Ctrl+Shift+V：命令行出现同样文本（`/home $ JS Anything 终端。输入 help 查看命令。`），syscall 里可见 `clipboard.read()`（截图 `phase5-terminal-clipboard.png`） |
| 文本编辑器接入剪贴板 | 文本编辑器在文本域上监听 copy/cut：把选中内容写入系统剪贴板（`sys.clipboard.write`），进入历史面板 | 在文本编辑里输入「系统剪贴板测试 clipboard」，全选后触发复制：监视面板出现 `clipboard.write("系统剪贴…")`，菜单栏「⎘ 1」，面板显示该文本与时间（截图 `phase5-clipboard-textedit.png`） |
| 剪贴板历史 | 新增 `clipboard.write/read` 系统调用（内核保存最近一次文本并发 `clipboard.change`）；Shell 维护最近 10 条历史、写入 `/home/.clipboard.json` 并在启动时恢复；菜单栏 ⎘ 按钮显示条数，面板列出内容/时间，点击条目写入浏览器剪贴板，支持清空；文件管理器复制/剪切时把路径写入系统剪贴板 | 端到端验证：在文件管理器选中 `最近文档.json` → 点「复制」：状态栏「已复制 1」，监视面板出现 `clipboard.write("/home/最…")`，菜单栏「⎘ 1」，剪贴板面板显示 `/home/最近文档.json` 与时间（截图 `phase5-clipboard.png`、`phase5-clipboard-files.png`） |
| 桌面总览 | 菜单栏新增 ▦ 按钮：打开「桌面总览」，三列分别列出每个桌面上的窗口（应用名），当前桌面高亮；点列标题或窗口条目即可切换桌面并聚焦窗口，点遮罩或 Esc 关闭 | 文件管理器在桌面 1、设置在桌面 2 → 打开总览：三列显示「桌面 1 / 文件」「桌面 2 / 设置」「桌面 3 / 没有窗口」；点「文件」后切回桌面 1 并聚焦文件管理器（截图 `phase5-overview.png`、`phase5-overview-jump.png`） |
| 窗口移到其它桌面 | 新增全局快捷键 Alt+Ctrl+Shift+← / →：把当前活动窗口移到上一个/下一个虚拟桌面并切过去（`wm.moveToDesktop`）；没有活动窗口时无操作 | 桌面 1 打开文件管理器 → Alt+Ctrl+Shift+→：菜单栏变「桌面 2」，文件窗口在新桌面可见（可见窗口 1）（截图 `phase5-move-desktop.png`） |
| 虚拟桌面 | 窗口管理器新增 3 个虚拟桌面：每个窗口记录 `desktop`，只显示当前桌面的窗口（其他桌面的 iframe 保持挂载、用 `display:none` 隐藏，切换不丢状态）；菜单栏显示「桌面 N」可点击循环，全局快捷键 Alt+Shift+[ / ] 前后切换（走 GLOBAL_SHORTCUTS，应用聚焦时生效） | 文件管理器在桌面 1，按 Alt+Shift+] → 菜单栏变「桌面 2」、文件窗口隐藏（可见窗口 0）；在桌面 2 打开「设置」，切回桌面 1 后文件窗口恢复、设置窗口隐藏（截图 `phase5-desktop2.png`、`phase5-desktop-shortcut.png`） |
| 窗口键盘平铺 | 新增全局快捷键 Alt+Shift+← / → / ↑：把当前活动窗口吸附到左半屏、右半屏或最大化；走 `GLOBAL_SHORTCUTS` → 内核 `tileActive()` → `wm.snap()`，应用聚焦时同样生效 | 打开文件管理器，按 Alt+Shift+→：窗口变为右半屏（x=624，宽 564）；再按 Alt+Shift+↑：最大化至工作区（1152×620）（截图 `phase5-tile-right.png`） |
| 文件管理器快捷键 | 新增 Alt+T 新建标签、Alt+W 关闭标签、Alt+1…9 切换到第 N 个标签（避免与浏览器 Cmd/Ctrl+T/W 冲突） | 打开文件管理器：Alt+T → 2 个标签；Alt+2 → 第二个标签激活；Alt+W → 回到 1 个标签（截图 `phase5-files-shortcuts.png`） |
| 文件管理器标签页 | 文件应用新增标签栏：每个标签独立记住自己的目录；`+` 以当前目录新建标签、`×` 关闭（至少保留一个）、点击标签切换；切换时清空选中。`cwd`、前进/后退历史都存放在标签里（`history` + `index`），因此每个标签有独立的返回栈；绝大多数原有逻辑无需改动 | 打开文件管理器 → 点 `+` → 在第二个标签进入「文档」→ 切回第一个标签仍在 `/home`；标签显示 `home` / `文档`，关闭后数量正确（截图 `phase5-files-tabs.png`） |
| 回收站 | 文件删除改为移到 `/home/.trash`（`时间戳-序号-名字`），并写 `.index.json` 记录原路径；新增「回收站」应用：列出项目、恢复、永久删除、清空，恢复时若目标已存在自动加 ` 2`；删除/恢复/清空均有中英提示 | 在浏览器里预置一条回收站记录并打开回收站应用：行显示 `/home/restored-test.txt` 与时间，点「恢复」后 `/home/restored-test.txt` 内容读回 `hello trash`（截图 `phase5-trash.png`）。文件管理器工具栏新增「删除」按钮；端到端验证：选中 `del-test.txt` → 点「删除」→ 对话框确认 → 磁盘出现 `1797009083170-0-del-test.txt` 与索引记录，状态栏显示「已移到回收站 (1)」；再从回收站点「恢复」→ `/home/del-test.txt` 读回 `bye`，回收站只剩 `.index.json`。另验证「永久删除」（移除文件并更新索引）与「清空回收站」（确认对话框 → 只剩 `.index.json`、界面显示「回收站是空的」） |
| 文件复制/剪切/粘贴 | 文件应用新增剪贴板：Cmd/Ctrl+C/X/V、右键菜单、**工具栏按钮**（复制/剪切/粘贴）；复制递归实现，剪切用 rename，同名自动 `名字 2.ext` | 在 /home 选中「最近文档.json」→ 点「复制」→「粘贴」，磁盘出现 `最近文档 2.json`（监视面板可见 fs.read/fs.write），截图 `phase5-files-copy.png`；快捷键 Cmd+C 在无头 Chrome 中不可达，因此改用工具栏按钮完成验证 |
| 终端编辑补充 | 输入行新增 Alt+Backspace（删除光标前一个词），与 readline 一致；尝试过的 Ctrl+W/Ctrl+L 因浏览器自身快捷键（关标签、聚焦地址栏）冲突而放弃 | 输入 `cat aaa bbb ccc` 后按 Alt+Backspace，输入行变为 `cat aaa bbb ` |
| 应用商店推荐目录 | 新增 `store-apps/` 构建目标：`build-apps.mjs` 把可选应用编到 `public/store/<id>` 并生成 `index.json`（名称/描述/版本）；内核启动把目录复制到 `/system/store`（含 index.json）；商店顶部显示「推荐」，未安装的目录应用可一键 `images.install('/system/store/<id>')`，安装后自动从推荐区消失。可选应用：番茄钟（25/5 分钟、完成发通知）、天气（按日期确定性生成的城市天气与五天预报，标注演示数据） | 打开应用商店看到推荐「番茄钟」→ 点安装：`/apps/pomodoro` 出现、提示「已安装: 番茄钟」、推荐区消失；启动番茄钟显示 `25:00`、开始/重置、已完成计数（截图 `phase5-appstore-catalog.png`、`phase5-pomodoro.png`） |
| 应用商店卸载 | 卡片新增「卸载」（系统应用受保护）：确认后递归删除 `/apps/<id>`、写 `/system/disabled.json`、从 Dock 移除；内核 `installImages` 读取该文件跳过被卸载的应用并清理 `/system/images.json` 记录；再次从文件夹安装会把它从名单里移除。另修正：镜像记录存在但目录已丢失时会自动重装 | 卸载「控制台演示」→ `/system/disabled.json` 出现 `console-demo`，刷新后 `/apps` 仍无该目录、应用商店列表也没有它（截图 `phase5-appstore-uninstall.png`）；把名单清空并刷新后自动恢复 |
| 应用商店 | 新增 `appstore` 应用：`images.list()` 列出所有应用并统计体积，卡片显示 打开 / 加入 Dock / 从 Dock 移除（写 `settings.dock`），顶部可按路径「从文件夹安装」（`images.install`）；中英双语、明暗主题自适应；加入默认 Dock | 打开应用商店：网格显示 智能体/应用商店/计算器/日历/时钟/控制台演示/文件/Hello/预览/备忘录/画图/相册…，每项含 id、版本、体积；对计算器点「从 Dock 移除」后 `settings.dock` 不再含 calculator，再点「加入 Dock」恢复（截图 `phase5-appstore.png`） |
| 标点本地化 | 错误码括号、应用安装提示等按语言选择标点：英文用 `(ENOENT)` 与 `Installed app: X`，中文仍用全角括号与「」；涉及终端、文件管理器、画图、文本编辑器、智能体的状态提示 | English 下终端 `cd /nope` 显示 `No such file or directory (ENOENT)`（ASCII 括号），中文恢复全角（截图 `phase5-terminal-en-errors.png`） |
| 终端多行 Shell | shell 模式提交含换行的文本时逐行执行（跳过空行），每行都打印提示符并进入历史；控制台程序仍整段送入 TTY | 粘贴 `echo one\necho two\npwd` 回车：依次输出 `/home $ echo one`、`one`、`/home $ echo two`、`two`、`/home $ pwd`、`/home`（截图 `phase5-terminal-multiline-shell.png`） |
| 终端多行输入 | 输入框由 `<input>` 改为自适应高度的 `<textarea>`（最高 84px）：控制台程序里 **Shift+Enter 换行**、Enter 一次提交整段文本（逐行写入 TTY），普通 shell 模式下 Enter 仍只提交单行；多行时隐藏方块光标改用原生光标，提交后恢复高度 | 控制台程序里粘贴/输入 `hello\nworld`：输入框高度由 18px 变 36px，回车后程序分别收到两行并回显 `echo: hello`、`echo: world`；Shift+Enter 实测插入换行（截图 `phase5-terminal-multiline.png`） |
| 终端命令提示双语 | 终端增加 `TERM_EN` 表与 `tf()`：10 条 `用法：…` 提示、`不是目录`/`不能删除根目录`/`没有上一个目录`/`没有可以重复的命令`、`（历史为空）`/`（没有别名）`/`（没有匹配）`/`（空）`/`未找到`、控制台结束与 `^C` 提示全部英文化 | English 下 `mkdir` → `usage: mkdir <dir>`，`rm` → `usage: rm [-r] <path>`，`cd /nope` → `No such file or directory (ENOENT)`（截图 `phase5-terminal-en-errors.png`） |
| 终端双语 | 终端按语言选择欢迎语、`help` 表格（32 条命令说明）与系统调用错误表；`whoami`、`ls` 空目录等少量输出也跟随语言 | English 下打开终端：欢迎语 `JS Anything terminal. Type help for commands.`，`help` 输出全英文表格；切回中文恢复。命令参数错误提示仍为中文（已知缺口） |
| 其余应用双语 | 照片（Refresh/Open/Delete/Reveal/Wallpaper/Previous/Next/Slideshow、排序、尺寸、间隔、空状态、提示）、时钟（Clock/Stopwatch、Start/Pause/Resume/Lap/Reset、日期用 `Intl` full）、预览（Open/Save as/Fit/Actual size/旋转/翻转/缩放/另存为/空状态）、文本编辑器（Open/Save/Save as/Find/Replace/Done/最近/行列/字符数、保存确认与错误） | English 下：照片工具栏 `Refresh…Slideshow`、`By name`、`S/M/L`；时钟 `Clock/Stopwatch` 与 `Saturday, December 12, 2026`；预览与文本编辑器的界面文字同样来自 `tr()`（这一轮只对照片/时钟做了截图验证） |
| 日历与画图双语 | 日历用 `Intl.DateTimeFormat` 生成月份/星期/日期标签（不再硬编码中文数组），按钮 Month/Week/Today/Export、日程占位与提示、导出默认名双语；画图翻译工具名（Brush/Eraser/Line/Rectangle/Ellipse/Fill/Picker/Text）、工具栏（Open/Save/Undo/Redo/Clear/Fill shapes/Size）、保存确认与错误、窗口标题 Untitled | English 下：日历显示 `December 2026`、`Sun…Sat`、`Month / Week / Today / Export`、`No events on this day`；画图工具栏与工具列全英文，未命名窗口标题为 `Untitled` |
| 小应用双语 | 备忘录（新建/重命名/删除/搜索/导出/空状态/错误提示）与计算器（历史、提示、除零/解析/括号错误）接入 `tr()`；`ERROR_TEXT` 与删除确认等复用文件管理器的键 | 切成 English 后：备忘录显示 New / Rename / Delete / `Search notes (Ctrl+F)` / `No notes yet` / `New note.txt`；计算器提示为 `Supports parentheses and precedence, e.g. (1+2)×3` |
| 文件管理器双语 | 文件应用接入 `tr()`：侧栏（Home/Documents/Pictures/Apps/Disk）、工具栏（Back/Forward/Up、Show hidden、Bulk rename、New folder）、列头（Name/Modified/Size/Kind）、种类（Folder/Text/Document）、空目录、状态栏（N items, free X）、右键菜单（Open/Open with…/Rename/Delete/Install as app/New text file）、对话框与错误提示（含 `ERROR_TEXT` 全表） | 切成 English 后打开文件管理器：侧栏与列头英文，状态栏 `4 items, free 58.8 MB`，按钮 `Show hidden / Bulk rename / New folder`，种类显示 `Folder` |
| 设置页双语 | 设置应用接入 `tr()`：10 个板块标题、全部行标签、主题/语言/PIN 按钮与提示、磁盘与本机信息、已安装应用（英文用 `nameEn`）、快捷键表、错误提示 | 切成 English 后打开设置：About / Agent / Security / This machine / Disk / Installed apps / Appearance / Dock / Default apps / Shortcuts，应用列表显示 Notes / Paint / Calculator…，按钮 Save / Test network / Clear / Set，切回中文恢复 |
| 块状光标 | 终端隐藏原生 caret（`caret-color: transparent`），按 `selectionStart` 用 canvas 量出前缀宽度，在输入行上覆盖一个闪烁的绿色方块，并把光标下的字符反色显示；随按键/点击/选区变化实时更新 | 输入 `hello world` 后按 5 次 ←，光标停在 `w` 上（方块内显示反色的 `w`），其余字符正常；暂停动画截图可复核位置 |
| 滚动区域与全屏布局 | Screen 增加 CSI r（滚动区域）、CSI s/u（保存/恢复光标），补 2 条单测；终端按窗口实际像素计算列/行（`measureScreen`）并 `tty.resize`；`pi` 把第 1 行固定为状态栏（`ESC[s … ESC[u` 重绘），第 2 行起为滚动区，输出超出时只在区域内滚动 | 连续执行 7 次“列目录”后：状态栏仍在最上方显示“消息 56”，历史输出在下方滚动；不再出现整屏滚动把状态栏顶出窗口的问题 |
| Ctrl+R 搜索 | 终端支持反向历史搜索：Ctrl+R 进入，输入过滤（实时高亮匹配行），Ctrl+R 继续向前循环匹配，Enter 采纳，Esc 取消 | 依次执行 `ls /home`、`uname`、`df` 后按 Ctrl+R 输入 `un`，搜索行显示 `(reverse-i-search)`un': uname`；Enter 后输入行变为 `uname`，搜索行关闭 |
| 终端行编辑 | 终端输入行支持 readline 快捷键：Ctrl+A 行首、Ctrl+E 行尾、Ctrl+U 删到行首、Ctrl+K 删到行尾、Home/End、←/→；控制台模式下同样生效，Enter 提交整行 | `run console-demo` 后输入 `abcd`，按两次 ←，输入 `X` → 回显 `abXcd`；`hello` + Ctrl+A + `X` → `Xhello`；Ctrl+U 清空后再输入 `Z` → 回显 `Z` |
| 终端 pi 状态栏 | 新增 `tty.size` 系统调用，终端分配 tty 后 `resize(110,30)`；`pi-console` 用 `CSI r;1H` 把第一行做成常驻状态栏（模型、消息数、提示），任务前后用 `CSI K` 擦除重绘，输出按行定位写入 | 终端里 `pi` → 顶部状态栏 `pi · 本地演示模型 · 消息 12 · 输入任务，exit 退出`；跑一次任务后消息数变化；监视面板可见 `tty.resize(1,110,30)` 与 `tty.write(… "[1;1H[K" …)` |
| VT 屏幕模型 | 新增 `src/apps/terminal/ansi.ts`：真实屏幕缓冲（行×列单元格 + 颜色）、`CSI H/f` 定位、`J` 清屏、`K` 行尾擦除、换行滚动；3 条单测（写满换行/颜色与定位/行尾擦除）。终端把控制台输出改走屏幕缓冲并按行渲染分段颜色；`pi` 启动时 `ESC[2J ESC[H` 清屏重绘 | 终端里先 `ls /home`，再 `pi`：屏幕被清空，`pi (console)` 从第一行开始；青色 `● list_dir` 保留；监视面板可见 `tty.write("\u001b[2J\u001b[H")` |
| 终端 pi：历史与中断 | `pi-console` 把最近 40 条消息存到 `/home/.pi-console-history.json`，启动时恢复并提示条数；终端在控制台程序运行时拦截 Ctrl+C，杀掉前景进程、释放 tty、打印 `^C 已中断控制台程序`；缺少配置时不再打印假错误 | 连续两次 `pi`：第二次显示“已恢复 8 条历史消息”；任务进行中按 Ctrl+C：进程列表只剩终端，回到 `/home $` |
| 真实模型进终端 | `pi-console` 启动时读取 `/home/.agent.json`，有 Key 就走 OpenAI 兼容路径（默认 DeepSeek `deepseek-flash`），否则回退 mock；修好工具调用回环：`ChatMessage` 记录 `toolCalls`/`toolCallId`，wire 格式补上 `tool_calls` 与 `tool_call_id`（此前 DeepSeek 返回 422 missing field `tool_call_id`）；终端增加 ANSI SGR 子集（颜色、`ESC[2J` 清屏） | 终端里 `pi` → 横幅 `pi-deepseek · deepseek-flash`；输入“列出 /home 目录，用一句话总结” → 模型先回“我先从查看 /home 目录开始。”，青色 `● list_dir → d 文档`，最后中文总结；监视面板 `net.fetch` 与 `tty.*` 同时可见 |
| `pi` 进终端 | 新增 `pi-console` 控制台应用（复用 `lib/loop.ts`、mock 提供者、`runTool`），通过 tty 读写；终端 `pi` 命令改为申请 tty、spawn `pi-console`、轮询输出、转发输入 | 终端里输入 `pi` → 出现 `pi (console) · 本地演示模型`；输入“列目录” → `● list_dir → d 文档…` 与工具结果；`exit` 后回到 `/home $` |
| TTY 设备（进行中） | 内核新增 `Tty`（输出/输入环形缓冲、尺寸、64 KiB 上限）与 `tty.alloc/write/read/readInput/input/resize/free` 系统调用，单测 3 条；终端应用新增 `ttytest`（申请→写→读→喂输入→释放，实测 `tty=1 out="tty hello" in="ping"`）；清单新增 `console: true`，内核改为给控制台程序挂隐藏容器、Shell 提供 `createConsole`，终端新增 `run <app>` 启动控制台程序并轮询 tty、转发输入 | `ttytest` 在真实终端里通过；`run console-demo` 能创建进程（监视面板出现 `控制台演示 running`）但程序尚未产出输出，隐藏容器里 `main.js` 的执行链路仍在排查 |
| 对话框双语 | 文件对话框（打开/存储）接入语言：标题、存储为、Home/Documents/Pictures/Disk、Name/Modified/Size、Up、New folder、Cancel/Save、空目录提示、重名替换提示、错误提示 | 切成 English 后从画图点“保存”弹出的是 `Save / Save as: / Home … / Cancel / Save`；切回中文恢复 |
| 智能体双语 | 智能体的界面与 TUI 接入 `tr()`：标题、模型设置、来源下拉、按钮、空状态、`/help`、`/sessions`/`/resume` 提示、状态栏；语言从容器 `<html data-lang>` 读取并在 `theme.change` 时刷新 | 切成 English 后打开智能体：标题 Agent、按钮 Chat view / Hide settings / Save / Test network、`/help` 全英文、状态栏 `idle … Ctrl+L clears`；切回中文恢复 |
| 应用名双语 | 清单新增可选 `nameEn`（校验、类型、SDK 同步），内置 13 个应用都补了英文名；Shell 在 Dock 标题/悬停、菜单栏应用名、窗口初始标题上按语言取名（应用自己 setTitle 的内容不覆盖） | 切成 English 后 Dock 悬停显示 Files/TextEdit/…，打开计算器窗口标题是 Calculator，菜单栏显示 Files；切回中文恢复 |
| 语言切换 | 新增 `shared/i18n.ts`（zh/en 字典 + `tr`），设置新增 `language`，随 boot 消息和 `theme.change` 下发；容器 `<html lang/data-lang>` 同步；Shell 菜单栏、Dock 提示、锁屏（含 PIN 提示）、关于框、启动步骤、日期/时钟格式都跟随语言 | 设置里切到 English 后：菜单栏显示 Desktop / Monitor / Full screen、时钟 `Fri, Dec 11, 23:04`、Dock 提示英文、锁屏显示 Unlock / No password；切回中文恢复 |
| 会话持久化 | 新增 `lib/sessions.ts`：每次对话（有用户消息后）自动把会话写到 `/home/.pi-sessions/<时间戳>.json`；TUI 新增 `/new`、`/sessions`、`/resume [id]`，启动时自动恢复最近会话，状态栏显示会话号 | `/new` 后 `/sessions` 只列出有内容的会话并标 `*`，`/resume` 把“列目录”那段对话完整恢复（用户、assistant、工具行都在） |
| 智能体 TUI | 智能体默认改为 TUI：等宽字体、`>` 提示符、`●` 工具行、底部状态栏（空闲/来源/模型），支持 `/help`、`/model`、`/provider`、`/tools`、`/clear`、`/chat`；可一键切回图形界面 | 在 TUI 里 `/help` 列出命令，随后“列出 /home 目录”触发 `list_dir` 并给出总结 |
| 网页配置 Key | 设置应用新增“智能体”一节：模型来源、端点、模型、API Key（密码框）、保存/测试/清除；Key 写入当前浏览器的虚拟磁盘 `/home/.agent.json`，任何人打开这个网页都能填自己的 Key | 在设置里点“清除”后 `/home/.agent.json` 消失，提示“已清除本机保存的 Key” |
| Pi 接入（真实 provider） | 新增 `lib/pi-openai.ts`：`createModels()` + `openaiProvider()` + 内存 `CredentialStore`（密钥来自界面），用 pi-ai 的 `streamSimple` 发请求；请求经 fetch 桥落到内核 `net.fetch` | 选“Pi（pi-ai OpenAI）”并随便填一个 key 发送，pi-ai 确实发出了请求（监视面板 `net.fetch(…)`），30 秒后以 EIO 失败——**浏览器 CORS 挡住了 api.openai.com**，说明真实端点需要一个同源代理；pi-ai 的注册表/鉴权/事件流路径本身已打通 |
| Pi 接入（faux） | 新增 `lib/pi-provider.ts`：直接使用 `@earendil-works/pi-ai@1.9.1` 的 `createFauxCore` / `fauxAssistantMessage` / `fauxToolCall` 与 `stream.result()` 事件流，把 pi-ai 的 `AssistantMessage` 内容块映射回 `ModelReply`；模型来源新增“Pi（pi-ai faux）” | 选 Pi 后输入“写个文件”，pi-ai 产出 write_file 工具调用，`/home/pi-demo.txt` 内容为“pi-ai 写入：写个文件”，应用打包体积 347 KB（含 pi-ai），160 条测试通过 |
| fetch 桥 | 新增 `lib/net-bridge.ts`：把容器里的 `globalThis.fetch` 替换成经 `sys.net.fetch` 的实现（返回标准 `Response`），卸载时恢复；智能体启动时安装，并加“网络桥自检”按钮 | 点击“网络桥自检”后 `fetch('https://httpbin.org/uuid')` 返回 HTTP 200 与 uuid，监视面板出现 `net.fetch(…)`；单测用注入的 transport 验证参数转发与恢复 |
| 智能体适配层 | 把模型来源抽成 `ModelProvider` 接口（`lib/types.ts`），Loop 与工具解耦成 `lib/loop.ts`；新增 `lib/mock.ts`（无需密钥的确定性模型）与 `lib/openai.ts`（OpenAI 兼容 + `net.data` SSE 流式）；界面可切换模型来源、流式气泡 | 用“本地演示模型”说“列目录”，一次 `list_dir` 调用后给出总结，监视面板只有 2 次系统调用；159 条测试包含 loop 的两条单测 |
| 应用安装 | 新增 `permissions.install` 与 `images.install` 系统调用：校验 `manifest.json`、把目录复制到 `/apps/<id>`、发 `images.change`；Shell 收到后刷新应用列表并把新应用加入 Dock（上限 24）；文件管理器右键目录“安装为应用”，智能体也有 `install_app` 工具 | `/home/demo-app` 安装后 Dock 出现橙色图标，点开窗口显示“这个窗口来自 /home/demo-app 安装的应用镜像”，进程表出现“演示应用”，系统调用流出现 `images.install` |
| 网络与智能体 | 新增 `net` 权限（域名白名单，支持 `*.example.com`）与 `net.fetch` 系统调用：内核代发请求、限制 4 MiB、30 秒默认超时、流式响应走 `net.data`/`net.end` 事件；新增 `agent` 应用，工具（读/写/编辑/列目录）全部映射到 `sys.fs`，并支持 OpenAI 兼容端点 | 工具自检写出 `/home/agent-自检.txt` 并读回，磁盘内容为“第一行/第二行（已修改）”，监视面板出现 `fs.*` 调用；网络自检经 `net.fetch` 请求 `https://httpbin.org/uuid` 返回 HTTP 200 与 uuid |
| 画图 | 描边/填充切换、最近使用的 6 种颜色、打开 JPG/WebP 继续编辑 | 填充椭圆/矩形为实心，最近颜色一键切回 |

过程中修复的真实缺陷：深色规则被样式替换误伤（文本编辑、日历）、`settings.change` 漏应用强调色、批量重命名输入框 Cmd+A 被文件列表快捷键抢走、锁屏回车不生效。

## 测试与验收清单

- 单元测试 151 条，`npm test` 全绿。
- [acceptance.md](acceptance.md) 把四个阶段的验收项整理成可勾选清单：已自动验证的打勾，需要真实浏览器/输入法的留空并写明原因。

## 下一阶段

阶段 4 收尾与打磨：在真实 Chrome 里人工确认全屏、Keyboard Lock、中文输入法；补一次画图其余工具（矩形、椭圆、填充、取色、Shift 约束）的界面走查；有时间再做 Edge/Safari/Firefox 的差异记录。

## 200 轮小结

- **应用**：31 个镜像（含 2048、扫雷两个小游戏，以及商店可选的番茄钟、天气）。
- **系统**：多用户与独立 home、3 个虚拟桌面、会话恢复、自动锁屏、通知中心（分组/勿扰/定时）、Spotlight（持久索引、全文、高亮、模糊、算数、单位换算、最近文档）、剪贴板历史、备份恢复、自动化与四类后台调度（倒计时/提醒/闹钟/回收站）、回收站保留策略、密码管理加密保险库、应用商店（权限确认 + SHA-256 + Ed25519 + 公钥固定 + 版本更新）。
- **质量**：215 条单元测试（30 个文件）、`scripts/smoke-apps.mjs` 应用冒烟 33/33、243 张验收截图、`docs/acceptance.md` 逐项勾选。
