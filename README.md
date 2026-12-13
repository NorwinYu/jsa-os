# JS Anything

**A simulated desktop operating system that runs in the browser.**

Windows, a Dock, a menu bar, a virtual disk, a file system, processes and system calls are all real software running on the page — next to an inspector that shows what the kernel is doing. Apps run in sandboxed iframes and can only reach the system through syscalls; the disk is a 64 MiB block device with JSFS stored in IndexedDB.

```sh
npm install
npm run dev
```

Requires Node.js 22+. Type-check, tests and production build: `npm run typecheck && npm test && npm run build`. A Chinese quick start follows below.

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
| `node scripts/smoke-apps.mjs` | 应用冒烟测试：需要先启动 `vite preview` 和带 CDP 的 Chrome（见脚本注释） |

修改 `src/apps` 里的应用后需要重新运行 `npm run build:apps` 并刷新页面，系统发现镜像哈希变化后会重新安装。

## 现在能做什么

### 应用（30 个镜像：28 个窗口应用 + 2 个控制台程序；另有 1 个可选应用源）

| 应用 | 说明 |
|---|---|
| 文件 | 标签页（独立目录与前进/后退、Alt+T/W/1-9）、多选、批量重命名、缩略图、拖拽移动、打开方式、安装应用、复制/剪切/粘贴、删除进回收站 |
| 智能体 | 编程智能体：工具循环（读写文件/列目录/安装应用）、Pi 与 OpenAI 兼容端点、会话保存与恢复、真正的 pi-ai 驱动 |
| 终端 | VT 屏幕、40+ 命令（含 `curl` 走内核网络、`browser` 调起浏览器、`stat`、`top`）、管道、Tab 补全、历史、`Ctrl+R` 反向搜索、多行输入（Shift+Enter）、`pi` 控制台程序、`Ctrl+Shift+C/V` 接系统剪贴板 |
| 文本编辑 | 打开/保存/另存为、未保存提示、2 MiB 上限、复制/剪切写入系统剪贴板 |
| 画图 | 画笔/橡皮/直线/矩形/椭圆/填充/取色、撤销重做、PNG 保存与打开 |
| 相册 | 递归扫描 `/home/图片`、文件夹筛选、排序、缩略图尺寸、幻灯片、设为壁纸 |
| 预览 | 缩放/适应窗口、同目录上一张下一张、文件信息 |
| 备忘录 | 列表 + 编辑、搜索、自动保存、导出 Markdown |
| 计算器 | 表达式求值、历史、键盘输入，**科学模式**（sin/cos/tan/log/ln/√/x^y/π/e） |
| 日历 | 月/周视图、日程增删、导出 `.ics`、显示提醒事项 |
| 时钟 | 时钟 + 秒表 + **倒计时** + **闹钟**（每日一次，Shell 调度，关窗后仍触发）+ **世界时钟**（6 个时区、跨日偏移） |
| 单位换算 | 长度/重量/温度/数据/时间互转 |
| 音乐 | 三首 WebAudio 合成曲目、播放/暂停/停止、上一首/下一首（循环）、播放完自动切下一首、音量 |
| 词典 | 40 条离线英汉词条，中英双向搜索 |
| ~~地图~~ | Canvas 示意世界地图、12 个城市、拖动/缩放 |
| 提醒事项 | 1/5/15/30/60 分钟后提醒；到期由 Shell 触发通知，关窗也生效 |
| 邮件 | 本地收件箱/已发送、写信发送（不联网） |
| 备份 | `/home` 快照（保存并下载）、恢复最近备份 / 从文件恢复 |
| 活动监视器 | 进程列表、调用数/速率、任意列排序、按应用筛选、结束进程（系统权限） |
| 系统日志 | 内核事件流（进程/窗口/磁盘/中断），可按类型筛选，每 2 秒刷新 |
| 2048 | 4×4 合并游戏，方向键/WASD，得分与最高分持久化 |
| 扫雷 | 10×10 / 12 雷，左键翻开、右键插旗，计时与剩余雷数 |
| 磁盘工具 | 容量/块/索引节点、**分区占用**（/home、/apps、/system）、写缓存命中率、立即落盘 |
| 密码管理 | 主密码解锁，条目用 PBKDF2(20 万轮) + AES-GCM 加密存 `/home/.vault.json`，支持随机生成、复制、条目搜索、密码强度提示、加密 JSON 导出/导入、1/5/15 分钟自动锁定 |
| 自动化 | 每 N 分钟 / 每天 HH:MM 触发：通知、打开应用、备份、清空回收站、锁屏 |
| 设置 | 外观/壁纸/强调色、语言、Dock、默认应用、权限面板、用户、定时勿扰、启动项、API Key |
| 应用商店 | 已安装应用按「工具/效率/媒体/游戏/系统」分组、可搜索、Dock 增删、卸载与**恢复**、推荐与**在线目录**（Ed25519 签名 + 公钥固定 + SHA-256 + 权限确认 + **版本更新提示**） |
| 回收站 | 恢复 / 永久删除 / 清空（索引记录原路径） |
| Hello / 控制台演示 / Pi 控制台 | 镜像、TTY 与调试示例 |

可选应用（应用商店推荐）：番茄钟、天气。

### 桌面与窗口

- 多窗口：拖动、八向缩放、最小化/最大化/还原、层级；拖到左右边缘半屏、顶部最大化、**四角四分之一屏**，拖动时就地显示吸附预览；
- `Alt+Tab` 窗口切换器（Shift+Tab 反向、松开 Alt 或回车切换、也可鼠标悬停/点击）；
- `Alt+Shift+←/→/↑` 键盘平铺；
- **3 个虚拟桌面**：菜单栏切换、`Alt+Shift+[ / ]`、`Alt+Ctrl+Shift+←/→` 移窗、`▦` 桌面总览；
- 桌面图标：`/home/桌面` 文件显示图标、拖动并记住位置、右键新建/排列/打开设置、接收拖放复制；
- Dock：启动/聚焦、运行指示点、拖动排序、右键菜单（新建窗口/显示全部/从 Dock 移除/退出）。

### 系统能力

- **通知中心**：`sys.notify`、吐司、铃铛角标、**按应用分组折叠**、**按应用静音**、单条删除、**5 分钟后提醒**、历史持久化、点击打开来源应用、崩溃通知、勿扰（手动 + 定时时段）；
- **全局搜索（Spotlight）**：`Ctrl+Shift+Space` 或菜单栏，搜索应用/文件/提醒/日程/邮件/备忘录、小文本正文、片段高亮、拼写容错、**直接算数**（`12*3+4`）与**单位换算**（`10 km in mi`、`100 f to c`），回车/点击复制结果；空查询时优先列出**最近文档**；索引持久化并随文件变更失效；
- **剪贴板历史**：`⎘` 面板（10 条、持久化），文件管理器/文本编辑/终端均接入；
- **自动锁屏**：空闲 1/5/15/30 分钟（或从不）自动进入锁屏；
- **回收站保留时间**：7/30/90 天或永久，Shell 启动与每 6 小时清理过期条目；
- **多用户**：独立设置与 PIN（连续 5 次输错暂停 30 秒）、锁屏切换用户、独立 home（`/users/<名字>`，虚拟路径仍是 `/home`）；
- **启动项**：登录时自动打开指定应用；
- **会话恢复**：刷新/重开页面后自动恢复上次打开的应用窗口（最多 8 个）；
- **应用权限**：权限面板 + 安装前确认 + `permissions.system`；
- **备份与恢复**：整目录快照、下载、恢复；
- **自动化**：间隔/每日任务（通知/开应用/备份/清空回收站/锁屏）；
- 锁屏、全屏（Keyboard Lock 尝试）、崩溃对话框、监视面板（块图/中断/进程/系统调用/缓存）。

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
- 截图工具：浏览器不允许页面截取自身画面，暂无"截图"应用（可用系统级截图）。
- 活动监视器没有 CPU/内存指标，用系统调用数与速率近似。
- 勿扰、自动化、提醒的计时都在页面运行期间生效（刷新后重新计时，过期的提醒/任务会补发）；时钟的倒计时由 Shell 每秒检查，关闭窗口也会触发。
- 搜索索引对大于 32 KB 的文件不建全文。
- 应用商店的签名密钥是**开发用**的本地 Ed25519 密钥（`scripts/.store-key.json`，已 gitignore），公钥固定在内置的 `src/shared/store-public-key.json`；这不是可信发布流程。

## 目录

```
src/shared     协议类型、事件总线、错误码、路径工具
src/devices    块设备、时钟、输入
src/fs         JSFS、块缓存、fsck
src/kernel     进程表、系统调用、权限、Vfs、镜像、启动流程
src/shell      桌面、窗口管理器、菜单栏、Dock、对话框、监视面板
src/sdk        应用使用的 SDK
src/apps       内置应用与调试示例（30 个镜像）
store-apps     应用商店的可选应用镜像源（番茄钟、天气）
docs           设计总览、规格、实施计划、进度
```

## 测试

```sh
npm test
```

当前 **242 条测试（37 个文件）**，覆盖路径规则、事件总线、内核生命周期、系统调用分发、镜像校验/安装/损坏自愈、设置的读写与去重降级、权限与授权（含按用户 home 映射）、块设备、块缓存、JSFS（含 2000 步随机模型对照和 `fsck`）、Vfs、窗口管理器（含虚拟桌面）、剪贴板、模糊匹配、单位换算、Markdown 渲染与调度器（自动化 / 倒计时 / 提醒 / 闹钟 / 通知稍后提醒）、搜索索引、计算器求值、2048 与扫雷逻辑、i18n 键覆盖、net 通配权限，以及终端 pi 的 `web_search` 解析。

另有 `npm run audit:theme` 检查浅色应用里是否残留未作用域的深色样式。

## 截图

`docs/screenshots/` 下有各阶段验收截图，例如：

| 主题 | 文件 |
|---|---|
| 文件管理器标签页 / 复制 / 回收站 | `phase5-files-tabs.png`、`phase5-files-copy.png`、`phase5-trash.png` |
| 通知中心 / 勿扰 / 定时勿扰 | `phase5-notify-toast.png`、`phase5-dnd.png`、`phase5-quiet-hours.png` |
| 全局搜索（内容 / 片段 / 高亮 / 模糊） | `phase5-spotlight.png`、`phase5-spotlight-content.png`、`phase5-highlight.png`、`phase5-fuzzy.png` |
| 虚拟桌面 / 总览 / 平铺 | `phase5-desktop2.png`、`phase5-overview.png`、`phase5-tile-right.png` |
| 多用户 / 锁屏 / 独立 home | `phase5-settings-users.png`、`phase5-lock-users.png`、`phase5-user-home.png` |
| 应用商店（推荐 / 在线目录 / 校验） | `phase5-appstore-catalog.png`、`phase5-online-catalog.png`、`phase5-hash-mismatch.png` |
| 系统工具 | `phase5-activity.png`、`phase5-disk.png`、`phase5-disk-usage.png`、`phase5-activity-sort.png`、`phase5-automation.png`、`phase5-logs.png`、`phase5-quick-look.png`、`phase5-open-terminal.png` |
| 视觉打磨 | `phase5-polish.png`、`phase5-polish2.png`、`phase5-settings-nav.png`、`phase5-store-groups.png`、`phase5-store-search.png`、`phase5-photos.png`、`phase5-music.png`、`phase5-calendar.png`、`phase5-dictionary.png`、`phase5-converter.png`、`phase5-paint.png`、`phase5-reminders.png`、`phase5-weather.png`、`phase5-pomodoro.png`、`phase5-vault.png`、`phase5-vault-unlocked.png`、`phase5-maps.png`、`phase5-file-properties.png`、`phase5-files-filter.png`、`phase5-theme-audit.png`、`phase5-trash-rows.png`、`phase5-launchpad.png` |
| pi 终端 | `phase5-pi-terminal.png`、`phase5-pi-commands.png`、`phase5-pi-provider.png`、`phase5-pi-websearch.png`、`phase5-pi-selftest.png` |
| 时间与游戏 | `phase5-clock-alarm.png`、`phase5-clock-system-timer.png`、`phase5-2048.png`、`phase5-minesweeper.png` |
| 界面细节 | `phase5-snap-preview.png`、`phase5-quarter-snap.png`、`phase5-switcher.png`、`phase5-notify-groups.png`、`phase5-session-restore.png`、`phase5-auto-lock.png` |

## 文档

- [docs/design.md](docs/design.md)：设计总览、关键决定、已验证与未验证的假设。
- [docs/spec-kernel.md](docs/spec-kernel.md)：事件总线、进程与容器、消息协议、系统调用、SDK。
- [docs/spec-storage.md](docs/spec-storage.md)：块设备、块缓存、磁盘格式、文件系统算法、镜像安装。
- [docs/spec-ui.md](docs/spec-ui.md)：外观、外壳、窗口管理器、对话框、三个应用、监视面板。
- [docs/plan.md](docs/plan.md)：工程搭建、目录结构、任务拆分、验收标准。
- [docs/progress.md](docs/progress.md)：每个阶段的实现状态和验收记录。
- [docs/apps.md](docs/apps.md)：每个应用的系统集成度（哪些真用内核、哪些是纯本地 UI）与 pi 的真实接入情况。
- [docs/acceptance.md](docs/acceptance.md)：逐阶段验收记录与 200 轮小结。

## 开源与许可

- 许可证：[MIT](LICENSE)。
- 第三方依赖与字体/图标声明：[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- 参与开发：[CONTRIBUTING.md](CONTRIBUTING.md)（应用必须走 SDK、必须双语、不要提交密钥）。
- 安全模型与漏洞报告：[SECURITY.md](SECURITY.md)。沙箱用于**模拟隔离**，不是浏览器安全边界。

## License

MIT. See [LICENSE](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The sandbox isolates simulated apps, not the host machine: see [SECURITY.md](SECURITY.md).
