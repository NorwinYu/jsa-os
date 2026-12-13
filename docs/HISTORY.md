# 开发历程（逐条）

> 由 git 提交记录生成，一共 438 条；每条对应一次可验证的改动。按提交信息前缀归入阶段，之后是阶段 5 及之后的桌面能力。详细验证证据见 `docs/progress.md`。

## 阶段 0 · 工程搭建（1 条）

| 提交 | 日期 | 内容 |
|---|---|---|
| `f9b7f6a` | 2026-12-11 | P0: project skeleton, shared protocol/bus/path with tests |

## 阶段 1 · 内核、容器与窗口（2 条）

| 提交 | 日期 | 内容 |
|---|---|---|
| `f8d9521` | 2026-12-11 | P1: kernel core - process table, loader, spawn/lifecycle, syscalls, devices, SDK |
| `e23ec78` | 2026-12-11 | P1: desktop shell - window manager, menubar, dock, boot screen, dialogs, inspector, hello app |

## 阶段 2 · 存储与文件管理器（5 条）

| 提交 | 日期 | 内容 |
|---|---|---|
| `509c56f` | 2026-12-11 | P2-1/2: block devices and block cache with tests |
| `3961d17` | 2026-12-11 | P2-3: JSFS with layout, allocation, directories, fsck and tests T1-T19 |
| `0b66edc` | 2026-12-11 | P2-4/5: Vfs, fs syscalls, proc.open, disk boot, image install, settings |
| `160c50c` | 2026-12-11 | P2-8: inspector disk and cache sections, settings wiring, progress notes |
| `43c4d47` | 2026-12-11 | P2-6/7: file dialogs with grants and the file manager app |

## 阶段 3 · 文本编辑与画图（2 条）

| 提交 | 日期 | 内容 |
|---|---|---|
| `28f959a` | 2026-12-11 | P3-1: text editor with open/save/save-as, dirty tracking and close prompt |
| `770a257` | 2026-12-11 | P3-2/3: paint app with tools, undo, PNG save/open; dock shows pinned apps only |

## 阶段 4 · 外观、全屏与监视面板（1 条）

| 提交 | 日期 | 内容 |
|---|---|---|
| `845ae93` | 2026-12-11 | P4: inspector window/control sections, slow mode UI, fullscreen overlay behaviour, README |

## 阶段 5 及之后 · 桌面能力、日常应用与开源发布（427 条）

| 提交 | 日期 | 内容 |
|---|---|---|
| `d2356e0` | 2026-12-11 | Docs: record phase 0/1 progress and browser acceptance results |
| `cf729ba` | 2026-12-11 | Docs: record paint tool walk-through and settings persistence checks |
| `eeaa075` | 2026-12-11 | Docs: record Dock menu checks |
| `7e40568` | 2026-12-11 | Fix desktop layout: reserve chin and stand so the computer always fits |
| `2ef1e0a` | 2026-12-11 | Fix file manager context menu layout; record acceptance checks |
| `8d1728e` | 2026-12-11 | Docs: record IME composition and crash prompt checks |
| `b7da0e4` | 2026-12-11 | Inspector: disk block tooltip; file manager: keep context menu inside the window |
| `b598607` | 2026-12-11 | Add settings/permissions/image-install tests; cache the disk map base layer |
| `b59590b` | 2026-12-11 | Add fs/dialog syscall edge tests and a manual acceptance checklist |
| `4ef3436` | 2026-12-11 | Add terminal, calculator, clock and settings apps; focus the container when a window opens |
| `a928915` | 2026-12-11 | Docs: record the new apps in the acceptance checklist |
| `85e3b4d` | 2026-12-11 | Add image viewer and calendar apps |
| `51b4d5a` | 2026-12-11 | Add notes app and terminal tab completion |
| `37462d0` | 2026-12-11 | Terminal: support pipelines and text filters |
| `15909e2` | 2026-12-11 | Add photo gallery app |
| `75c6b1a` | 2026-12-11 | Calculator: expression parser and history; terminal: tree, du and find |
| `41d8417` | 2026-12-11 | Settings become writable: dock visibility and default apps via sys.settings |
| `4140bf3` | 2026-12-11 | Add light/dark themes with a settings toggle and menu entries |
| `52a2a74` | 2026-12-11 | Apply the dark theme to app content and broadcast theme changes |
| `f80c28c` | 2026-12-11 | Paint: add a text tool |
| `799d540` | 2026-12-11 | Calculator: persist history to /home |
| `41df441` | 2026-12-11 | Text editor: remember recently opened files |
| `328f6e3` | 2026-12-11 | Photos: add prev/next navigation and a slideshow |
| `f1cec16` | 2026-12-11 | Terminal: environment variables and aliases |
| `cb1654e` | 2026-12-11 | Terminal: persist environment and aliases in /home/.shellrc |
| `fc3449b` | 2026-12-11 | Files: add an open-with picker to the context menu |
| `3da4ba5` | 2026-12-11 | Files: multi-select and batch delete |
| `d13227f` | 2026-12-11 | Image viewer: prev/next within the folder |
| `178c106` | 2026-12-11 | Text editor: find and replace |
| `3b84b5a` | 2026-12-11 | Theme: follow the OS preference |
| `06a07f1` | 2026-12-11 | Files: drag and drop to move files |
| `5e0bf2a` | 2026-12-11 | Files: set or reset the default app from the open-with picker |
| `52bc303` | 2026-12-11 | Paint: optional filled shapes |
| `be40589` | 2026-12-11 | Files: new-folder and rename shortcuts; viewer: file metadata |
| `23d9a43` | 2026-12-11 | Terminal: command options for grep, find, ls and wc |
| `67b3745` | 2026-12-11 | Terminal: expand tilde and support cd - |
| `f55cf8d` | 2026-12-11 | Notes: search by name and content |
| `78a5b1a` | 2026-12-11 | Calendar: per-day events with persistence |
| `f81f74b` | 2026-12-11 | Photos: sorting and thumbnail sizes |
| `7050362` | 2026-12-11 | Paint: show recently used colors |
| `e2c3295` | 2026-12-11 | Photos: group by folder with a filter |
| `2bff251` | 2026-12-11 | Notes: export as Markdown |
| `8dd4b67` | 2026-12-11 | Settings: about this machine |
| `dabd99f` | 2026-12-11 | Files: toggle hidden files |
| `66debcc` | 2026-12-11 | Terminal: complete command names and aliases |
| `8a5de96` | 2026-12-11 | Notes: rename in place |
| `e442eba` | 2026-12-11 | Photos: reveal in file manager; files: open at a file path |
| `b17bc3a` | 2026-12-11 | Terminal: history command and !! |
| `b7d013b` | 2026-12-11 | Images: support JPEG, WebP, GIF, BMP and AVIF |
| `3f17b89` | 2026-12-11 | Paint: open JPEG/WebP and other image formats |
| `f5a4a1f` | 2026-12-11 | Files: image thumbnails in the list |
| `e362a58` | 2026-12-11 | Calendar: export events as iCalendar |
| `eed0e2a` | 2026-12-11 | Preview: rotate and flip |
| `40f56d5` | 2026-12-11 | Desktop wallpaper from settings and photos |
| `6af7fb9` | 2026-12-11 | Preview: save the rotated view as PNG |
| `289c9ab` | 2026-12-11 | Files: batch rename with a numeric pattern |
| `076b248` | 2026-12-11 | Settings: accent colour across shell and apps |
| `b62cf0d` | 2026-12-11 | Test: theme.change now carries the accent too |
| `7846787` | 2026-12-11 | Photos: configurable slideshow interval and arrow keys |
| `69a3bf7` | 2026-12-11 | Shell: lock screen on boot and from the system menu |
| `8b8c75b` | 2026-12-11 | Windows: snap to halves and maximize by dragging to edges |
| `6c6f152` | 2026-12-11 | Lock screen: follow the wallpaper and fade out on unlock |
| `46e24f1` | 2026-12-11 | Lock screen: optional 4-digit PIN |
| `8528cd1` | 2026-12-11 | Calendar: week view |
| `2de230f` | 2026-12-11 | Agent: net syscall with host allowlist and an agent app with fs tools |
| `d0cfa8b` | 2026-12-11 | Apps: install images from a directory and refresh the Dock |
| `2a10e97` | 2026-12-11 | Agent: provider adapter, mock model and streaming loop |
| `9aa8c0a` | 2026-12-11 | Agent: bridge fetch to the net syscall for third-party libraries |
| `92a675a` | 2026-12-11 | Agent: run pi-ai's faux provider inside the app image |
| `2fd2fc3` | 2026-12-11 | Agent: wire pi-ai's real OpenAI provider (blocked by browser CORS) |
| `1abb87c` | 2026-12-11 | Agent: DeepSeek via pi-ai, TUI mode and a web key settings section |
| `ebf3016` | 2026-12-11 | Agent: persist and resume TUI sessions |
| `fe97634` | 2026-12-11 | i18n: zh/en shell language with a settings switch |
| `d0614a1` | 2026-12-11 | i18n: bilingual app names in the dock and window titles |
| `f6f2463` | 2026-12-11 | i18n: bilingual agent UI and TUI |
| `8452bd5` | 2026-12-11 | i18n: bilingual file dialogs |
| `d819d88` | 2026-12-11 | TTY device, tty syscalls and console app scaffolding (WIP) |
| `c7fd3e1` | 2026-12-11 | Terminal: run console programs over a TTY and pi inside the terminal |
| `21309a7` | 2026-12-11 | Terminal pi: real model, ANSI colours and tool-call round-trip |
| `e5181e8` | 2026-12-12 | Terminal pi: history restore and Ctrl+C interrupt |
| `3d789e1` | 2026-12-12 | Terminal: VT screen model with colours, cursor and clear |
| `1e8d7ac` | 2026-12-12 | Terminal pi: status header drawn with cursor addressing |
| `bf34a96` | 2026-12-12 | Terminal: readline-style line editing |
| `b984dd2` | 2026-12-12 | Terminal: Ctrl+R reverse history search |
| `5917867` | 2026-12-12 | Terminal: scroll regions make pi full-screen |
| `f56de38` | 2026-12-12 | Terminal: blinking block cursor |
| `28865f9` | 2026-12-12 | i18n: bilingual settings app |
| `29a5b0b` | 2026-12-12 | i18n: bilingual files app |
| `424cb08` | 2026-12-12 | i18n: bilingual notes and calculator |
| `8f459c8` | 2026-12-12 | i18n: bilingual calendar and paint |
| `faf068e` | 2026-12-12 | i18n: bilingual photos, clock, preview and text editor |
| `5b6eed4` | 2026-12-12 | i18n: bilingual terminal help, errors and welcome |
| `fe6b813` | 2026-12-12 | Pi console: slash commands and bilingual header |
| `6fa61a1` | 2026-12-12 | Pi console: stream model deltas to the terminal |
| `cfa93d3` | 2026-12-12 | Terminal: Alt+Backspace deletes a word |
| `123a172` | 2026-12-12 | Files: copy, cut and paste (verification pending) |
| `2a0096e` | 2026-12-12 | Files: copy/paste toolbar buttons and end-to-end verification |
| `54ec19e` | 2026-12-12 | Trash: recycle bin app and delete-to-trash in Files |
| `78f9d01` | 2026-12-12 | Trash: verify delete-to-trash and restore end to end |
| `eb4429b` | 2026-12-12 | Trash: verify permanent delete and empty trash |
| `f908935` | 2026-12-12 | Notifications: toast, bell badge and notification centre |
| `61c47a6` | 2026-12-12 | Spotlight: global app and file search |
| `9d05bce` | 2026-12-12 | Notifications: app install and pi task completion |
| `d090080` | 2026-12-12 | Notifications: persist across reloads |
| `0b94e6a` | 2026-12-12 | Notifications: crash events with localised titles |
| `d941e8a` | 2026-12-12 | Notifications: click an entry to open its app |
| `cf9d0ad` | 2026-12-12 | Terminal: bilingual command usage and error messages |
| `47ec44c` | 2026-12-12 | i18n: localise punctuation in English messages |
| `12ee9f3` | 2026-12-12 | App Store: list apps, dock toggle and install from folder |
| `3c393bc` | 2026-12-12 | App Store: uninstall apps persistently |
| `8747ec2` | 2026-12-12 | Images: keep hash fast path after uninstall work |
| `3124b10` | 2026-12-12 | Terminal: multi-line input with Shift+Enter |
| `6a4cf8f` | 2026-12-12 | Terminal: run each line of a multi-line shell submission |
| `c459fa3` | 2026-12-12 | App Store: recommended catalog with installable pomodoro app |
| `e709c85` | 2026-12-12 | Weather: optional store app with generated forecast |
| `84ce60e` | 2026-12-12 | Files: tabbed browsing |
| `36bf6d9` | 2026-12-12 | Files: per-tab navigation history |
| `708779b` | 2026-12-12 | Files: tab shortcuts Alt+T, Alt+W, Alt+1-9 |
| `2af2e4f` | 2026-12-12 | Window manager: Alt+Shift+arrow tiling |
| `f3402d8` | 2026-12-12 | Window manager: virtual desktops |
| `f437c0c` | 2026-12-12 | Window manager: move the active window to another desktop |
| `2050254` | 2026-12-12 | Window manager: spaces overview |
| `d590e76` | 2026-12-12 | Clipboard: system clipboard history |
| `09da64b` | 2026-12-12 | Clipboard: verify Files copy end to end |
| `3f981e2` | 2026-12-12 | Text editor: copy and cut write to the system clipboard |
| `bb3e63a` | 2026-12-12 | Terminal: Ctrl+Shift+C/V with the system clipboard |
| `21dedab` | 2026-12-12 | Tests: cover virtual desktops and the system clipboard |
| `49d9668` | 2026-12-12 | Settings: user profiles with switching |
| `12b837b` | 2026-12-12 | Lock screen: per-user PIN and user switching |
| `5130906` | 2026-12-12 | Users: per-user home directories |
| `d35081d` | 2026-12-12 | Desktop: file icons on the wallpaper |
| `43ee5ca` | 2026-12-12 | Desktop: draggable icons with saved positions |
| `1a62d0d` | 2026-12-12 | Desktop: right-click menu for new files and arrangement |
| `05dbd3b` | 2026-12-12 | Desktop: drop files from the file manager |
| `09a2aeb` | 2026-12-12 | Converter: unit conversion app with tests |
| `89f36a2` | 2026-12-12 | Music: synthesised player app |
| `cec307e` | 2026-12-12 | Dictionary: offline English-Chinese lookup app |
| `8194cf2` | 2026-12-12 | Backup: snapshot and restore the home folder |
| `087a271` | 2026-12-12 | Maps: canvas world map with zoom |
| `23aaa8c` | 2026-12-12 | Reminders: scheduled notifications |
| `a5c30c1` | 2026-12-12 | Calendar: show reminders alongside events |
| `b2c9396` | 2026-12-12 | Settings: launch selected apps at login |
| `7fd1aa9` | 2026-12-12 | Settings: app permission overview |
| `6f855dc` | 2026-12-12 | Mail: local inbox, sent box and compose |
| `22a9b2f` | 2026-12-12 | Spotlight: search reminders, events, mail and notes |
| `588ee78` | 2026-12-12 | App Store: confirm permissions before installing |
| `a8d6035` | 2026-12-12 | Notifications: do not disturb mode |
| `500cabf` | 2026-12-12 | App Store: online catalog with remote install |
| `398a25d` | 2026-12-12 | Notifications: scheduled quiet hours and no toast replay |
| `b93f9c3` | 2026-12-12 | App Store: verify SHA-256 of downloaded packages |
| `7dd1ea4` | 2026-12-12 | Dock: drag to reorder icons |
| `0a1b966` | 2026-12-12 | Dock: localised context menu with remove action |
| `f6900a6` | 2026-12-12 | Activity Monitor: process list app |
| `8edc8e2` | 2026-12-12 | Activity Monitor: end processes with a system permission |
| `83865b2` | 2026-12-12 | Tests: include the system permission in manifest expectations |
| `aa39209` | 2026-12-12 | Activity Monitor: syscall rate column |
| `af41711` | 2026-12-12 | Disk Utility: filesystem and cache stats |
| `0ef88a3` | 2026-12-12 | Spotlight: persist the search index |
| `46926fb` | 2026-12-12 | Spotlight: invalidate the index when the filesystem changes |
| `afbf3cf` | 2026-12-12 | Spotlight: match text file contents |
| `71f792c` | 2026-12-12 | Spotlight: show matching snippets |
| `8766bdb` | 2026-12-12 | Spotlight: highlight matched terms |
| `9c2da03` | 2026-12-12 | Spotlight: fuzzy matching for typos |
| `0ec545c` | 2026-12-12 | Automations: scheduled notify/open at intervals or daily |
| `42690b9` | 2026-12-12 | Automations: backup, empty trash and lock actions |
| `042f312` | 2026-12-12 | Docs: refresh README with the full app and feature inventory |
| `fcb2de7` | 2026-12-12 | Passwords: encrypted vault with PBKDF2 and AES-GCM |
| `6d32d54` | 2026-12-12 | Passwords: generation and idle auto-lock |
| `1301735` | 2026-12-12 | Passwords: search, encrypted export and import |
| `c9aa364` | 2026-12-12 | Passwords: strength meter |
| `90c3166` | 2026-12-12 | Desktop: Alt+Tab window switcher |
| `f16c2fe` | 2026-12-12 | Switcher: hover and click to pick a window |
| `0de800f` | 2026-12-12 | App Store: Ed25519 signature verification for the catalog |
| `897d20c` | 2026-12-12 | App Store: pin the catalog public key |
| `4803877` | 2026-12-12 | Windows: snap to screen corners as quarters |
| `13525cc` | 2026-12-12 | Windows: preview the snap target while dragging |
| `3ba537d` | 2026-12-12 | Notifications: group by app with collapsible groups |
| `9d5a7f2` | 2026-12-12 | Notifications: dismiss a single entry |
| `77ba36f` | 2026-12-12 | Clock: countdown timer and world clocks |
| `6672590` | 2026-12-12 | Clock: system-level countdown that survives window close |
| `4db8894` | 2026-12-12 | Reminders: fire from the shell with the app closed |
| `0fc0520` | 2026-12-12 | Files: Quick Look preview on space |
| `f587ab1` | 2026-12-12 | Files: render Markdown in Quick Look |
| `0636ef8` | 2026-12-12 | Spotlight: show recent documents for empty queries |
| `256179d` | 2026-12-12 | Terminal: ps and kill commands |
| `3dc1e6b` | 2026-12-12 | Tests: cover automation scheduling and due timers |
| `aa0a491` | 2026-12-12 | Tests: cover reminders and the search index |
| `f945f47` | 2026-12-12 | Settings: idle auto-lock |
| `a5d0ea8` | 2026-12-12 | Calculator: scientific mode |
| `f134cb0` | 2026-12-12 | Clock: daily alarms scheduled by the shell |
| `ac5792a` | 2026-12-12 | App Store: show and apply catalog updates |
| `a8d4839` | 2026-12-12 | i18n: translate remaining settings, photos and calculator strings |
| `dea1169` | 2026-12-12 | i18n: translate the agent app |
| `dad4dec` | 2026-12-12 | Trash: retention setting and scheduled cleanup |
| `4dd3330` | 2026-12-12 | Console app: kernel event log viewer |
| `f9e5be4` | 2026-12-12 | Spotlight: evaluate arithmetic and copy the result |
| `d9c6c89` | 2026-12-12 | Spotlight: convert units inline |
| `dbe6e84` | 2026-12-12 | Add an app smoke test script and run it |
| `e4500c5` | 2026-12-12 | Files: open a directory in the terminal |
| `76c45e6` | 2026-12-12 | 2048: a small game app |
| `96d6b07` | 2026-12-12 | Minesweeper: a classic game app |
| `21617c1` | 2026-12-12 | Session restore: reopen apps after reload |
| `6739cfc` | 2026-12-12 | Docs: 200-round milestone summary and screenshot index |
| `be7a5fc` | 2026-12-12 | Disk Utility: space used per area |
| `9eaabdb` | 2026-12-12 | Activity Monitor: sortable columns and app filter |
| `05b9dd2` | 2026-12-12 | i18n: translate the Hello demo app |
| `fc45c71` | 2026-12-12 | Tests: guard i18n key coverage |
| `d2835d6` | 2026-12-12 | Files: filter the current folder |
| `caf1ec9` | 2026-12-12 | Notifications: mute toasts per app |
| `6bd0a68` | 2026-12-12 | Notifications: snooze for five minutes |
| `cace0d4` | 2026-12-12 | Lock screen: cool down after repeated wrong PINs |
| `5c83739` | 2026-12-12 | Music: previous/next track and auto-advance |
| `8beb6e1` | 2026-12-12 | Docs: app integration audit; dedupe dock and store lists |
| `6415154` | 2026-12-12 | App Store: no duplicated rows between catalog and installed grid |
| `f1333a3` | 2026-12-12 | App Store: group installed apps by category |
| `aedd9fb` | 2026-12-12 | App Store: search installed apps |
| `43efc92` | 2026-12-12 | App Store: reject catalog/package version mismatches |
| `a6a1869` | 2026-12-12 | Files: show file properties |
| `efe06c7` | 2026-12-12 | App Store: restore uninstalled built-in apps |
| `6cb02dc` | 2026-12-12 | Shell: launchpad; drop the agent app; self-heal broken installs |
| `bf9e49c` | 2026-12-12 | Dock: enforce unique apps at every layer |
| `8407a66` | 2026-12-12 | UI: design tokens, window chrome, dock and files polish |
| `cc67742` | 2026-12-12 | UI: settings/store/terminal polish; fix inverted form colors |
| `ab19af9` | 2026-12-12 | Settings: grouped sidebar navigation |
| `191e598` | 2026-12-12 | Photos: toolbar, grid and theme fixes |
| `4512d66` | 2026-12-12 | Theme: audit script and fix leaked dark styles |
| `c96f23f` | 2026-12-12 | Paint: compact single-row toolbar |
| `892f5d7` | 2026-12-12 | Music and Paint: now-playing card, track rows, tool icons |
| `d82dcc7` | 2026-12-12 | Calendar: compact month grid |
| `594e253` | 2026-12-12 | Dictionary: card list and layout fix |
| `b8dfacd` | 2026-12-12 | Converter: segmented categories, result styling, formula |
| `92d3e89` | 2026-12-12 | Docs: audit simulation coverage and terminal pi parity |
| `7c37258` | 2026-12-12 | pi terminal: fix duplicated streamed answer; document audit |
| `9b55ebe` | 2026-12-12 | pi terminal: tools/new/sessions/resume commands |
| `0710e4c` | 2026-12-12 | pi terminal: provider switching with pi-ai vendors |
| `3054b5c` | 2026-12-12 | pi: deepseek/mock providers, web_search and more tools |
| `9c17cb0` | 2026-12-12 | pi: self-test command |
| `2ba53cc` | 2026-12-12 | Reminders and Automations: card layout polish |
| `bfcd765` | 2026-12-12 | Weather and Pomodoro: visual polish |
| `f3a145d` | 2026-12-12 | Vault and Trash: visual polish |
| `9332bbd` | 2026-12-12 | Maps: chrome and label layout |
| `5187e74` | 2026-12-12 | Docs: verify trash rows and unlocked vault |
| `d5635c3` | 2026-12-12 | Docs: 236-round milestone summary |
| `d219ab7` | 2026-12-12 | Terminal: top command |
| `ca7f861` | 2026-12-12 | Terminal: list top and run in help |
| `993d870` | 2026-12-12 | Docs: refresh test coverage summary; record full verification |
| `9677f1c` | 2026-12-12 | Docs: wrap-up notes |
| `8da5011` | 2026-12-12 | Dock: prune retired apps and stale pins on boot |
| `2a85b7b` | 2026-12-12 | Icons: unique per app; dock hint removed; settings narrow layout |
| `b72e45e` | 2026-12-12 | Shell: full-bleed desktop, menubar menus, inspector hidden by default |
| `ff58a7b` | 2026-12-12 | Notifications: dedupe repeats, cap noisy apps, quiet short pi tasks |
| `e5f9505` | 2026-12-12 | Docs: desktop realism and quieter notifications |
| `132b3de` | 2026-12-12 | Settings: virtual disk usage; menu popup styling |
| `b463f5c` | 2026-12-12 | Audio: kernel device with sys.audio; music uses it |
| `7f4fe37` | 2026-12-12 | Remove demo weather/maps; add lightweight browser |
| `f0291b4` | 2026-12-12 | Inspector: live network, audio and cache counters |
| `54451d4` | 2026-12-12 | Inspector: net request log and audio waveform |
| `481d878` | 2026-12-12 | Terminal: curl, stat and browser commands |
| `10607ed` | 2026-12-12 | Docs: terminal tool list and test count |
| `b3e066e` | 2026-12-12 | Docs: refresh acceptance footer |
| `67f57e0` | 2026-12-12 | Docs: fix acceptance footer and stray items |
| `9d0f208` | 2026-12-12 | Docs: acceptance trailing character |
| `6641c1a` | 2026-12-12 | Audio: live master gain; music volume slider uses it |
| `0b9be85` | 2026-12-12 | Dock: macOS-style magnification |
| `a58480a` | 2026-12-12 | Music: pause, resume and seek |
| `a7d969f` | 2026-12-12 | Kernel: round-robin scheduler and per-process memory quota |
| `08e721c` | 2026-12-12 | Kernel: character framebuffer for console ttys |
| `a9232f6` | 2026-12-12 | Kernel: window compositor display list |
| `3b827b5` | 2026-12-12 | Inspector: permissions matrix, denials and open files |
| `b765a9e` | 2026-12-12 | Disk map: per-block access heat |
| `204ec66` | 2026-12-12 | Inspector: scheduler timeline and ready queue |
| `45dbbf3` | 2026-12-12 | TextEdit: hold a real fd; fix open routing for .txt |
| `72c7a56` | 2026-12-12 | Inspector: scheduled jobs timeline |
| `ed1a4bc` | 2026-12-12 | Shell: report ENOMEM when an app cannot start |
| `c9f5762` | 2026-12-12 | Settings: adjustable per-process memory limit |
| `5957e37` | 2026-12-13 | Lock screen: blurred desktop, large clock, glass unlock |
| `0343efe` | 2026-12-13 | Inspector: syscall histogram with p95 and errors |
| `20c43fe` | 2026-12-13 | Menubar: crisp SVG status icons |
| `b6b9a89` | 2026-12-13 | Reminders: custom time, completion and overdue states |
| `fb43546` | 2026-12-13 | Tests: give the 5 MiB JSFS case more time |
| `c099a69` | 2026-12-13 | Mail: search, reply and delete |
| `b33faf1` | 2026-12-13 | Desktop: SVG file icons instead of emoji |
| `ed2fe25` | 2026-12-13 | Files: semantic SVG kind icons |
| `317b7ed` | 2026-12-13 | Calendar: event time and reminder integration |
| `3465a69` | 2026-12-13 | Spotlight: grouped results and keyboard hints |
| `8069df5` | 2026-12-13 | Wallpaper polish; ignore corrupt directory entries |
| `bec82ea` | 2026-12-13 | Notifications: light frosted panel, relative times |
| `c14fb63` | 2026-12-13 | Settings: developer section and system info rows |
| `ea72ffc` | 2026-12-13 | Desktop: icon context menu with trash |
| `86876f2` | 2026-12-13 | Icons: gradient bowls and glossy highlights |
| `68a8932` | 2026-12-13 | Paint: SVG tool icons |
| `941fbbf` | 2026-12-13 | Remove demo hello app; generic retired-image cleanup; automation icon |
| `2988e9f` | 2026-12-13 | Lock screen: switch user entry and profile isolation |
| `c047916` | 2026-12-13 | Dictionary: copy definitions and recent queries |
| `8bf7918` | 2026-12-13 | Converter: copy result and recent conversions |
| `159367e` | 2026-12-13 | Store: update detection, batch update; keep store apps from prune |
| `a158955` | 2026-12-13 | Menubar: virtual desktop indicator and direct switch |
| `69ed802` | 2026-12-13 | Notifications: SVG mute toggle with clear states |
| `1bca7b2` | 2026-12-13 | Automations: edit mode and next run time |
| `f06d760` | 2026-12-13 | Settings: compact permissions overview with search |
| `be954a9` | 2026-12-13 | Logs: search, pause and click-to-copy |
| `d38701e` | 2026-12-13 | Logs: theme-aware console styling |
| `551f1c7` | 2026-12-13 | Activity monitor: CPU and memory columns from kernel |
| `6e3e07e` | 2026-12-13 | Launchpad: categories and clean backdrop |
| `4b26a21` | 2026-12-13 | Window snap preview: zone labels |
| `3881267` | 2026-12-13 | Terminal: memory, uname, pgrep, killall, sha256, base64 |
| `f1886d4` | 2026-12-13 | Notifications: group by today/yesterday/earlier |
| `f77f6c6` | 2026-12-13 | Files: recent documents popover |
| `96102a6` | 2026-12-13 | Quick Look: metadata, JSON pretty print, sibling navigation |
| `9291fb9` | 2026-12-13 | Mail: attachments and autosaved drafts |
| `3ec7ead` | 2026-12-13 | Dialogs: file picker honours the calling user home |
| `09c2c57` | 2026-12-13 | Paint: export dialog and canvas resize controls |
| `d4f5c4a` | 2026-12-13 | Calendar: live reminder list with removal |
| `20770f0` | 2026-12-13 | Terminal: ; && \|\| command chaining |
| `2ec9ea7` | 2026-12-13 | Kernel: persist event log across reloads |
| `0c5e048` | 2026-12-13 | Image viewer: drag to pan, wheel zoom, double-click fit |
| `40eef9c` | 2026-12-13 | Text editor: case-sensitive and whole-word find |
| `3432ae1` | 2026-12-13 | Music: shuffle and repeat modes |
| `a2568d6` | 2026-12-13 | Backup: incremental snapshot chain, history, schedule |
| `c9602d4` | 2026-12-13 | Notifications: undoable clear all |
| `f2be7c7` | 2026-12-13 | Files: bulk rename preview with conflict detection |
| `d111841` | 2026-12-13 | Mail: unread filter and mark-all-read |
| `67536d9` | 2026-12-13 | Reminders: search and sort by time or name |
| `7eaea70` | 2026-12-13 | Photos: album sections grouped by folder |
| `073b589` | 2026-12-13 | Dock: hover preview card with window info |
| `869ceb1` | 2026-12-13 | Reminders: daily and weekly repeats |
| `1db3d80` | 2026-12-13 | Shortcuts: grouped reference; Cmd+W and Cmd+M |
| `640e19c` | 2026-12-13 | Settings nav dedupe; terminal help/man lookup |
| `59b0917` | 2026-12-13 | Mail: drafts mailbox with continue and discard |
| `508d86f` | 2026-12-13 | Files: drag to reorder tabs |
| `1bf3f66` | 2026-12-13 | Settings: notification mute management |
| `573dc67` | 2026-12-13 | Calculator: programmer base readout |
| `03c1d9e` | 2026-12-13 | Calculator: programmer bases; theme-aware colours |
| `f4b5a44` | 2026-12-13 | Settings: about page machine summary |
| `369d5e8` | 2026-12-13 | Browser: bookmarks and recent pages on start screen |
| `6746c7b` | 2026-12-13 | Disk utility: filesystem check |
| `6c5f2f5` | 2026-12-13 | Lock screen: PIN dots, shake, auto submit |
| `e634e12` | 2026-12-13 | Photos: slideshow progress, interval, keyboard |
| `26c200a` | 2026-12-13 | Paint: marquee selection and crop |
| `befd652` | 2026-12-13 | Text editor: encoding and line-ending indicator |
| `6f072d1` | 2026-12-13 | Reminders: inline editing |
| `ac6754a` | 2026-12-13 | Mail: field search syntax |
| `dde27bd` | 2026-12-13 | Browser: in-page find with highlights |
| `1b82a0a` | 2026-12-13 | Notifications: merge repeated toast banners |
| `74d94a9` | 2026-12-13 | Settings: reduce motion and high contrast |
| `e066c95` | 2026-12-13 | Terminal: environment variable panel |
| `cb28eba` | 2026-12-13 | Calendar: drag events between days in week view |
| `0c3e01e` | 2026-12-13 | Notes: pin to top |
| `a79555e` | 2026-12-13 | Settings: fix duplicated dead code in default apps; reset all |
| `0834f47` | 2026-12-13 | Notifications: persist group collapse state |
| `9a968b0` | 2026-12-13 | Wallpaper: resolve virtual paths through the current user home |
| `8449614` | 2026-12-13 | System info: display size and window counts in About |
| `1d24cc6` | 2026-12-13 | Files: richer Get Info with copy path |
| `0aeada3` | 2026-12-13 | Mail: live draft saving status |
| `e3e6fb3` | 2026-12-13 | Appearance: wallpaper preview thumbnail |
| `6f16fe5` | 2026-12-13 | Appearance: keep wallpaper thumbnail light-first for theme audit |
| `29dedd9` | 2026-12-13 | Pomodoro: daily stats; store: update installed apps |
| `720d782` | 2026-12-13 | Terminal: live process view for top |
| `ecf0741` | 2026-12-13 | Calendar: month grid event density |
| `bc079d7` | 2026-12-13 | Files: resizable columns remembered across reloads |
| `04f573c` | 2026-12-13 | Mail: richer draft card with relative save time |
| `51a17ac` | 2026-12-13 | Terminal: colored ls and ANSI rendering |
| `c239490` | 2026-12-13 | Settings: permission filters and per-app details |
| `726eae4` | 2026-12-13 | Mail: sort inbox by time or sender |
| `f564e61` | 2026-12-13 | Music: remember volume, shuffle and track |
| `ae8797b` | 2026-12-13 | Photos: remember sort, thumbnail size and album |
| `5108282` | 2026-12-13 | Notes: adjustable font size |
| `93eaa14` | 2026-12-13 | Calculator: insert and copy history results |
| `1ce29db` | 2026-12-13 | Terminal: clear keeps output restorable |
| `2557bb4` | 2026-12-13 | Pomodoro: custom focus and break lengths |
| `463af3c` | 2026-12-13 | Text editor: manage recent documents |
| `8ff4a7f` | 2026-12-13 | Calendar: export schedule as CSV |
| `a2951fe` | 2026-12-13 | Mail: preview attachments in-app |
| `de39200` | 2026-12-13 | Browser: rename and pin bookmarks |
| `8247294` | 2026-12-13 | Pomodoro: completion chime with mute and preview |
| `e6f2e8a` | 2026-12-13 | Text editor: line number gutter |
| `724ddfa` | 2026-12-13 | Calendar: edit events inline |
| `45da438` | 2026-12-13 | Files: manage recent documents |
| `03eeb15` | 2026-12-13 | Photos: undo delete; keep status bar visible |
| `19bde5b` | 2026-12-13 | Terminal: alias management panel |
| `cf5bac9` | 2026-12-13 | Files: remember sort order and hidden files |
| `6da0758` | 2026-12-13 | Music: remember playback position |
| `d2b6d6f` | 2026-12-13 | Terminal: history panel with persistence |
| `6f21534` | 2026-12-13 | Browser: manage recent history |
| `9b03d0c` | 2026-12-13 | Text editor: undo and redo |
| `3962bba` | 2026-12-13 | Photos: shuffle slideshow order |
| `e052a56` | 2026-12-13 | Calculator: copy result with shortcut |
| `4ae91cd` | 2026-12-13 | Notes: preview first line in list |
| `40ebf38` | 2026-12-13 | Files: new text file from toolbar |
| `db3021a` | 2026-12-13 | Terminal: tee command |
| `8bc196d` | 2026-12-13 | Calendar: stronger today marker in week view |
| `ea38adc` | 2026-12-13 | Terminal: less pager |
| `b28d454` | 2026-12-13 | Music: equalizer animation while playing |
| `46301a7` | 2026-12-13 | Reminders: colour tags |
| `e092f06` | 2026-12-13 | Calendar: search events and reminders |
| `ac50a74` | 2026-12-13 | Settings: searchable navigation |
| `6d41115` | 2026-12-13 | Desktop: toggle hidden icons from View menu |
| `c0f08ce` | 2026-12-13 | Windows: tile and cascade from menu |
| `88c789f` | 2026-12-13 | Files: zip compress and extract |
| `599d6a2` | 2026-12-13 | Mail: confirm before removing an attachment |
| `1f2a0b0` | 2026-12-13 | Terminal: curl reads jsa:// paths |
| `6ebc1f1` | 2026-12-13 | Terminal: prompt follows output in a scrolling stream |
| `33f9792` | 2026-12-13 | Notifications: read state and mark all |
| `3938587` | 2026-12-13 | Text editor: remember last directory |
| `ffa00e7` | 2026-12-13 | Browser: clickable local directory listings |
| `86165ba` | 2026-12-13 | Reminders: chime on due; map scheduler files to user home |
| `ebb8c01` | 2026-12-13 | Terminal: which and type |
| `69c479f` | 2026-12-13 | Browser: bookmarks bar; normalize jsa:// paths |
| `e543999` | 2026-12-13 | Text editor: show UTF-8 byte size |
| `24d167d` | 2026-12-13 | Music: search tracks |
| `203c958` | 2026-12-13 | Text editor: word wrap toggle |
| `ec88875` | 2026-12-13 | Settings: simulated machine info; help parity |
| `0e240d3` | 2026-12-13 | Browser: render sanitized HTML pages |
| `e5bbc3a` | 2026-12-13 | Browser: render local images in pages |
| `f24bfd4` | 2026-12-13 | Open source: license, CI, contributing docs; shrink screenshots |
| `8f2d1af` | 2026-12-13 | Rename display name to JSA OS |
| `b2cc7c5` | 2026-12-13 | Docs: English README focused on architecture and learning |
| `13d9b48` | 2026-12-13 | Docs: record English README round |
| `8f89559` | 2026-12-13 | Open source: community files, CI hardening, release process |
| `1cde415` | 2026-12-13 | Tooling: sync lockfile name; simplify contributor checks |
| `eda81ae` | 2026-12-13 | Deploy: GitHub Pages subpath support, favicon, live demo link |
| `482946f` | 2026-12-13 | Docs: keep representative screenshots; ignore the rest |
| `4a7d044` | 2026-12-13 | Docs: add CI, Pages and license badges |
| `27a400b` | 2026-12-13 | Docs: document the built-in Pi agent console |
| `0f68b7c` | 2026-12-13 | CI: sign store catalog with an ephemeral key on fresh checkouts |
| `a032a42` | 2026-12-13 | Shell: show the inspector by default for new users |
| `637b23d` | 2026-12-13 | Docs: inspector-on-first-boot screenshot |

