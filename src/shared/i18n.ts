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
