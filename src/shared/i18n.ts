/** UI language. The shell and apps read it from settings / the container document. */
export type Language = 'zh' | 'en';

export const LANGUAGES: readonly Language[] = ['zh', 'en'];

export const isLanguage = (value: unknown): value is Language => value === 'zh' || value === 'en';

const DICT: Record<string, [string, string]> = {
  'app.desktop': ['桌面', 'Desktop'],
  'menubar.inspector': ['监视', 'Monitor'],
  'menubar.inspectorTitle': ['显示或隐藏监视面板', 'Show or hide the inspector'],
  'menubar.fullscreen': ['全屏', 'Full screen'],
  'menubar.exitFullscreen': ['退出全屏', 'Exit full screen'],
  'menubar.about': ['关于 JS Anything', 'About JS Anything'],
  'menubar.light': ['浅色外观', 'Light appearance'],
  'menubar.dark': ['深色外观', 'Dark appearance'],
  'menubar.system': ['跟随系统外观', 'Follow system appearance'],
  'menubar.lock': ['锁定屏幕', 'Lock screen'],
  'menubar.reload': ['重新启动', 'Restart'],
  'menubar.reinstall': ['重装系统…', 'Reinstall system…'],
  'dock.hint': ['点击图标启动应用', 'Click an icon to launch an app'],
  'dock.hintOpen': ['点击图标启动或切换应用', 'Click an icon to launch or switch apps'],
  'boot.starting': ['正在启动', 'Starting'],
  'about.version': ['版本 0.1.0', 'Version 0.1.0'],
  'about.message': ['一个运行在浏览器里的模拟操作系统。', 'A simulated operating system that runs in your browser.'],
  'about.ok': ['好', 'OK'],
  'lock.unlock': ['解锁', 'Unlock'],
  'lock.noPassword': ['无需密码 · 点击空白处或按回车', 'No password · click or press Enter'],
  'lock.pin': ['4 位 PIN', '4-digit PIN'],
  'lock.pinHint': ['输入 4 位 PIN 后按回车', 'Enter your 4-digit PIN and press Enter'],
  'lock.pinWrong': ['PIN 不正确', 'Wrong PIN'],
  'lock.user': ['JS Anything', 'JS Anything'],
  'agent.title': ['智能体', 'Agent'],
  'agent.modelSource': ['模型来源', 'Model source'],
  'agent.endpoint': ['端点', 'Endpoint'],
  'agent.model': ['模型', 'Model'],
  'agent.apiKey': ['密钥', 'API key'],
  'agent.save': ['保存', 'Save'],
  'agent.test': ['网络自检', 'Test network'],
  'agent.bridgeTest': ['网络桥自检', 'Test fetch bridge'],
  'agent.settings': ['模型设置', 'Model settings'],
  'agent.hideSettings': ['收起设置', 'Hide settings'],
  'agent.showChat': ['图形界面', 'Chat view'],
  'agent.showTui': ['TUI', 'TUI'],
  'agent.selfTest': ['工具自检', 'Test tools'],
  'agent.send': ['发送', 'Send'],
  'agent.placeholder': ['给智能体一个任务，Enter 发送，Shift+Enter 换行', 'Give the agent a task; Enter sends, Shift+Enter for a new line'],
  'agent.tuiPlaceholder': ['任务或 /命令', 'task or /command'],
  'agent.idle': ['空闲', 'idle'],
  'agent.running': ['运行中', 'running'],
  'agent.empty': [
    '默认是“本地演示模型”，输入“写个文件”“读 欢迎.txt”“列目录”即可看到真实的系统调用。切换到 OpenAI 兼容并保存密钥后就是真模型驱动。',
    'The default is the local demo model. Try “write a file”, “read 欢迎.txt” or “list the directory” to see real syscalls. Pick a real provider and save a key for a real model.',
  ],
  'agent.help': [
    '/help            显示命令\n/model <名字>     切换模型\n/provider <名字>  切换模型来源（mock|pi|pi-deepseek|pi-openai|openai）\n/tools           列出工具\n/clear           清空对话\n/new             新会话\n/sessions        列出会话\n/resume [id]     恢复最近（或指定）会话\n/chat            切回图形界面',
    '/help            show commands\n/model <name>     switch model\n/provider <name>  switch provider (mock|pi|pi-deepseek|pi-openai|openai)\n/tools           list tools\n/clear           clear the transcript\n/new             new session\n/sessions        list sessions\n/resume [id]     resume the latest (or a given) session\n/chat            switch to the chat view',
  ],
  'agent.unknownCommand': ['未知命令', 'Unknown command'],
  'agent.tryHelp': ['试试 /help', 'try /help'],
  'agent.toolsHint': ['可以试试', 'try'],
  'agent.currentModel': ['当前模型', 'Current model'],
  'agent.switchedModel': ['模型已切换为', 'Model switched to'],
  'agent.currentProvider': ['当前来源', 'Current provider'],
  'agent.switchedProvider': ['模型来源已切换为', 'Provider switched to'],
  'agent.cleared': ['对话已清空', 'Transcript cleared'],
  'agent.newSession': ['已开始新会话', 'Started a new session'],
  'agent.noSessions': ['还没有保存的会话', 'No saved sessions yet'],
  'agent.noSessionsToResume': ['没有可恢复的会话', 'No session to resume'],
  'agent.resumed': ['已恢复会话', 'Resumed session'],
  'agent.tuiHint': ['Pi agent TUI · 输入任务，/help 查看命令', 'Pi agent TUI · type a task, /help for commands'],
  'agent.statusModel': ['模型', 'model'],
  'agent.ctrlL': ['Ctrl+L 清屏 · /help 命令', 'Ctrl+L clears · /help for commands'],
  'agent.mockHint': ['本地演示模型', 'local demo model'],
  'agent.providerMock': ['本地演示模型', 'Local demo model'],
  'agent.providerPi': ['Pi（pi-ai faux）', 'Pi (pi-ai faux)'],
  'agent.providerOpenai': ['Pi（pi-ai OpenAI，需密钥）', 'Pi (pi-ai OpenAI, key required)'],
  'agent.providerDeepseek': ['Pi（pi-ai DeepSeek，需密钥）', 'Pi (pi-ai DeepSeek, key required)'],
  'agent.providerCompat': ['OpenAI 兼容（内置循环）', 'OpenAI compatible (built-in loop)'],
  'agent.keyWarning': ['密钥明文保存，仅适合本机演示', 'Key is stored in plain text; local demo only'],
  'agent.session': ['会话', 'session'],
  'dialog.save': ['存储', 'Save'],
  'dialog.open': ['打开', 'Open'],
  'dialog.cancel': ['取消', 'Cancel'],
  'dialog.newFolder': ['新建文件夹', 'New folder'],
  'dialog.saveAs': ['存储为：', 'Save as:'],
  'dialog.errorOpenFolder': ['无法打开这个文件夹', 'Cannot open this folder'],
  'dialog.errorRead': ['读取失败', 'Failed to read'],
  'dialog.errorNewFolder': ['新建文件夹失败', 'Could not create the folder'],
  'dialog.fileName': ['文件名', 'File name'],
  'dialog.folderName': ['文件夹名', 'Folder name'],
  'dialog.create': ['新建', 'Create'],
  'dialog.home': ['个人', 'Home'],
  'dialog.documents': ['文档', 'Documents'],
  'dialog.pictures': ['图片', 'Pictures'],
  'dialog.disk': ['磁盘', 'Disk'],
  'dialog.untitled': ['未命名', 'Untitled'],
  'dialog.needName': ['请输入文件名', 'Enter a file name'],
  'dialog.folderExists': ['已有同名的文件夹', 'A folder with that name already exists'],
  'dialog.untitledFolder': ['未命名文件夹', 'Untitled folder'],
  'dialog.name': ['名称', 'Name'],
  'dialog.modified': ['修改日期', 'Modified'],
  'dialog.size': ['大小', 'Size'],
  'dialog.emptyFolder': ['这个文件夹是空的', 'This folder is empty'],
  'dialog.replaceQuestion': ['已存在。要替换吗？', 'already exists. Replace it?'],
  'dialog.replace': ['替换', 'Replace'],
  'dialog.up': ['上一级', 'Up'],
};

export const tr = (language: Language, key: string): string => {
  const entry = DICT[key];
  if (!entry) return key;
  return language === 'en' ? entry[1] : entry[0];
};

/** Read the language the container loader stamped on <html>. */
export const documentLanguage = (): Language => {
  if (typeof document === 'undefined') return 'zh';
  const value = document.documentElement.dataset['lang'];
  return isLanguage(value) ? value : 'zh';
};
