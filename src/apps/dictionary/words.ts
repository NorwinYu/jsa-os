export interface Entry {
  en: string;
  zh: string;
  pos: 'n.' | 'v.' | 'adj.' | 'adv.' | 'prep.';
  example: string;
}

export const WORDS: Entry[] = [
  { en: 'algorithm', zh: '算法', pos: 'n.', example: 'a sorting algorithm' },
  { en: 'buffer', zh: '缓冲区', pos: 'n.', example: 'the input buffer is full' },
  { en: 'compile', zh: '编译', pos: 'v.', example: 'compile the source into a binary' },
  { en: 'concurrent', zh: '并发的', pos: 'adj.', example: 'concurrent requests' },
  { en: 'cursor', zh: '光标', pos: 'n.', example: 'move the cursor to the end' },
  { en: 'daemon', zh: '守护进程', pos: 'n.', example: 'the print daemon' },
  { en: 'debug', zh: '调试', pos: 'v.', example: 'debug the kernel' },
  { en: 'directory', zh: '目录', pos: 'n.', example: 'change to another directory' },
  { en: 'dispatch', zh: '分派', pos: 'v.', example: 'dispatch a system call' },
  { en: 'encrypt', zh: '加密', pos: 'v.', example: 'encrypt the disk' },
  { en: 'file system', zh: '文件系统', pos: 'n.', example: 'mount a file system' },
  { en: 'firmware', zh: '固件', pos: 'n.', example: 'update the firmware' },
  { en: 'handle', zh: '句柄', pos: 'n.', example: 'an open file handle' },
  { en: 'interrupt', zh: '中断', pos: 'n.', example: 'a keyboard interrupt' },
  { en: 'kernel', zh: '内核', pos: 'n.', example: 'the kernel schedules processes' },
  { en: 'latency', zh: '延迟', pos: 'n.', example: 'low latency audio' },
  { en: 'memory', zh: '内存', pos: 'n.', example: 'allocate memory' },
  { en: 'mount', zh: '挂载', pos: 'v.', example: 'mount the disk image' },
  { en: 'namespace', zh: '命名空间', pos: 'n.', example: 'a separate namespace' },
  { en: 'packet', zh: '数据包', pos: 'n.', example: 'drop a packet' },
  { en: 'permission', zh: '权限', pos: 'n.', example: 'read permission' },
  { en: 'pipeline', zh: '流水线', pos: 'n.', example: 'a build pipeline' },
  { en: 'process', zh: '进程', pos: 'n.', example: 'kill the process' },
  { en: 'protocol', zh: '协议', pos: 'n.', example: 'a message protocol' },
  { en: 'queue', zh: '队列', pos: 'n.', example: 'a job queue' },
  { en: 'render', zh: '渲染', pos: 'v.', example: 'render the window' },
  { en: 'resolve', zh: '解析', pos: 'v.', example: 'resolve the path' },
  { en: 'sandbox', zh: '沙箱', pos: 'n.', example: 'run the app in a sandbox' },
  { en: 'schedule', zh: '调度', pos: 'v.', example: 'schedule the next task' },
  { en: 'snapshot', zh: '快照', pos: 'n.', example: 'take a disk snapshot' },
  { en: 'stream', zh: '流', pos: 'n.', example: 'a byte stream' },
  { en: 'syntax', zh: '语法', pos: 'n.', example: 'syntax highlighting' },
  { en: 'thread', zh: '线程', pos: 'n.', example: 'a worker thread' },
  { en: 'timeout', zh: '超时', pos: 'n.', example: 'the request timed out' },
  { en: 'token', zh: '令牌', pos: 'n.', example: 'an access token' },
  { en: 'transaction', zh: '事务', pos: 'n.', example: 'commit the transaction' },
  { en: 'virtual', zh: '虚拟的', pos: 'adj.', example: 'a virtual machine' },
  { en: 'window', zh: '窗口', pos: 'n.', example: 'resize the window' },
  { en: 'workspace', zh: '工作区', pos: 'n.', example: 'switch the workspace' },
  { en: 'yield', zh: '让出', pos: 'v.', example: 'yield to another process' },
];
