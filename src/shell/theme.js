/**
 * theme.js —— 主题控制器（三态：auto 跟随系统 / light 亮色 / dark 暗色）
 *
 * 默认 auto（跟随系统）：
 *  - localStorage('kb-theme') 未设置或为非法值时视为 'auto'；
 *  - auto 模式下通过 matchMedia('(prefers-color-scheme: dark)') 实时跟随系统亮暗切换；
 *  - light / dark 模式强制锁定对应主题，刷新后记忆保留；
 *  - 顶栏按钮循环顺序：auto → light → dark → auto，按钮显示当前所处模式（AUTO / LIGHT / DARK）。
 */

export const THEME_STORAGE_KEY = 'kb-theme';
const MODES = ['auto', 'light', 'dark'];

export function readThemeMode(win = window) {
  try {
    const saved = win.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved;
  } catch { /* 隐私模式 */ }
  return 'auto';
}

export function resolveIsDark(mode, win = window) {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return !!(win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function createThemeController({ doc = document, win = window } = {}) {
  let mode = readThemeMode(win);
  const mq = win.matchMedia ? win.matchMedia('(prefers-color-scheme: dark)') : null;

  function apply() {
    const isDark = resolveIsDark(mode, win);
    const root = doc.documentElement;
    root.dataset.theme = isDark ? 'dark' : 'light';
    root.dataset.themeMode = mode;
    root.style.colorScheme = mode === 'auto' ? 'light dark' : mode;

    const label = mode === 'auto' ? 'AUTO' : mode.toUpperCase();
    const hint = mode === 'auto'
      ? `当前跟随系统（${isDark ? '暗色' : '亮色'}），点击切换为亮色模式`
      : mode === 'light' ? '当前亮色模式，点击切换为暗色模式' : '当前暗色模式，点击切换为跟随系统';

    doc.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
      btn.dataset.themeState = mode;
      const l = btn.querySelector('.nav-theme-label');
      if (l) l.textContent = label;
      else btn.textContent = label;
      btn.setAttribute('title', hint);
      btn.setAttribute('aria-label', hint);
      btn.setAttribute('aria-pressed', String(isDark));
    });

    const metaTheme = doc.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isDark ? 'rgb(20, 20, 20)' : 'rgb(255, 255, 255)');
  }

  function set(next, persist = true) {
    if (!MODES.includes(next)) return;
    mode = next;
    if (persist) {
      try { win.localStorage.setItem(THEME_STORAGE_KEY, mode); } catch { /* 忽略 */ }
    }
    apply();
  }

  function cycle() {
    const idx = MODES.indexOf(mode);
    set(MODES[(idx + 1) % MODES.length], true);
  }

  // 系统主题变化时，仅在跟随系统模式下自动跟随
  const onMediaChange = () => {
    if (mode === 'auto') apply();
  };
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onMediaChange);
    else if (mq.addListener) mq.addListener(onMediaChange);
  }

  // 同源多标签页同步主题选择
  win.addEventListener('storage', (e) => {
    if (e.key === THEME_STORAGE_KEY) {
      mode = readThemeMode(win);
      apply();
    }
  });

  apply();
  return { getMode: () => mode, set, cycle, apply };
}
