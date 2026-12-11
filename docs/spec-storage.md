# 存储规格

状态：规格已定稿，等待实现。本文档里的内容都还没有实现。

本文档定义虚拟磁盘、块缓存、文件系统和它们之上的文件访问层。读完后应该能实现 `src/devices/disk.ts`、`src/fs` 和 `src/kernel/vfs.ts`。

## 1. 分层

```
系统调用处理函数、外壳
        │
        ▼
Vfs        权限检查、文件描述符、目录订阅         src/kernel/vfs.ts
        │
        ▼
JsFs       路径解析、索引节点、目录、块分配        src/fs/jsfs.ts
        │
        ▼
BlockCache 块缓存、脏块、落盘、发事件             src/fs/block-cache.ts
        │
        ▼
BlockDevice 按块读写                             src/devices/disk.ts
```

每一层只调用它正下方的一层。

## 2. 块设备

块设备只会按块读写，不了解文件，也不发事件。

```ts
// src/devices/disk.ts
export const BLOCK_SIZE = 4096;
export const DEFAULT_BLOCK_COUNT = 16384;   // 64 MiB

export interface BlockDevice {
  readonly blockCount: number;
  read(block: number): Promise<Uint8Array>;                  // 总是返回新建的 4096 字节数组
  writeBatch(blocks: Map<number, Uint8Array>): Promise<void>; // 全部写入，或者全部不写入
}
```

有两个实现：

| 实现 | 存储位置 | 用途 |
|---|---|---|
| `IndexedDbDisk` | IndexedDB | 正式运行 |
| `MemoryDisk` | 一个 `Map` | 单元测试 |

### 2.1 IndexedDbDisk

- 数据库名 `js-anything-disk`，版本 1。
- 一个对象仓库 `blocks`，不设键路径。键是块号，值是 4096 字节的 `ArrayBuffer`。
- `read(n)`：`store.get(n)`。结果是 `undefined` 时返回全零的数组。从未写过的块不占存储空间。
- `writeBatch(blocks)`：开一个 `readwrite` 事务，对每个块调用 `store.put(buffer, n)`。在事务的 `complete` 事件里完成，在 `error` 或 `abort` 事件里拒绝。所有块在同一个事务里，这是文件系统一致性的基础。
- 打开数据库后调用一次 `navigator.storage.persist()`，请求浏览器不要自动清理数据。调用失败或被拒绝时忽略。
- 提供静态方法 `IndexedDbDisk.destroy()`，调用 `indexedDB.deleteDatabase('js-anything-disk')`，用于“重装系统”。

### 2.2 MemoryDisk

- `read` 返回存储内容的副本，`writeBatch` 存入副本，避免测试代码和设备共用缓冲区。
- 提供 `snapshot()` 方法，返回当前所有块的深拷贝，用来在测试里模拟“页面在落盘前崩溃”。

## 3. 块缓存

块缓存是文件系统访问磁盘的唯一途径，所有磁盘相关的事件都由它发出。

```ts
// src/fs/block-cache.ts
export interface BlockCache {
  read(block: number): Promise<Uint8Array>;
  write(block: number, data: Uint8Array): Promise<void>;
  discard(block: number): void;
  flush(): Promise<void>;
  stats(): { cached: number; dirty: number; hits: number; misses: number; lastFlushAt: number; lastFlushCount: number };
}
```

块缓存的构造参数有三个：块设备、事件总线、一个慢速模式的等待函数 `delay(): Promise<void>`。慢速模式关闭时，等待函数立即返回。块缓存位于 `src/fs`，不能引用内核，所以等待函数由内核传入。

### 3.1 行为

**`read(block)`**

1. 块在缓存里：发 `cache.hit`，返回缓存里的数组。
2. 不在：发 `cache.miss`，发 `disk.read`，慢速模式下等待，调用 `device.read`，存入缓存并返回。

调用方不能修改返回的数组。需要修改时先用 `slice()` 复制，改完后调用 `write`。

**`write(block, data)`**

1. 把 `data` 存为该块的缓存内容，标记为脏块。调用方之后不能再使用 `data`。
2. 发 `cache.dirty`，慢速模式下等待。

`write` 不读磁盘。分配新块时直接写入一个全零的数组，不需要先读旧内容。

**`discard(block)`**

把块从缓存和脏块集合里移除。块被释放时调用。

**`flush()`**

1. 没有脏块时直接返回。
2. 取出所有脏块，按块号从小到大排序。
3. 对每个块发 `disk.write`，慢速模式下等待。
4. 调用 `device.writeBatch`。
5. 成功后清空脏块标记，记录时间和数量，发 `disk.flush`。
6. 失败时保留脏块标记并抛出错误。

### 3.2 容量

缓存最多保留 2048 个干净的块（8 MiB），超过时淘汰最久没有访问的块。脏块不参与淘汰。

### 3.3 落盘的时机

| 时机 | 触发方 |
|---|---|
| 每个时钟节拍（1000 毫秒） | 内核 |
| `fs.close` 关闭了可写的文件描述符 | Vfs |
| `fs.sync` | Vfs |
| 进程结束时有可写的文件描述符 | 内核 |
| 启动时安装完镜像 | 内核 |
| 页面的 `visibilitychange` 事件变为隐藏时 | 内核 |

时钟节拍触发的落盘失败时，用 `console.error` 输出，下一个节拍重试。`fs.close` 和 `fs.sync` 触发的落盘失败时，系统调用返回 `EIO`。

落盘必须排进文件系统的操作队列（第 6 节），不能和文件系统操作交错。

## 4. 磁盘格式

文件系统叫 JSFS。所有整数都是小端序，用 `DataView` 读写。

### 4.1 布局

默认大小（16384 个块）下的布局：

| 块号 | 数量 | 内容 |
|---|---|---|
| 0 | 1 | 超级块 |
| 1 | 1 | 块位图 |
| 2 到 33 | 32 | 索引节点表，共 1024 个索引节点 |
| 34 到 16383 | 16350 | 数据区 |

实现不能把这些数字写死，要从超级块里读取。

### 4.2 超级块

| 偏移 | 长度 | 字段 | 默认值 |
|---|---|---|---|
| 0 | 4 | 魔数，四个字节 `4A 53 46 53`（ASCII 的 `JSFS`） | |
| 4 | 4 | 版本号 | 1 |
| 8 | 4 | 块大小 | 4096 |
| 12 | 4 | 总块数 | 16384 |
| 16 | 4 | 索引节点总数 | 1024 |
| 20 | 4 | 块位图的起始块号 | 1 |
| 24 | 4 | 块位图占用的块数 | 1 |
| 28 | 4 | 索引节点表的起始块号 | 2 |
| 32 | 4 | 索引节点表占用的块数 | 32 |
| 36 | 4 | 数据区的起始块号 | 34 |
| 40 | 4 | 根目录的索引节点号 | 1 |

其余字节为 0。超级块在格式化后不再修改。空闲块数和空闲索引节点数不存在磁盘上，挂载时扫描得出。

### 4.3 块位图

每个块占 1 位。第 `n` 个块对应第 `n >> 3` 个字节的第 `n & 7` 位（最低位是第 0 位）。值为 1 表示已使用。

格式化时第 0 到 33 块标记为已使用。

### 4.4 索引节点

每个索引节点 128 字节，每块 32 个。第 `n` 个索引节点位于索引节点表的第 `n >> 5` 块，块内偏移是 `(n & 31) * 128`。

| 偏移 | 长度 | 字段 |
|---|---|---|
| 0 | 2 | 类型：0 空闲，1 文件，2 目录 |
| 2 | 2 | 链接数，固定为 1 |
| 4 | 4 | 大小（字节） |
| 8 | 8 | 修改时间，毫秒时间戳，64 位浮点数 |
| 16 | 8 | 创建时间，毫秒时间戳，64 位浮点数 |
| 24 | 48 | 12 个直接块指针，每个 4 字节 |
| 72 | 4 | 一级间接块指针 |
| 76 | 4 | 二级间接块指针 |
| 80 | 48 | 保留，填 0 |

- 块指针的值是块号，0 表示没有分配。
- 0 号索引节点不使用。根目录是 1 号。
- 释放索引节点时把 128 字节全部清零。

### 4.5 文件的块映射

文件的第 `L` 个块（从 0 开始）这样找到：

| `L` 的范围 | 位置 | 能覆盖的大小 |
|---|---|---|
| 0 到 11 | 直接块指针的第 `L` 项 | 48 KiB |
| 12 到 1035 | 一级间接块的第 `L - 12` 项 | 4 MiB |
| 1036 及以上 | 令 `M = L - 1036`。二级间接块的第 `M >> 10` 项指向一个间接块，取它的第 `M & 1023` 项 | 4 GiB |

间接块是一个存放 1024 个块指针的块。

映射路径上任何一个指针为 0，都表示这个位置没有数据，读出来是全零。

### 4.6 目录

目录的内容是目录项的数组，每项固定 256 字节，每块 16 项。目录的“大小”字段是目录项数组的字节长度。

| 偏移 | 长度 | 字段 |
|---|---|---|
| 0 | 4 | 索引节点号，0 表示这一项是空位 |
| 4 | 1 | 文件名的字节长度 |
| 5 | 251 | 文件名，UTF-8 编码，不足的部分填 0 |

- 目录里不保存 `.` 和 `..`。这两个名字在路径规范化时按字面处理。
- 删除一项时只把索引节点号置 0，不移动其他项。新增一项时优先使用第一个空位，没有空位时追加到末尾。
- 目录的大小只增不减。
- `fs.stat` 对目录返回的 `size` 是 0，不是目录项数组的长度。

### 4.7 限制

| 项目 | 限制 |
|---|---|
| 文件名 | 1 到 251 字节（UTF-8），不能包含 `/` 和空字符，不能是 `.` 或 `..` |
| 路径 | 规范化后最长 1024 字节 |
| 文件和目录的总数 | 1023 个（1024 个索引节点减去 0 号） |
| 单个文件的大小 | 只受磁盘空间限制 |
| 磁盘容量 | 64 MiB，其中数据区 16350 个块 |

## 5. 文件系统的算法

### 5.1 路径

路径规范化放在 `src/shared/path.ts`，内核和 SDK 共用：

1. 不以 `/` 开头时抛出 `EINVAL`。
2. 用 `String.prototype.normalize('NFC')` 统一 Unicode 表示。
3. 按 `/` 切分，丢弃空段和 `.`。
4. 遇到 `..` 时去掉前一段。已经在根目录时忽略。
5. 结果是 `/` 加上各段用 `/` 连接。没有段时结果是 `/`。

检查：

- 任何一段包含空字符时抛出 `EINVAL`。
- 任何一段的 UTF-8 长度超过 251 字节时抛出 `ENAMETOOLONG`。
- 整个路径的 UTF-8 长度超过 1024 字节时抛出 `ENAMETOOLONG`。

文件名区分大小写，按字节比较。

路径解析从根目录的索引节点开始，逐段在目录里查找。中间某一段不存在时抛出 `ENOENT`，中间某一段不是目录时抛出 `ENOTDIR`。

### 5.2 分配

**分配块**：从内存里的提示位置开始在位图里找第一个为 0 的位，找到末尾后从数据区起点绕回。找不到时抛出 `ENOSPC`。找到后置位，把位图块写回缓存，再向缓存写入一个全零的块，空闲块数减 1，提示位置移到下一块。

**释放块**：清除位图里的位，写回位图块，调用 `cache.discard`，空闲块数加 1。

**分配索引节点**：从 2 号开始找第一个类型为 0 的索引节点。找不到时抛出 `ENOSPC`。

### 5.3 读

`read(ino, position, length)`：

1. 读索引节点。`position` 大于等于文件大小时返回空数组。
2. 把 `length` 限制到 `size - position`。
3. 新建结果数组。对范围内的每个块，按 4.5 节找到块号。块号为 0 时这一段保持为 0，否则从缓存读出并复制对应的部分。

### 5.4 写

`write(ino, position, data)`，`position` 可以是数字或 `'end'`：

1. 读索引节点。`position` 是 `'end'` 时取文件大小。
2. 对范围内的每个块：
   - 按 4.5 节找到块号。路径上的间接块不存在时先分配。数据块不存在时分配。
   - 这一块被完整覆盖时，直接向缓存写入新内容。
   - 只覆盖一部分时，读出旧内容（刚分配的块是全零），复制后修改，再写入缓存。
3. 把文件大小更新为 `max(旧大小, position + 已写入的长度)`，更新修改时间，写回索引节点。
4. 分配块时遇到 `ENOSPC`：停止写入，仍然执行第 3 步（按实际写入的长度），然后抛出 `ENOSPC`。

### 5.5 清空

`truncate(ino)` 把文件长度变为 0，用于 `w` 方式打开和删除：

1. 释放所有非 0 的直接块。
2. 一级间接块非 0 时，释放它指向的所有非 0 的块，再释放它自己。
3. 二级间接块非 0 时，对它的每个非 0 项：释放该间接块指向的所有非 0 的块，再释放该间接块。最后释放二级间接块自己。
4. 把所有指针和大小清零，更新修改时间，写回索引节点。

不需要实现截断到任意长度。

### 5.6 目录操作

- **查找**：按顺序扫描目录项，比较索引节点号非 0 的项的文件名。
- **添加**：按 4.6 节的规则写入一项。需要追加时可能分配新块，可能抛出 `ENOSPC`。更新目录的修改时间。
- **移除**：把对应项的索引节点号置 0。更新目录的修改时间。
- **判断是否为空**：所有项的索引节点号都是 0。
- **列出**：对每个非空项读取它的索引节点，取类型、大小和修改时间。

### 5.7 创建、删除和改名

**创建文件或目录**

1. 解析上级目录。不存在时抛出 `ENOENT`，不是目录时抛出 `ENOTDIR`。
2. 在上级目录里查找名字。已存在时：创建目录抛出 `EEXIST`；打开文件时按打开方式处理。
3. 分配索引节点，写入类型、链接数 1、大小 0、当前时间。
4. 在上级目录里添加一项。这一步失败时，释放刚分配的索引节点，再抛出错误。

**删除文件**

1. 解析路径。目标是目录时抛出 `EISDIR`。
2. 调用方提供的 `isBusy(ino)` 返回 `true` 时抛出 `EBUSY`。
3. 从上级目录移除，清空文件，释放索引节点。

**删除目录**

1. 路径是 `/` 时抛出 `EINVAL`。目标不是目录时抛出 `ENOTDIR`。不为空时抛出 `ENOTEMPTY`。
2. 从上级目录移除，清空目录的块，释放索引节点。

**改名**

1. `from` 和 `to` 规范化后相同时直接返回。
2. `from` 是 `/` 时抛出 `EINVAL`。`to` 等于 `from` 加上 `/` 再加任意内容时抛出 `EINVAL`。
3. 解析 `from`，不存在时抛出 `ENOENT`。解析 `to` 的上级目录。`to` 已存在时抛出 `EEXIST`。
4. 两者在同一个目录里时，直接改写目录项里的文件名。
5. 不在同一个目录里时，先在新目录里添加一项（指向同一个索引节点），成功后再从旧目录移除。

### 5.8 格式化

1. 写超级块。
2. 写块位图，第 0 到 33 位置 1。
3. 把索引节点表的 32 个块全部写成全零。
4. 写根目录的索引节点：类型 2，链接数 1，大小 0。
5. 创建初始目录和文件（第 8 节）。
6. 落盘。

### 5.9 挂载

1. 读第 0 块。前 4 个字节不是魔数时，说明磁盘没有格式化，返回“未格式化”，由内核决定格式化。
2. 魔数正确但版本号不是 1、块大小不是 4096、或者总块数和设备不一致时，抛出错误。启动画面会显示错误，不能自动格式化。
3. 读块位图，统计空闲块数。
4. 读索引节点表的所有块，统计空闲索引节点数。

## 6. 操作队列和一致性

文件系统的每个公开方法都通过同一个队列串行执行。前一个操作完全结束后，后一个才开始。落盘也排在这个队列里。

```ts
class JsFs {
  private tail: Promise<unknown> = Promise.resolve();

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => {});
    return result;
  }

  stat(path: string): Promise<Stat> {
    return this.enqueue(() => this.statInner(path));
  }
}
```

**实现时必须遵守**：公开方法只负责排队，真正的逻辑放在不排队的内部方法里。内部方法之间互相调用时只能调用内部方法。在一个排队的任务里再调用公开方法会让队列永远等待自己。

一致性来自两点：

1. 落盘只发生在两次完整的操作之间。
2. 一次落盘的所有块在同一个 IndexedDB 事务里写入。

所以磁盘上的状态永远对应某个时刻完整的文件系统。页面崩溃时会丢失最后一次落盘之后的修改，但不会损坏文件系统。v1 不需要日志。

## 7. JsFs 和 Vfs 的接口

### 7.1 JsFs

JsFs 不检查权限，也没有文件描述符。

```ts
// src/fs/jsfs.ts
export class JsFs {
  static mount(cache: BlockCache): Promise<JsFs | 'unformatted'>;
  static format(cache: BlockCache, blockCount: number): Promise<JsFs>;

  stat(path: string): Promise<Stat>;
  readdir(path: string): Promise<DirEntry[]>;
  openFile(path: string, mode: { create: boolean; truncate: boolean }): Promise<{ ino: number; created: boolean }>;
  read(ino: number, position: number, length: number): Promise<Uint8Array>;
  write(ino: number, position: number | 'end', data: Uint8Array): Promise<number>;
  mkdir(path: string): Promise<void>;
  unlink(path: string, isBusy: (ino: number) => boolean): Promise<void>;
  rmdir(path: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  statfs(): Promise<StatFs>;
  sync(): Promise<void>;

  // 供监视面板使用，同步返回内存里的数据
  layout(): Layout;
  bitmap(): Uint8Array;     // 块位图的副本
}

export type Layout = {
  blockCount: number;
  bitmapStart: number; bitmapBlocks: number;
  inodeTableStart: number; inodeTableBlocks: number;
  dataStart: number;
};
```

`openFile` 在目标是目录时抛出 `EISDIR`，在目标不存在并且 `create` 为 `false` 时抛出 `ENOENT`。

### 7.2 Vfs

Vfs 给每个进程提供文件描述符，并检查权限。系统调用处理函数和外壳都通过它访问文件。

```ts
// src/kernel/vfs.ts
type Ctx = Process | null;    // null 表示内核或外壳，不检查权限

export interface Vfs {
  open(ctx: Process, path: string, flags: 'r' | 'r+' | 'w' | 'a'): Promise<number>;
  read(ctx: Process, fd: number, length: number, position?: number): Promise<Uint8Array>;
  write(ctx: Process, fd: number, data: Uint8Array, position?: number): Promise<number>;
  close(ctx: Process, fd: number): Promise<void>;
  closeAll(ctx: Process): Promise<void>;

  stat(ctx: Ctx, path: string): Promise<Stat>;
  readdir(ctx: Ctx, path: string): Promise<DirEntry[]>;
  mkdir(ctx: Ctx, path: string): Promise<void>;
  unlink(ctx: Ctx, path: string): Promise<void>;
  rmdir(ctx: Ctx, path: string): Promise<void>;
  rename(ctx: Ctx, from: string, to: string): Promise<void>;
  watch(ctx: Process, path: string): Promise<void>;
  unwatch(ctx: Process, path: string): void;
  statfs(): Promise<StatFs>;
  sync(): Promise<void>;

  // 供内核和外壳使用，不经过文件描述符，不检查权限
  readFile(path: string): Promise<Uint8Array>;
  writeFile(path: string, data: Uint8Array): Promise<void>;
  exists(path: string): Promise<boolean>;
}
```

文件描述符的记录：

```ts
type OpenFile = {
  ino: number;
  path: string;        // 打开时规范化后的路径，用于通知和显示
  readable: boolean;
  writable: boolean;
  append: boolean;
  offset: number;
  written: boolean;    // 是否写入过
};
```

规则：

- 文件描述符从 3 开始，取当前未使用的最小值。每个进程最多 64 个。
- Vfs 维护一个 `Map<ino, number>`，记录每个索引节点被打开的次数，用来实现 `unlink` 的 `EBUSY`。
- `open` 的 `w` 对应 `openFile(path, { create: true, truncate: true })`，`a` 对应 `{ create: true, truncate: false }`，`r` 和 `r+` 对应 `{ create: false, truncate: false }`。
- `close` 在文件描述符可写时调用 `sync`，然后通知上级目录的订阅者。
- 会通知订阅者的操作：`open` 创建了新文件、`close`（可写）、`mkdir`、`unlink`、`rmdir`、`rename`（新旧两个上级目录）、`writeFile`。通知的方式是向订阅了该目录的每个进程发 `fs.change` 事件。

## 8. 初始内容

格式化时创建：

```
/apps
/home
/home/文档
/home/文档/欢迎.txt
/home/图片
/system
/tmp
```

`欢迎.txt` 的内容：

```
欢迎使用 JS Anything。

这是一个运行在浏览器里的模拟操作系统。
你正在看的这个文件保存在一块虚拟磁盘上，磁盘的数据存在浏览器里。

试一试：
- 修改这段文字并保存，观察监视面板里的磁盘块。
- 打开“画图”画一张图，保存到“图片”目录。
- 在监视面板里打开慢速模式，再保存一次文件。
```

v1 不自动清理 `/tmp`。

## 9. 应用镜像的安装

### 9.1 构建产物

构建脚本把每个应用输出到站点的静态目录：

```
public/images/index.json
public/images/files/manifest.json
public/images/files/main.js
public/images/files/style.css
public/images/files/icon.svg
public/images/textedit/...
public/images/paint/...
```

`index.json` 的格式：

```json
{
  "images": [
    { "id": "files", "hash": "3f9a1c0b7d2e4a68" },
    { "id": "paint", "hash": "a81b22c94e07f315" },
    { "id": "textedit", "hash": "0c5d9e7712ab43f0" }
  ]
}
```

`hash` 是把 `manifest.json`、`main.js`、`style.css`、`icon.svg` 的内容按这个顺序连接后计算 SHA-256，取十六进制的前 16 个字符。构建脚本见 [plan.md](plan.md)。

### 9.2 安装

启动时的 `images.install` 步骤：

1. 用 `fetch` 读取 `/images/index.json`。读取失败时跳过整个步骤，使用磁盘上已有的镜像。
2. 读磁盘上的 `/system/images.json`，格式是 `{ "<id>": "<hash>" }`。文件不存在时当作空对象。
3. 对 `index.json` 里的每个镜像，`hash` 和记录不一致时：读取四个文件，创建 `/apps/<id>`（已存在时跳过），把四个文件写进去。
4. 有镜像被安装时，写回 `/system/images.json`，落盘，清除镜像来源的缓存。

开发时修改应用后重新构建镜像，`hash` 会变化，刷新页面就会重新安装。

## 10. 系统设置

外壳把设置存在 `/system/settings.json`：

```json
{
  "version": 1,
  "dock": ["files", "textedit", "paint"],
  "windows": {
    "textedit": { "x": 120, "y": 80, "width": 640, "height": 480 }
  },
  "inspectorVisible": true
}
```

| 字段 | 说明 |
|---|---|
| `dock` | 固定在 Dock 上的应用，按显示顺序 |
| `windows` | 每个应用上一次关闭窗口时的位置和大小 |
| `inspectorVisible` | 非全屏时是否显示监视面板 |

文件不存在、不是合法的 JSON、或者 `version` 不是 1 时，使用默认值，不报错。默认值是上面的例子去掉 `windows` 里的内容。设置变化后延迟 1000 毫秒写入，期间的多次变化合并成一次写入。

## 11. 一致性检查

实现一个 `fsck(cache): Promise<string[]>` 函数，放在 `src/fs/fsck.ts`，返回发现的问题列表。它用于测试，不在正式运行时调用。检查内容：

1. 超级块的字段合法。
2. 从根目录出发遍历所有目录，收集被引用的索引节点和块。
3. 每个被引用的索引节点类型不为 0，并且只被一个目录项引用。
4. 每个类型不为 0 的索引节点都能从根目录到达。
5. 每个数据块和间接块只被引用一次，并且块号在数据区范围内。
6. 位图里标记为已使用的块，正好是元数据区的块加上所有被引用的块。
7. 每个目录的大小是 256 的倍数。
