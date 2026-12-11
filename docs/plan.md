# 实施计划

状态：阶段 0–3 已实现，阶段 4 代码已完成（真实全屏和跨浏览器走查待人工确认）。每项的完成情况见 [progress.md](progress.md)。

本文档面向实现者。它说明怎么搭建工程、代码放在哪里、按什么顺序做、每一步怎么算完成。

## 1. 阅读顺序

1. [design.md](design.md)：了解整体结构、关键决定、哪些已经验证、哪些还没有。
2. 本文档的第 2 到 4 节：搭建工程。
3. 开始某个阶段之前，阅读第 5 节里该阶段列出的规格章节。
4. 第 7 节的“容易出错的地方”，写代码之前读一遍。

规格里的接口名、事件名、错误码、磁盘格式是约定，不要改动。内部实现方式（文件怎么拆、类怎么组织）可以自己决定。发现规格有矛盾或行不通时，先修改规格文档，再改代码。

## 2. 工程搭建

### 2.1 环境

| 工具 | 要求 | 说明 |
|---|---|---|
| Node.js | 22 或更高 | 在 23.11.0 上验证过 |
| npm | 12 或更高 | npm 10.9.2 安装这组依赖时会崩溃，报错 `Cannot read properties of null (reading 'edgesOut')`。npm 12.2.3 正常 |
| 浏览器 | 桌面版 Chrome 最新版 | 开发和验收的基准浏览器 |

npm 版本不够时，可以用 `npx -y npm@latest install` 安装依赖，不需要升级全局的 npm。

### 2.2 package.json

```json
{
  "name": "js-anything",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "build:apps": "node scripts/build-apps.mjs",
    "dev": "npm run build:apps && vite",
    "build": "npm run build:apps && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "react": "19.3.1",
    "react-dom": "19.3.1"
  },
  "devDependencies": {
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "6.3.1",
    "fake-indexeddb": "6.2.9",
    "typescript": "7.0.2",
    "vite": "8.4.2",
    "vitest": "5.1.2"
  }
}
```

不要添加界面组件库、状态管理库或 CSS 框架。需要新增依赖时先说明理由。

### 2.3 tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "types": ["vite/client"],
    "paths": { "@js-anything/sdk": ["./src/sdk/index.ts"] }
  },
  "include": ["src", "vite.config.ts", "vitest.config.ts"]
}
```

### 2.4 vite.config.ts

主站点的配置。应用不通过这个配置构建。

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
});
```

### 2.5 vitest.config.ts

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
```

测试运行在 Node 环境里，不使用 jsdom。Node 自带 `MessageChannel`，IndexedDB 用 `fake-indexeddb` 模拟（在测试文件开头写 `import 'fake-indexeddb/auto'`）。沙箱 iframe 的行为无法在这个环境里测试，靠第 6.2 节的人工验收覆盖。

### 2.6 scripts/build-apps.mjs

这个脚本把 `src/apps` 下的每个目录构建成一个镜像，输出到 `public/images`。它已经验证过：一个 React 应用被构建成单个 `main.js` 和一个 `style.css`，并且能在带内容安全策略的容器里运行。

```js
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { access, cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appsDir = path.join(root, 'src/apps');
const outDir = path.join(root, 'public/images');
const FILES = ['manifest.json', 'main.js', 'style.css', 'icon.svg'];

await rm(outDir, { recursive: true, force: true });

const entries = await readdir(appsDir, { withFileTypes: true });
const ids = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
const images = [];

for (const id of ids) {
  const src = path.join(appsDir, id);
  const out = path.join(outDir, id);

  const manifest = JSON.parse(await readFile(path.join(src, 'manifest.json'), 'utf8'));
  if (manifest.id !== id) throw new Error(`${id}: manifest.id must equal the directory name`);

  await build({
    root,
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    plugins: [react()],
    // Library mode does not replace this, and React reads it at runtime.
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    resolve: { alias: { '@js-anything/sdk': path.join(root, 'src/sdk/index.ts') } },
    build: {
      outDir: out,
      emptyOutDir: true,
      lib: {
        entry: path.join(src, 'main.tsx'),
        formats: ['es'],
        fileName: () => 'main.js',
        cssFileName: 'style',
      },
      // A container cannot fetch extra chunks, so everything must be one file.
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });

  await cp(path.join(src, 'manifest.json'), path.join(out, 'manifest.json'));
  await cp(path.join(src, 'icon.svg'), path.join(out, 'icon.svg'));
  try {
    await access(path.join(out, 'style.css'));
  } catch {
    await writeFile(path.join(out, 'style.css'), '');
  }

  const hash = createHash('sha256');
  for (const file of FILES) hash.update(await readFile(path.join(out, file)));
  images.push({ id, hash: hash.digest('hex').slice(0, 16) });
}

await writeFile(path.join(outDir, 'index.json'), JSON.stringify({ images }, null, 2) + '\n');
console.log(`built ${images.length} images: ${ids.join(', ')}`);
```

三个配置项不能去掉：

| 配置 | 去掉的后果 |
|---|---|
| `define` 里的 `process.env.NODE_ENV` | 库模式不会替换它，React 在容器里运行时会因为 `process` 不存在而报错 |
| `codeSplitting: false` | 应用里的动态导入会被拆成单独的文件，容器无法载入它们 |
| `formats: ['es']` | 加载器用 `import()` 载入应用，需要 ES 模块 |

### 2.7 其他文件

`index.html`：

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>JS Anything</title>
</head>
<body>
  <div id="page"></div>
  <script type="module" src="/src/main.tsx"></script>
</body>
</html>
```

`.gitignore`：

```
node_modules
dist
public/images
```

`public/images` 是构建产物，不提交。

### 2.8 命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 构建镜像，然后启动开发服务器 |
| `npm run build:apps` | 只构建镜像。修改应用后运行它，再刷新页面 |
| `npm run build` | 构建镜像和站点，输出到 `dist` |
| `npm run typecheck` | 类型检查 |
| `npm test` | 运行单元测试 |

修改应用的代码后，开发服务器不会自动更新运行中的应用。需要运行 `npm run build:apps` 并刷新页面，系统在启动时发现镜像的哈希变了，会重新安装。

## 3. 目录结构

```
js-anything/
├── docs/
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── scripts/
│   └── build-apps.mjs
├── public/
│   └── images/                 构建产物
└── src/
    ├── main.tsx                入口：创建内核和外壳，调用 kernel.boot
    ├── shared/
    │   ├── protocol.ts         消息类型、Manifest、Stat、DirEntry、StatFs、对话框选项
    │   ├── bus.ts              事件总线
    │   ├── errors.ts           ErrorCode、SysError
    │   └── path.ts             normalize、join、dirname、basename、extname
    ├── devices/
    │   ├── disk.ts             BlockDevice、IndexedDbDisk、MemoryDisk
    │   ├── clock.ts
    │   └── input.ts
    ├── fs/
    │   ├── block-cache.ts
    │   ├── layout.ts           超级块、索引节点、目录项的读写函数
    │   ├── jsfs.ts
    │   └── fsck.ts
    ├── kernel/
    │   ├── kernel.ts
    │   ├── process.ts
    │   ├── loader.ts           加载器的 HTML 常量
    │   ├── syscalls.ts         系统调用表和处理函数
    │   ├── permissions.ts
    │   ├── vfs.ts
    │   ├── images.ts           ImageSource 的两个实现和安装逻辑
    │   └── window-host.ts
    ├── shell/
    │   ├── Shell.tsx
    │   ├── window-manager.ts
    │   ├── settings.ts
    │   ├── Boot.tsx  Menubar.tsx  Dock.tsx  Window.tsx
    │   ├── dialogs/            提示对话框、文件对话框、系统提示、菜单
    │   └── *.css
    ├── inspector/
    │   ├── Inspector.tsx
    │   ├── recorder.ts         订阅总线并累积数据，不依赖 React
    │   └── sections/           七个分区
    ├── sdk/
    │   └── index.ts
    └── apps/
        ├── files/              manifest.json、icon.svg、main.tsx、其他源文件
        ├── textedit/
        └── paint/
```

每个应用目录必须有 `manifest.json`、`icon.svg` 和 `main.tsx`。

## 4. 代码约定

- TypeScript 严格模式。不使用 `any`，来自容器的数据用 `unknown` 接收后再检查。
- 依赖方向见 [spec-kernel.md](spec-kernel.md) 第 1 节。`src/kernel`、`src/fs`、`src/devices` 不引用 React。
- 内核、文件系统、窗口管理器都是普通的类，提供 `subscribe` 方法。React 组件用 `useSyncExternalStore` 读取它们的状态。
- 样式用普通的 CSS 文件，类名加模块前缀（例如 `.wm-window`、`.dock-icon`）。应用的样式在自己的容器里，不需要前缀。
- 图标用内联的 SVG，不引入图标库。
- 测试文件和被测文件放在一起，命名为 `*.test.ts`。
- 代码里的标识符和注释用英文，界面文字用中文。

## 5. 任务拆分

每个阶段结束时系统都能运行和演示。工作量是粗略估计，按一个熟悉前端的开发者计算。

### 阶段 0：工程搭建（约半天）

需要阅读：本文档第 2 到 4 节。

| 编号 | 任务 | 完成标准 |
|---|---|---|
| P0-1 | 按第 2 节创建工程文件，放一个占位的应用和一个占位的测试 | `npm run build`、`npm run typecheck`、`npm test` 都成功 |
| P0-2 | `src/shared`：协议类型、`SysError`、路径工具 | 路径工具的单元测试通过，覆盖 [spec-storage.md](spec-storage.md) 5.1 节的每条规则 |

### 阶段 1：内核、容器、窗口（1 到 2 周）

需要阅读：[spec-kernel.md](spec-kernel.md) 第 1 到 7 节和第 10 节，[spec-ui.md](spec-ui.md) 第 1 到 5 节、7.1、7.2、7.4、7.5 节、12 节。

这个阶段没有磁盘。镜像用 `StaticImageSource` 从 `/images` 读取，启动流程跳过 `disk.open`、`fs.mount`、`images.install`、`settings.load` 四步，设置使用默认值。阶段 1 和阶段 2 期间，默认的 Dock 里要包含占位应用 `hello`。

| 编号 | 任务 | 完成标准 |
|---|---|---|
| P1-1 | 事件总线 | 单元测试：顺序、环形缓冲区上限、监听函数抛异常不影响其他监听函数 |
| P1-2 | 时钟和输入设备 | 主页面上的按键和指针会发出 `irq.*` 事件 |
| P1-3 | 加载器、进程表、`spawn`、`containerLoaded`、`kill`、`StaticImageSource` | 能启动占位应用并收到 `ready`。启动超时、载入失败、容器跳转三种情况都按崩溃处理 |
| P1-4 | 系统调用分发，以及 `time.now`、`proc.exit`、`proc.spawn`、`win.setTitle`、`dialog.message` | 单元测试：用一对 `MessagePort` 模拟容器，覆盖成功、`ENOSYS`、`EINVAL`、格式错误的消息被忽略 |
| P1-5 | SDK | 在占位应用里调用上面五个系统调用都能得到结果 |
| P1-6 | 占位应用 `hello`：每个已实现的系统调用一个按钮，一个 `<textarea>`，一个“死循环 5 秒”按钮 | 见阶段验收 |
| P1-7 | 外壳：屏幕、壁纸、菜单栏、Dock、窗口管理器、提示对话框、系统提示、右键菜单、启动画面 | 见阶段验收 |
| P1-8 | 监视面板的中断、进程、系统调用三个区 | 见阶段验收 |
| P1-9 | 验证 [design.md](design.md) 里“还没有验证的假设”的第 1、2、3 项 | 把结果写回 design.md。结果和假设不符时，先停下来修改规格 |

P1-9 的做法：

- 在有界面的 Chrome、Edge、Safari、Firefox 里打开 `docs/prototype/container-check.html`（需要通过任意静态服务器访问），记录七项结果。
- 在每个浏览器里，用系统的中文输入法在 `hello` 应用的 `<textarea>` 里输入一段中文，确认候选框位置正常、组字过程正常、上屏的文字正确。
- 用真实键盘在 `hello` 应用里按住一个键不放、按组合键、按两个全局快捷键，确认监视面板的键盘指示灯和快捷键的动作都正常，快捷键的字符没有被输入到 `<textarea>` 里。

阶段验收（人工，在 Chrome 里）：

1. 打开页面，看到启动画面，然后是桌面、菜单栏、Dock。
2. 点击 Dock 上的 `hello`，窗口出现并获得焦点，菜单栏显示应用名。
3. 再点两次“新建窗口”，三个窗口的位置依次错开。
4. 拖动窗口经过其他窗口的上方，拖动不中断。窗口不能拖进菜单栏下面，也不能完全拖出屏幕。
5. 从四条边和四个角缩放窗口，不能小于最小尺寸。
6. 最小化、最大化、还原、双击标题栏，行为符合规格。
7. 点击后面窗口的内容区，它来到最前面。整个过程中任何窗口里的应用都没有重新载入（在 `<textarea>` 里输入的文字还在）。
8. 点击每个系统调用按钮，结果正确，监视面板的系统调用区出现对应的行。
9. 在 `<textarea>` 里打字，监视面板的键盘指示灯闪烁。
10. 点击“死循环 5 秒”，期间 Dock 和菜单栏仍然能操作，在 Dock 上强制退出后窗口立刻消失。
11. 关闭按钮能关闭窗口，进程从监视面板的进程区消失。

### 阶段 2：存储和文件管理器（约 1 到 2 周）

需要阅读：[spec-storage.md](spec-storage.md) 全文，[spec-kernel.md](spec-kernel.md) 第 6 到 9 节，[spec-ui.md](spec-ui.md) 7.3 节、第 8、9 节、12 节的磁盘和缓存部分。

| 编号 | 任务 | 完成标准 |
|---|---|---|
| P2-1 | `MemoryDisk` 和 `IndexedDbDisk` | 单元测试：未写过的块读出全零，批量写入后能读回，两个实现行为一致 |
| P2-2 | 块缓存 | 单元测试：命中和未命中的事件、脏块在落盘前不写设备、落盘失败后脏块保留、淘汰不影响脏块 |
| P2-3 | JSFS：布局读写、分配、读、写、清空、目录、创建、删除、改名、格式化、挂载、`fsck` | 第 6.1 节列出的单元测试全部通过 |
| P2-4 | Vfs 和全部 `fs.*` 系统调用、权限检查 | 单元测试：每种打开方式的读写规则、偏移、`EBADF`、`EMFILE`、`EBUSY`、权限前缀匹配、进程结束时关闭文件描述符、目录订阅的通知 |
| P2-5 | 启动流程接入磁盘：格式化、挂载、安装镜像、`DiskImageSource`、设置的读写、重装系统 | 首次打开页面会格式化并安装。刷新后不再格式化。修改应用并重新构建后，刷新页面会重新安装 |
| P2-6 | 文件对话框，`dialog.openFile`、`dialog.saveFile`，路径授权 | 在 `hello` 里调用两个对话框能得到路径，之后能读写该路径 |
| P2-7 | 文件管理器和 `proc.open` | 见阶段验收 |
| P2-8 | 监视面板的磁盘和缓存两个区 | 见阶段验收 |

阶段验收（人工）：

1. 首次打开页面时，磁盘图上能看到格式化和安装镜像时的块写入。
2. 文件管理器显示 `/home`，里面有“文档”和“图片”。
3. 新建文件夹、新建文本文件、重命名（包括中文名）、删除（包括非空的文件夹）都正常。
4. 刷新页面后，上面的修改都还在。
5. 打开两个文件管理器窗口显示同一个目录，在一个里新建文件，另一个自动刷新。
6. 系统文件夹不能删除和重命名。
7. 状态栏的可用空间在新建和删除文件后变化。
8. 每次文件操作，磁盘图上先出现橙色的脏块，一秒内变成红色闪烁后恢复。
9. 在浏览器的开发者工具里删除站点数据后刷新，系统重新格式化并正常启动。
10. 通过系统菜单重装系统，确认后回到初始状态。

### 阶段 3：文本编辑和画图（约 1 周）

需要阅读：[spec-ui.md](spec-ui.md) 第 8、10、11 节。

| 编号 | 任务 | 完成标准 |
|---|---|---|
| P3-1 | 文本编辑 | 见阶段验收 |
| P3-2 | 画图 | 见阶段验收 |
| P3-3 | 把 `hello` 从默认的 Dock 里去掉，保留镜像供调试 | 默认的 Dock 上是文件、文本编辑、画图 |

阶段验收（人工）：

1. 在文件管理器里双击“欢迎.txt”，文本编辑打开并显示内容。
2. 用中文输入法输入一段文字，按 Ctrl+S 保存。标题里的“（已编辑）”消失。关闭后重新打开，内容正确。
3. 新建未命名文档，输入内容，点击关闭按钮，出现保存提示。三个按钮的行为都正确。
4. 另存为一个已存在的文件名，出现替换确认。
5. 文本编辑试图打开 `/system/settings.json`（通过打开对话框选择）能成功，因为对话框授权了这个路径。
6. 画图：七个工具都能用，颜色和粗细生效，撤销和重做正确，填充不会留下明显的白边。
7. 画一张图保存到“图片”目录，在文件管理器里双击它，画图打开并显示相同的内容。
8. 保存一张图时，磁盘图上能看到多个数据块被写入。

### 阶段 4：外观、全屏、慢速模式（1 到 2 周）

需要阅读：[spec-ui.md](spec-ui.md) 第 1、6、12 节，[spec-kernel.md](spec-kernel.md) 2.4 节和 3.3 节。

| 编号 | 任务 | 完成标准 |
|---|---|---|
| P4-1 | 一体机的外观、页面布局、监视面板的显示和隐藏 | 非全屏时显示一体机和面板，面板可以收起 |
| P4-2 | 全屏、Keyboard Lock、全屏时的监视面板、全局快捷键 | 菜单栏按钮能进入和退出全屏。全屏时面板能呼出 |
| P4-3 | 慢速模式、监视面板的窗口区和控制区 | 见阶段验收 |
| P4-4 | 页面隐藏时落盘。落盘失败时的处理 | 切换到其他标签页时触发一次落盘 |
| P4-5 | 验证 [design.md](design.md) 里“还没有验证的假设”的第 4、5、6 项，把结果写回 | 快捷键在焦点位于应用里时不能进入全屏的话，在文档里说明只能用菜单栏按钮 |
| P4-6 | 在 Edge、Safari、Firefox 里走一遍前三个阶段的验收，记录差异。写 README | README 包含运行方法、浏览器支持情况和已知限制 |

阶段验收（人工）：

1. 全屏后只看到桌面，所有功能和非全屏时一样。
2. 进入和退出全屏时，窗口保持在屏幕范围内。
3. 打开慢速模式，在文本编辑里保存一个文件。系统调用一条一条出现，磁盘图上的块一个一个变色。
4. 关闭慢速模式后速度恢复正常。
5. 监视面板的窗口区和实际的窗口布局一致。

## 6. 测试

### 6.1 文件系统的单元测试

文件系统是出错后果最严重的部分，必须有完整的测试。所有测试用 `MemoryDisk`，每个测试结束时调用 `fsck` 并断言没有问题。

| 编号 | 内容 |
|---|---|
| T1 | 格式化后挂载成功，初始目录都存在，超级块的每个字段和规格一致 |
| T2 | 写入小文件再读回，内容一致 |
| T3 | 写入 5 MiB 的文件再读回。这个大小会用到直接块、一级间接块和二级间接块 |
| T4 | 在位置 1000000 写入 10 字节。文件大小是 1000010，前面读出来全是 0，占用的块数远小于文件大小对应的块数 |
| T5 | 部分覆盖：在已有内容的中间写入，前后的内容不变 |
| T6 | 追加方式连续写入多次，内容按顺序连接 |
| T7 | 用 `w` 重新打开已有文件，文件被清空，空闲块数恢复 |
| T8 | 删除文件后，空闲块数和空闲索引节点数回到创建之前的值。对 5 MiB 的文件也成立 |
| T9 | 一个目录里创建 40 个文件（超过两个块），全部能列出。删除其中几个后再创建，空位被重用，目录大小不增长 |
| T10 | 中文文件名、带空格的文件名、251 字节的文件名可以使用。252 字节的文件名返回 `ENAMETOOLONG` |
| T11 | 改名：同目录、跨目录、目标已存在（`EEXIST`）、移进自己的子目录（`EINVAL`）、源不存在（`ENOENT`） |
| T12 | `rmdir` 非空目录返回 `ENOTEMPTY`，`unlink` 目录返回 `EISDIR`，`rmdir` 文件返回 `ENOTDIR` |
| T13 | 写满磁盘：返回 `ENOSPC`，文件大小等于实际写入的长度，`fsck` 没有问题。删除文件后可以继续写入 |
| T14 | 用完索引节点：创建返回 `ENOSPC`，上级目录里没有留下无效的项 |
| T15 | 持久性：执行一些操作，落盘，在同一个 `MemoryDisk` 上重新挂载，内容一致 |
| T16 | 崩溃一致性：落盘后再执行一些操作但不落盘，用落盘时的设备快照重新挂载，看到的是落盘时的状态，`fsck` 没有问题 |
| T17 | 并发：不等待地同时发起 50 个混合操作，全部完成后 `fsck` 没有问题 |
| T18 | 随机测试：用固定的随机种子执行 2000 个随机操作（创建、写入、读取、删除、改名、建目录、删目录），同时在内存里用 `Map` 维护一个参照模型。每 100 个操作比较一次两边的目录树和文件内容，并运行 `fsck` |
| T19 | 挂载一个魔数正确但版本号为 2 的磁盘，抛出错误，磁盘内容没有被修改 |

### 6.2 人工验收

每个阶段的验收清单在第 5 节。验收在桌面版 Chrome 里进行。每项验收的结果（通过或不通过，以及浏览器版本）记录在提交说明或单独的记录文件里。

### 6.3 不要求的测试

v1 不要求端到端的自动化测试，也不要求对 React 组件做单元测试。窗口管理器的位置限制、层级重排这类纯逻辑可以抽成函数并测试。

## 7. 容易出错的地方

下面这些在规格里都有说明，集中列在这里。

1. **iframe 不能在 DOM 里移动**。移动会让它重新载入，进程丢失。窗口列表按进程号排序，前后顺序用 `z-index`。
2. **拖动和缩放时要盖遮罩**。否则指针移到 iframe 上方时事件进入容器，拖动中断。
3. **文件系统的公开方法不能互相调用**。公开方法只排队，逻辑放在内部方法里，否则队列会死锁。
4. **不能把块缓存里的数组交给别人或直接修改**。修改前先复制，系统调用的返回值要新建缓冲区。
5. **落盘必须排进文件系统的操作队列**，并且一次落盘只用一个 IndexedDB 事务。IndexedDB 的事务里不能等待定时器，慢速模式的等待要放在事务开始之前。
6. **来自容器的消息都不可信**。先检查类型再使用。系统调用的每个参数都要检查。
7. **镜像里的 SVG 不能直接插入外壳的 DOM**。用 `<img>` 加 `data:` 地址显示。
8. **容器的源是 `null`**。向容器发启动消息时目标源只能是 `'*'`。
9. **最小化的窗口不能用 `display: none`**。用 `visibility: hidden`。
10. **事件监听函数里不能触发 React 更新**。监视面板在 `requestAnimationFrame` 里统一绘制。
11. **输入法组字期间不要处理快捷键**。检查 `event.isComposing`。
12. **一个应用卡死会让所有应用暂停**。这是浏览器的进程模型决定的，不是缺陷。外壳必须保持可操作，Dock 上的强制退出要一直可用。

## 8. 不在 v1 范围内

下面这些是有意不做的，不要在 v1 里实现：

- 桌面图标、深色外观、壁纸设置。
- 应用自定义的菜单栏菜单。
- 一个进程多个窗口。
- 文件管理器的多选、拖放、复制粘贴、废纸篓。
- 画图的缩放、图层、选区、文字工具。
- 终端、计算器等其他应用。
- 磁盘的导出和导入。
- 第三方应用的安装。
