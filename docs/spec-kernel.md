# 内核规格

状态：规格已定稿，等待实现。标注“已验证”的部分见 [design.md](design.md) 的“已经验证的事实”一节。

本文档定义主页面里的内核和容器里的 SDK。读完后应该能实现 `src/shared`、`src/kernel`、`src/devices`（磁盘除外）和 `src/sdk`。磁盘和文件系统见 [spec-storage.md](spec-storage.md)。

## 1. 模块和依赖方向

| 目录 | 内容 | 可以引用 |
|---|---|---|
| `src/shared` | 消息协议的类型、错误码、路径工具、事件总线 | 无 |
| `src/devices` | 磁盘、键盘、指针、时钟 | `shared` |
| `src/fs` | 块缓存、文件系统 | `shared`、`devices` |
| `src/kernel` | 进程表、系统调用、权限、镜像来源 | `shared`、`devices`、`fs` |
| `src/shell`、`src/inspector` | 外壳和监视面板 | 以上全部 |
| `src/sdk` | 应用使用的库 | 只能引用 `shared` |
| `src/apps/*` | 应用 | 只能引用 `sdk` |

`src/kernel`、`src/fs`、`src/devices` 不能引用 React，也不能引用 `src/shell`。内核需要外壳做的事情通过第 4.2 节的 `WindowHost` 接口完成。

## 2. 事件总线

事件总线是可视化的基础。内核和设备的每个动作都必须发一条事件。新增功能时先定义事件，再写实现。

### 2.1 接口

```ts
// src/shared/bus.ts
export type BusEvent = {
  seq: number;      // 从 1 开始递增
  t: number;        // performance.now()
  type: BusEventType;
  pid: number;      // 相关进程。内核和外壳用 0
  data: unknown;    // 见 2.2 节。只放摘要，不放文件内容
};

export interface Bus {
  emit(type: BusEventType, pid?: number, data?: unknown): void;
  subscribe(listener: (event: BusEvent) => void): () => void;
  history(): readonly BusEvent[];
  counts(): Readonly<Record<string, number>>;
}
```

- `emit` 同步调用所有监听函数。监听函数必须很快返回，不能抛出异常。总线要捕获监听函数的异常并用 `console.error` 输出，不能影响发事件的代码。
- `history` 返回最近 5000 条事件，用环形缓冲区实现。
- `counts` 返回每种事件类型从启动以来的总次数。

### 2.2 事件类型

| 类型 | 触发时机 | `data` |
|---|---|---|
| `boot.step` | 启动流程进入一个步骤 | `{ step: string }` |
| `irq.key` | 键盘按下或松开 | `{ code: string, down: boolean, source: 'shell' \| 'container' }` |
| `irq.pointer` | 指针按下、松开或移动 | `{ phase: 'down' \| 'up' \| 'move', x: number, y: number, source: 'shell' \| 'container' }` |
| `irq.clock` | 时钟节拍，每 1000 毫秒一次 | `{ tick: number }` |
| `sys.enter` | 内核收到系统调用 | `{ id: number, call: string, args: string }` |
| `sys.exit` | 系统调用返回 | `{ id: number, call: string, ok: boolean, code?: ErrorCode, ms: number }` |
| `disk.read` | 从 IndexedDB 读一个块 | `{ block: number }` |
| `disk.write` | 向 IndexedDB 写一个块 | `{ block: number }` |
| `disk.flush` | 一批脏块落盘完成 | `{ count: number }` |
| `cache.hit` | 块缓存命中 | `{ block: number }` |
| `cache.miss` | 块缓存未命中 | `{ block: number }` |
| `cache.dirty` | 一个块在缓存里被修改 | `{ block: number }` |
| `proc.spawn` | 进程创建 | `{ appId: string, args: string[] }` |
| `proc.ready` | 应用代码载入完成 | `{}` |
| `proc.exit` | 进程结束 | `{ code: number, reason: 'exit' \| 'killed' \| 'crashed' }` |
| `win.create` | 窗口创建 | `{ rect: Rect }` |
| `win.move` | 窗口移动或缩放结束 | `{ rect: Rect }` |
| `win.state` | 窗口最小化、最大化或还原 | `{ state: 'normal' \| 'minimized' \| 'maximized' }` |
| `win.focus` | 窗口获得焦点 | `{}` |
| `win.close` | 窗口销毁 | `{}` |

`Rect` 是 `{ x: number, y: number, width: number, height: number }`，单位是屏幕区域内的 CSS 像素。

指针移动事件每个动画帧最多发一条。`irq.pointer` 的坐标是屏幕区域内的坐标。

### 2.3 参数摘要

`sys.enter` 的 `args` 是一个字符串，由各个参数的摘要用逗号和空格连接而成，总长度超过 120 个字符时截断：

| 参数类型 | 摘要 |
|---|---|
| 字符串 | 加双引号，超过 40 个字符时截断并加省略号 |
| 数字、布尔值、`null`、`undefined` | 原样 |
| `Uint8Array` | `<N bytes>` |
| 数组 | `[N items]` |
| 其他对象 | `{…}` |

### 2.4 慢速模式

慢速模式用来看清一次操作的每一步。

```ts
kernel.slow = { enabled: false, delayMs: 300 };
```

开启后，下面四个位置在发出事件之后等待 `delayMs` 毫秒再继续：

1. 发出 `sys.enter` 之后。
2. 发出 `disk.read` 之后。
3. 发出 `cache.dirty` 之后。
4. 落盘时每发出一条 `disk.write` 之后。

落盘时的等待发生在 IndexedDB 事务开始之前，因为事务里不能等待定时器。具体顺序见 [spec-storage.md](spec-storage.md) 的块缓存一节。

## 3. 设备

磁盘设备见 [spec-storage.md](spec-storage.md)。

### 3.1 时钟

- 每 1000 毫秒发一次 `irq.clock`，`tick` 从 1 开始递增。
- 每个节拍触发一次落盘（没有脏块时什么都不做）。
- 用 `setInterval` 实现。页面在后台时浏览器会降低定时器频率，这是可以接受的。

### 3.2 键盘和指针

输入有两条路径，因为焦点在容器里时主页面收不到事件（已验证，V8）：

| 焦点位置 | 事件来源 | `source` |
|---|---|---|
| 外壳 | 主页面的 `window` 上用捕获方式监听 `keydown`、`keyup`、`pointerdown`、`pointerup`、`pointermove` | `shell` |
| 容器 | 加载器在容器里监听同样的事件，通过端口上报，见 4.4 节 | `container` |

两条路径最后都调用同一个函数：

```ts
// src/devices/input.ts
export interface InputDevice {
  key(report: KeyReport, source: 'shell' | 'container', pid: number): void;
  pointer(report: PointerReport, source: 'shell' | 'container', pid: number): void;
}
```

`key` 的处理：

1. 发 `irq.key`。
2. 如果是按下，并且匹配全局快捷键表，执行对应的动作。

`pointer` 的处理：

1. 把坐标换算成屏幕区域内的坐标。来自容器的坐标要加上该进程窗口内容区的左上角。
2. 发 `irq.pointer`。
3. 如果来自容器并且是按下，请求让该进程的窗口获得焦点。

输入设备位于 `src/devices`，不能引用内核。它需要的三个能力由内核在创建它时作为回调传入：查询窗口内容区的左上角（`WindowHost.contentOrigin`）、请求焦点（`WindowHost.focusWindow`）、执行全局快捷键的动作（`WindowHost.toggleInspector` 和 `WindowHost.toggleFullscreen`）。

### 3.3 全局快捷键

| 快捷键 | 动作 |
|---|---|
| `Ctrl+Alt+M` | 显示或隐藏监视面板 |
| `Ctrl+Alt+F` | 进入或退出全屏 |

快捷键用 `code` 匹配（`KeyM`、`KeyF`），不受键盘布局影响。快捷键表通过启动消息传给加载器，加载器会阻止这些按键到达应用。

## 4. 进程和容器

一个进程就是一个沙箱 iframe，一个进程对应一个窗口。

### 4.1 进程表

```ts
// src/kernel/process.ts
export type ProcState = 'starting' | 'running' | 'exited';

export interface Process {
  pid: number;               // 从 1 开始递增，同一次启动内不重复使用
  appId: string;
  manifest: Manifest;
  args: string[];
  state: ProcState;
  port: MessagePort | null;  // 容器载入后才有
  fds: Map<number, OpenFile>;   // 文件描述符从 3 开始，每个进程最多 64 个
  grants: Set<string>;       // 额外授权的路径，见第 6 节
  watches: Set<string>;      // 订阅了变化通知的目录
  dialogOpen: boolean;
  syscallCount: number;
  startedAt: number;         // Date.now()
}

export interface ProcessTable {
  get(pid: number): Process | undefined;
  list(): readonly Process[];          // 不包含已结束的进程
  subscribe(listener: () => void): () => void;
}
```

进程号 0 保留给内核和外壳。外壳不是进程。

### 4.2 内核和外壳之间的接口

内核不直接操作 DOM。它通过下面的接口让外壳创建和销毁窗口，外壳在启动时把实现注册给内核。

```ts
// src/kernel/window-host.ts
export interface WindowHost {
  createWindow(pid: number, manifest: Manifest): void;
  destroyWindow(pid: number): void;
  setTitle(pid: number, title: string): void;
  focusWindow(pid: number): void;
  contentOrigin(pid: number): { x: number; y: number };
  showDialog(pid: number, request: DialogRequest): Promise<DialogResult>;
  showCrash(appName: string, message: string): void;
  toggleInspector(): void;
  toggleFullscreen(): void;
}
```

外壳需要调用的内核方法：

```ts
// src/kernel/kernel.ts
export interface Kernel {
  readonly bus: Bus;
  readonly procs: ProcessTable;
  readonly vfs: Vfs;                       // 见 spec-storage.md
  readonly fs: JsFs;                       // 监视面板读取磁盘布局和位图
  readonly cache: BlockCache;              // 监视面板读取缓存统计
  readonly images: ImageSource;            // 见第 8 节
  slow: { enabled: boolean; delayMs: number };

  boot(host: WindowHost): Promise<void>;   // 见第 9 节
  spawn(appId: string, args: string[], parentPid: number): Promise<number>;
  open(path: string, parentPid: number): Promise<number>;
  containerLoaded(pid: number, target: Window): void;
  requestClose(pid: number): void;
  kill(pid: number, reason: 'killed' | 'crashed', message?: string): void;
  notifyFocus(pid: number | null, previous: number | null): void;
}
```

### 4.3 启动一个进程

`kernel.spawn(appId, args, parentPid)` 的步骤：

1. 通过镜像来源读取镜像：`manifest.json`、`main.js`、`style.css`（见第 8 节）。镜像不存在时抛出 `ENOENT`。清单不符合 4.6 节的格式时抛出 `EINVAL`。
2. 分配进程号，创建状态为 `starting` 的进程记录。计算授权路径（见第 6 节）。发 `proc.spawn`。
3. 调用 `host.createWindow(pid, manifest)`。外壳创建窗口，里面是一个 iframe：

   ```html
   <iframe sandbox="allow-scripts" srcdoc="（加载器的 HTML）"></iframe>
   ```

4. 返回进程号。后面的步骤异步进行。
5. iframe 的 `load` 事件触发时，外壳调用 `kernel.containerLoaded(pid, iframe.contentWindow)`。
6. 内核创建一个 `MessageChannel`，把 `port1` 存进进程记录并设置消息处理函数，然后发送启动消息：

   ```ts
   target.postMessage(
     { type: 'boot', pid, appId, args, js, css, shortcuts },
     '*',            // 容器的源是 null，只能用 '*'
     [channel.port2],
   );
   ```

7. 加载器载入应用代码，成功后通过端口发 `{ type: 'ready' }`。内核把状态改为 `running`，发 `proc.ready`。
8. 加载器发来 `{ type: 'loadError', message }` 时，内核调用 `kill(pid, 'crashed', message)`。
9. 发出启动消息后 10 秒内没有收到 `ready`，内核调用 `kill(pid, 'crashed', '应用启动超时')`。
10. 同一个进程第二次触发 `containerLoaded`，说明容器自己跳转了页面，内核调用 `kill(pid, 'crashed', '应用离开了容器')`。

步骤 3 到 7 的机制已验证（V1、V10）。

**实现时必须遵守**：iframe 元素在 DOM 里的位置不能改变。浏览器在 iframe 被移动到 DOM 的其他位置时会重新载入它，进程就丢了。窗口的前后顺序只能用 `z-index` 表达，不能通过调整元素顺序实现。用 React 渲染窗口列表时，列表要按进程号排序，保证顺序稳定。

### 4.4 加载器

加载器是内核放进每个容器的固定 HTML，作为常量字符串放在 `src/kernel/loader.ts` 里。它做三件事：接收启动消息、上报输入、载入应用。

```html
<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:">
<style>html, body { margin: 0; height: 100%; } #root { height: 100%; }</style>
</head>
<body>
<div id="root"></div>
<script>
addEventListener('message', async function onBoot(e) {
  if (e.source !== parent || !e.data || e.data.type !== 'boot') return;
  removeEventListener('message', onBoot);
  const boot = e.data;
  const port = e.ports[0];
  globalThis.__jsa = { pid: boot.pid, appId: boot.appId, args: boot.args, port: port };
  installInputReporter(port, boot.shortcuts);
  if (boot.css) {
    const style = document.createElement('style');
    style.textContent = boot.css;
    document.head.appendChild(style);
  }
  try {
    const url = URL.createObjectURL(new Blob([boot.js], { type: 'text/javascript' }));
    await import(url);
    URL.revokeObjectURL(url);
    port.postMessage({ type: 'ready' });
  } catch (err) {
    port.postMessage({ type: 'loadError', message: String(err) });
  }
});

function installInputReporter(port, shortcuts) {
  const isGlobal = (e) => shortcuts.some((s) =>
    s.code === e.code && s.ctrl === e.ctrlKey && s.alt === e.altKey &&
    s.shift === e.shiftKey && s.meta === e.metaKey);

  const onKey = (down) => (e) => {
    if (e.isComposing || e.keyCode === 229) return;   // 输入法组字期间不上报
    const global = isGlobal(e);
    if (global) { e.preventDefault(); e.stopImmediatePropagation(); }
    port.postMessage({ type: 'input', input: {
      kind: 'key', down: down, code: e.code, ctrl: e.ctrlKey, alt: e.altKey,
      shift: e.shiftKey, meta: e.metaKey, repeat: e.repeat, global: global,
    } });
  };
  addEventListener('keydown', onKey(true), true);
  addEventListener('keyup', onKey(false), true);

  let pendingMove = null;
  const onPointer = (phase) => (e) => {
    const input = { kind: 'pointer', phase: phase, x: e.clientX, y: e.clientY };
    if (phase !== 'move') { port.postMessage({ type: 'input', input: input }); return; }
    if (!pendingMove) requestAnimationFrame(() => {
      port.postMessage({ type: 'input', input: pendingMove });
      pendingMove = null;
    });
    pendingMove = input;
  };
  addEventListener('pointerdown', onPointer('down'), true);
  addEventListener('pointerup', onPointer('up'), true);
  addEventListener('pointermove', onPointer('move'), true);
}
</script>
</body>
</html>
```

说明：

- 应用把界面渲染到 `#root` 里。
- 内容安全策略禁止容器发起任何网络请求（已验证，V3）。应用需要的图片只能来自 `data:` 或 `blob:` 地址。
- 上报里只有键位 `code`，没有输入的字符。输入法组字期间不上报。
- 上面这段代码已经原样验证过（V11）：握手、样式注入、应用导入、按键和指针上报、全局快捷键被拦截而不到达应用。

### 4.5 结束一个进程

进程有三种结束方式：

| 方式 | 触发 | `reason` |
|---|---|---|
| 正常退出 | 应用调用 `proc.exit(code)` | `exit` |
| 强制退出 | 用户在 Dock 的菜单里选择强制退出，外壳调用 `kernel.kill(pid, 'killed')` | `killed` |
| 崩溃 | 载入失败、启动超时、容器跳转 | `crashed` |

三种方式都执行同一个清理过程：

1. 把状态改为 `exited`，之后忽略该端口上的所有消息。
2. 关闭该进程的所有文件描述符。有可写的文件描述符时触发一次落盘。
3. 清除该进程的目录订阅。
4. 如果有打开的系统对话框，关闭它。
5. 关闭端口，调用 `host.destroyWindow(pid)`。外壳移除 iframe，容器里的代码随之停止（已验证，V6）。
6. 发 `proc.exit` 和 `win.close`，从进程表里移除记录。
7. `reason` 是 `crashed` 时调用 `host.showCrash(应用名, message)`。

用户点击窗口的关闭按钮时，外壳调用 `kernel.requestClose(pid)`，内核向应用发送 `win.closeRequest` 事件。应用决定是否退出，见 7.4 节。

### 4.6 应用清单

```json
{
  "id": "textedit",
  "name": "文本编辑",
  "version": "0.1.0",
  "window": { "width": 640, "height": 480, "minWidth": 320, "minHeight": 200 },
  "opens": [".txt", ".md", ".json"],
  "permissions": { "fs": ["/home", "/tmp"], "spawn": false }
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | 字符串 | 是 | 只能包含小写字母、数字和连字符，1 到 32 个字符。必须和镜像的目录名相同 |
| `name` | 字符串 | 是 | 显示在菜单栏和 Dock 上，1 到 32 个字符 |
| `version` | 字符串 | 是 | 只用于显示 |
| `window.width`、`window.height` | 整数 | 是 | 窗口的初始大小，包含标题栏 |
| `window.minWidth`、`window.minHeight` | 整数 | 否 | 窗口的最小大小，默认 240 和 160 |
| `opens` | 字符串数组 | 否 | 应用能打开的扩展名，小写，带点。默认是空数组 |
| `permissions.fs` | 字符串数组 | 否 | 可以访问的路径前缀。默认是空数组 |
| `permissions.spawn` | 布尔值 | 否 | 能否启动其他进程。默认是 `false` |

镜像的文件名是固定的：`manifest.json`、`main.js`、`style.css`、`icon.svg`。

## 5. 消息协议

容器和内核之间的所有消息都通过启动时建立的端口传递。类型定义放在 `src/shared/protocol.ts`，内核和 SDK 共用。

```ts
// 主页面 → 容器的窗口（只有这一条不走端口）
export type BootMessage = {
  type: 'boot';
  pid: number;
  appId: string;
  args: string[];
  js: string;
  css: string;
  shortcuts: Shortcut[];
};

export type Shortcut = { code: string; ctrl: boolean; alt: boolean; shift: boolean; meta: boolean };

// 容器 → 内核
export type ToKernel =
  | { type: 'ready' }
  | { type: 'loadError'; message: string }
  | { type: 'syscall'; id: number; call: string; args: unknown[] }
  | { type: 'input'; input: KeyReport | PointerReport };

export type KeyReport = {
  kind: 'key'; down: boolean; code: string;
  ctrl: boolean; alt: boolean; shift: boolean; meta: boolean;
  repeat: boolean; global: boolean;
};

export type PointerReport = { kind: 'pointer'; phase: 'down' | 'up' | 'move'; x: number; y: number };

// 内核 → 容器
export type ToContainer =
  | { type: 'result'; id: number; ok: true; value: unknown }
  | { type: 'result'; id: number; ok: false; code: ErrorCode; message: string }
  | { type: 'event'; event: AppEventName; data: unknown };

export type AppEventName = 'win.closeRequest' | 'win.focus' | 'win.blur' | 'fs.change';

export type ErrorCode =
  | 'ENOENT' | 'EEXIST' | 'ENOTDIR' | 'EISDIR' | 'ENOTEMPTY'
  | 'EACCES' | 'EINVAL' | 'EBADF' | 'EMFILE' | 'ENOSPC'
  | 'ENAMETOOLONG' | 'EBUSY' | 'ENOAPP' | 'ENOSYS' | 'EIO';
```

错误码的含义：

| 错误码 | 含义 |
|---|---|
| `ENOENT` | 路径不存在，或者应用没有安装 |
| `EEXIST` | 目标已经存在 |
| `ENOTDIR` | 路径中间的某一段不是目录，或者操作要求目录但目标是文件 |
| `EISDIR` | 操作要求文件但目标是目录 |
| `ENOTEMPTY` | 目录不为空 |
| `EACCES` | 没有权限 |
| `EINVAL` | 参数的类型或取值不合法 |
| `EBADF` | 文件描述符无效，或者打开方式不允许这个操作 |
| `EMFILE` | 进程打开的文件描述符已达 64 个 |
| `ENOSPC` | 磁盘没有空闲的块或索引节点 |
| `ENAMETOOLONG` | 文件名超过 251 字节，或者路径超过 1024 字节 |
| `EBUSY` | 文件正被某个进程打开，或者该进程已经有一个对话框 |
| `ENOAPP` | 没有应用声明能打开这种文件 |
| `ENOSYS` | 系统调用不存在 |
| `EIO` | 内核内部错误 |

### 5.1 系统调用的分发

内核收到 `{ type: 'syscall', id, call, args }` 后：

1. 进程状态不是 `running` 时忽略。
2. `id` 不是整数、`call` 不是字符串、`args` 不是数组时忽略。来自容器的数据都不可信，要先检查类型。
3. 进程的 `syscallCount` 加 1，发 `sys.enter`，慢速模式下等待。
4. 在系统调用表里查找 `call`。找不到时结果是 `ENOSYS`。
5. 调用处理函数 `handler(proc, ...args)`。处理函数自己检查每个参数，不合法时抛出 `EINVAL`。
6. 处理函数抛出 `SysError` 时，回复对应的错误码。抛出其他异常时，用 `console.error` 输出并回复 `EIO`。
7. 发 `sys.exit`，`ms` 是从第 3 步到现在的耗时。
8. 回复 `result` 消息。`proc.exit` 是例外，它不回复。

返回值是 `Uint8Array` 时转移它的缓冲区。内核必须为返回值新建缓冲区，不能把块缓存里的缓冲区交出去。应用传给内核的数据不转移，按复制处理，这样应用里的数组在调用后仍然可用。

## 6. 权限

每次涉及路径的系统调用，内核先规范化路径（见 [spec-storage.md](spec-storage.md)），再检查权限。

路径 `p` 允许访问的条件是下面任意一条成立：

1. 存在 `permissions.fs` 里的前缀 `f`，使得 `f` 是 `/`，或者 `p === f`，或者 `p` 以 `f + '/'` 开头。
2. `p` 在进程的 `grants` 集合里。

不满足时抛出 `EACCES`。`fs.rename` 要检查两个路径。

`grants` 的来源有两个：

- **对话框**：`dialog.openFile` 和 `dialog.saveFile` 返回的路径加入 `grants`。
- **启动参数**：`proc.spawn` 和 `proc.open` 的参数里，以 `/` 开头并且父进程有权访问的字符串，规范化后加入子进程的 `grants`。外壳（进程号 0）启动的进程，所有以 `/` 开头的参数都加入。

`proc.spawn` 和 `proc.open` 要求 `permissions.spawn` 为 `true`，否则抛出 `EACCES`。

## 7. 系统调用

所有系统调用都是异步的。路径必须是以 `/` 开头的字符串，否则抛出 `EINVAL`。下面每个调用列出的错误之外，凡是带路径的调用都可能抛出 `EACCES`、`EINVAL`、`ENAMETOOLONG`、`ENOTDIR`。

### 7.1 进程

**`proc.spawn(appId: string, args?: string[]): number`**

启动应用，返回进程号。`args` 默认是空数组，每个元素必须是字符串，最多 16 个。

错误：`EACCES`（没有 `spawn` 权限）、`ENOENT`（应用没有安装）。

**`proc.open(path: string): number`**

用合适的应用打开一个路径，返回进程号。

- 路径是目录时，启动 `files`，参数是 `[path]`。
- 路径是文件时，取扩展名（最后一个点及之后的部分，转成小写），在所有已安装应用的 `opens` 里查找。有多个应用匹配时取 `id` 按字典序最小的那个。启动它，参数是 `[path]`。

错误：`EACCES`、`ENOENT`（路径不存在）、`ENOAPP`（没有应用能打开）。

**`proc.exit(code?: number): never`**

结束当前进程。`code` 默认是 0。内核不回复，SDK 返回的 Promise 永远不会完成。

### 7.2 文件

文件描述符只在打开它的进程里有效。

**`fs.open(path: string, flags: 'r' | 'r+' | 'w' | 'a'): number`**

| `flags` | 可读 | 可写 | 文件不存在时 | 文件存在时 | 初始偏移 |
|---|---|---|---|---|---|
| `r` | 是 | 否 | `ENOENT` | 打开 | 0 |
| `r+` | 是 | 是 | `ENOENT` | 打开 | 0 |
| `w` | 否 | 是 | 创建 | 清空 | 0 |
| `a` | 否 | 是 | 创建 | 打开 | 每次写入都追加到末尾 |

错误：`ENOENT`（`w` 和 `a` 在上级目录不存在时也是这个错误）、`EISDIR`、`EMFILE`、`ENOSPC`。

**`fs.read(fd: number, length: number, position?: number): Uint8Array`**

从文件读取最多 `length` 字节。`length` 必须是 1 到 16777216（16 MiB）之间的整数。

- 没有 `position` 时从文件描述符的当前偏移读取，读完后偏移前进实际读到的字节数。
- 有 `position` 时从该位置读取，不改变偏移。
- 返回的长度可能小于 `length`。读到文件末尾时返回长度为 0 的数组。

错误：`EBADF`（文件描述符无效或不可读）。

**`fs.write(fd: number, data: Uint8Array, position?: number): number`**

写入 `data`，返回写入的字节数。`data` 最长 16 MiB。

- `flags` 是 `a` 时忽略 `position`，总是写到文件末尾。
- 没有 `position` 时从当前偏移写入，写完后偏移前进。
- 有 `position` 时从该位置写入，不改变偏移。
- 写入位置超过文件末尾时，中间的部分读出来是 0。
- 磁盘空间用完时抛出 `ENOSPC`。已经写入的部分保留，文件大小反映实际写入的长度。

错误：`EBADF`（文件描述符无效或不可写）、`ENOSPC`。

**`fs.close(fd: number): void`**

关闭文件描述符。文件描述符可写时，立即落盘，并向订阅了上级目录的进程发 `fs.change`。

错误：`EBADF`。

**`fs.stat(path: string): Stat`**

```ts
type Stat = { type: 'file' | 'dir'; size: number; mtime: number; ctime: number; ino: number };
```

`mtime` 和 `ctime` 是毫秒时间戳。目录的 `size` 是 0。

错误：`ENOENT`。

**`fs.readdir(path: string): DirEntry[]`**

```ts
type DirEntry = { name: string; type: 'file' | 'dir'; size: number; mtime: number };
```

返回目录里的所有项，顺序是磁盘上的顺序，应用需要自己排序。

错误：`ENOENT`、`ENOTDIR`。

**`fs.mkdir(path: string): void`**

创建目录。上级目录必须存在。

错误：`EEXIST`、`ENOENT`、`ENOSPC`。

**`fs.unlink(path: string): void`**

删除文件。

错误：`ENOENT`、`EISDIR`、`EBUSY`（文件正被任意进程打开）。

**`fs.rmdir(path: string): void`**

删除空目录。

错误：`ENOENT`、`ENOTDIR`、`ENOTEMPTY`、`EINVAL`（路径是 `/`）。

**`fs.rename(from: string, to: string): void`**

移动或重命名文件或目录。`to` 的上级目录必须存在，`to` 本身不能存在。`from` 和 `to` 相同时什么都不做。

错误：`ENOENT`、`EEXIST`、`EINVAL`（`from` 是 `/`，或者 `to` 在 `from` 的内部）、`ENOSPC`。

**`fs.watch(path: string): void`** 和 **`fs.unwatch(path: string): void`**

订阅或取消订阅一个目录的变化。目录里直接包含的项被创建、删除、改名，或者其中的文件在写入后被关闭时，进程收到 `fs.change` 事件，数据是 `{ dir: string }`。事件不说明具体变化，应用重新读取目录即可。重复订阅同一个目录没有额外效果。

错误：`ENOENT`、`ENOTDIR`（仅 `fs.watch`）。

**`fs.statfs(): StatFs`**

```ts
type StatFs = { blockSize: number; totalBlocks: number; freeBlocks: number; totalInodes: number; freeInodes: number };
```

**`fs.sync(): void`**

立即落盘。

### 7.3 窗口

**`win.setTitle(title: string): void`**

设置窗口标题。超过 200 个字符时截断。窗口的初始标题是清单里的 `name`。

### 7.4 对话框

对话框由外壳绘制，附着在调用进程的窗口上。对话框打开期间，该窗口的内容区被遮罩盖住。一个进程同时只能有一个对话框，再次调用抛出 `EBUSY`。对话框的外观和交互见 [spec-ui.md](spec-ui.md)。

**`dialog.openFile(options?): string | null`**

```ts
type OpenFileOptions = { title?: string; extensions?: string[]; startDir?: string };
```

显示打开文件对话框。返回用户选中的文件路径，取消时返回 `null`。`extensions` 是允许的扩展名，小写，带点，不提供时允许所有文件。`startDir` 默认是 `/home/文档`。返回的路径加入进程的授权集合。

**`dialog.saveFile(options?): string | null`**

```ts
type SaveFileOptions = { title?: string; defaultName?: string; extensions?: string[]; startDir?: string };
```

显示保存文件对话框。返回用户确定的路径，取消时返回 `null`。目标已存在时，对话框自己询问是否替换。对话框不创建文件。返回的路径加入进程的授权集合。

**`dialog.message(options): number`**

```ts
type MessageOptions = { title: string; message?: string; buttons?: string[]; kind?: 'info' | 'warning' | 'error' };
```

显示提示。`buttons` 有 1 到 3 个，默认是 `['好']`。返回用户点击的按钮在数组里的下标。最后一个按钮是默认按钮，按回车触发。有两个以上按钮时，按 Esc 返回 0。

### 7.5 时间

**`time.now(): number`**

返回内核的 `Date.now()`。应用也可以直接用自己的 `Date.now()`，这个调用主要用来测试系统调用通道。

### 7.6 内核发给应用的事件

| 事件 | 数据 | 时机 |
|---|---|---|
| `win.closeRequest` | `{}` | 用户点击了关闭按钮，或者在 Dock 的菜单里选择了退出 |
| `win.focus` | `{}` | 窗口获得焦点 |
| `win.blur` | `{}` | 窗口失去焦点 |
| `fs.change` | `{ dir: string }` | 订阅的目录有变化 |

## 8. 镜像来源

内核通过一个接口读取镜像，这样第一阶段没有文件系统时也能启动应用。

```ts
// src/kernel/images.ts
export type Image = { manifest: Manifest; js: string; css: string };

export interface ImageSource {
  load(appId: string): Promise<Image>;        // 不存在时抛出 ENOENT
  list(): Promise<Manifest[]>;
  icon(appId: string): Promise<string>;       // icon.svg 的文本，供 Dock 使用
}
```

| 实现 | 读取位置 | 用途 |
|---|---|---|
| `StaticImageSource` | 用 `fetch` 读站点的 `/images/<id>/`，应用列表来自 `/images/index.json` | 第一阶段 |
| `DiskImageSource` | 通过文件系统读 `/apps/<id>/` | 第二阶段起 |

`style.css` 不存在时 `css` 是空字符串。`list` 的结果可以缓存，安装镜像后要清除缓存。`proc.open` 用 `list` 的结果查找能打开文件的应用。

## 9. 启动流程

`kernel.boot(host)` 按顺序执行下面的步骤，每一步开始时发 `boot.step`。

| 步骤名 | 内容 |
|---|---|
| `devices` | 创建时钟和输入设备，在主页面上注册输入监听 |
| `disk.open` | 打开 IndexedDB |
| `fs.mount` | 读超级块。魔数不存在时先格式化（步骤名 `fs.format`）。魔数存在但版本或大小不匹配时抛出错误 |
| `images.install` | 比较并安装镜像，见 [spec-storage.md](spec-storage.md) |
| `settings.load` | 读 `/system/settings.json` |
| `shell.start` | 启动时钟，把控制权交给外壳 |

任何一步抛出错误时，启动画面显示错误信息，并提供“重试”和“重装系统”两个选项。内核永远不自动清除用户的数据。

## 10. SDK

SDK 是应用访问系统的唯一途径，放在 `src/sdk`，应用通过别名 `@js-anything/sdk` 引用。SDK 被打包进每个应用。

### 10.1 接口

```ts
// src/sdk/index.ts
export class SysError extends Error {
  code: ErrorCode;
}

export const sys: {
  readonly pid: number;
  readonly appId: string;
  readonly args: readonly string[];

  proc: {
    spawn(appId: string, args?: string[]): Promise<number>;
    open(path: string): Promise<number>;
    exit(code?: number): Promise<never>;
  };

  fs: {
    open(path: string, flags: 'r' | 'r+' | 'w' | 'a'): Promise<number>;
    read(fd: number, length: number, position?: number): Promise<Uint8Array>;
    write(fd: number, data: Uint8Array, position?: number): Promise<number>;
    close(fd: number): Promise<void>;
    stat(path: string): Promise<Stat>;
    readdir(path: string): Promise<DirEntry[]>;
    mkdir(path: string): Promise<void>;
    unlink(path: string): Promise<void>;
    rmdir(path: string): Promise<void>;
    rename(from: string, to: string): Promise<void>;
    watch(path: string): Promise<void>;
    unwatch(path: string): Promise<void>;
    statfs(): Promise<StatFs>;
    sync(): Promise<void>;

    // 以下是 SDK 用上面的系统调用实现的便利函数
    readFile(path: string): Promise<Uint8Array>;
    writeFile(path: string, data: Uint8Array): Promise<void>;
    readText(path: string): Promise<string>;
    writeText(path: string, text: string): Promise<void>;
    exists(path: string): Promise<boolean>;
  };

  win: { setTitle(title: string): Promise<void> };

  dialog: {
    openFile(options?: OpenFileOptions): Promise<string | null>;
    saveFile(options?: SaveFileOptions): Promise<string | null>;
    message(options: MessageOptions): Promise<number>;
  };

  time: { now(): Promise<number> };

  on(event: AppEventName, handler: (data: unknown) => void): () => void;
};

export const path: {
  join(...parts: string[]): string;
  dirname(p: string): string;
  basename(p: string): string;
  extname(p: string): string;     // 小写，带点。没有扩展名时返回空字符串
  normalize(p: string): string;
};
```

### 10.2 实现要点

- 模块载入时读取 `globalThis.__jsa`。它不存在时抛出错误，说明代码没有运行在容器里。
- 每次系统调用分配一个递增的 `id`，把 `{ resolve, reject }` 存进一个 Map，然后发 `syscall` 消息。
- `port.onmessage` 收到 `result` 时，从 Map 里取出对应的项。`ok` 为 `true` 时完成，否则用 `SysError` 拒绝。
- 收到 `event` 时调用通过 `on` 注册的处理函数。
- `win.closeRequest` 没有注册处理函数时，SDK 直接调用 `proc.exit(0)`。
- `readFile`：用 `r` 打开，每次读 1 MiB 直到读到长度为 0，把各段拼起来，在 `finally` 里关闭。
- `writeFile`：用 `w` 打开，每次写 1 MiB，在 `finally` 里关闭。
- `readText` 和 `writeText` 使用 UTF-8。解码时遇到非法字节用替换字符代替，不抛出错误。
- `exists`：调用 `stat`，`ENOENT` 时返回 `false`，其他错误照常抛出。
- `path` 里的函数和内核使用同一份实现，放在 `src/shared/path.ts`。

### 10.3 使用示例

```ts
import { sys, path, SysError } from '@js-anything/sdk';

let current = sys.args[0] ?? null;
if (current) {
  editor.value = await sys.fs.readText(current);
  await sys.win.setTitle(path.basename(current));
}

async function save() {
  current ??= await sys.dialog.saveFile({ defaultName: '未命名.txt', extensions: ['.txt'] });
  if (!current) return;
  try {
    await sys.fs.writeText(current, editor.value);
  } catch (err) {
    if (err instanceof SysError && err.code === 'ENOSPC') {
      await sys.dialog.message({ title: '磁盘已满', kind: 'error' });
      return;
    }
    throw err;
  }
}

sys.on('win.closeRequest', async () => {
  if (dirty) {
    const choice = await sys.dialog.message({
      title: '要保存修改吗？',
      buttons: ['取消', '不保存', '保存'],
    });
    if (choice === 0) return;
    if (choice === 2) await save();
  }
  await sys.proc.exit(0);
});
```
