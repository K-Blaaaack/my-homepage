/**
 * main.js —— 唯一入口（~1.5KB）。
 *
 * 装配四层架构 + 开屏真实测速：
 *   core/data.js      数据层（含 prepareLine 开屏线路优选 + meta 单次拉取）
 *   core/router.js    路由层（URL ↔ 状态单向映射）
 *   core/content.js   正文层（按 hash 的 Cache Storage 缓存，按需加载）
 *   shell/app.js      壳视图投影层（按需分包）
 *   shell/loader.js   开屏层（测速节拍驱动，测完线路才揭开）
 */

import { createDataLayer } from '../core/data.js';
import { createRouter } from '../core/router.js';
import { detectPlatform } from './platform.js';

const doc = document;
const win = window;
const platform = detectPlatform(win);
const dataLayer = createDataLayer({ doc, win });
const router = createRouter({ win });

win.__kb = { dataLayer, router, platform };

import('../shell/app.js').then(({ startApp }) => {
  startApp({ doc, win, dataLayer, router });
}).catch((err) => {
  console.error('[kb] 壳视图加载失败，回退为静态页面', err);
  doc.documentElement.classList.remove('js');
  doc.documentElement.classList.add('no-js');
});

import('../shell/loader.js').then(({ runLoader }) => {
  runLoader({ doc, win, dataLayer });
}).catch(() => {
  const l = doc.getElementById('loader');
  if (l) l.style.display = 'none';
  const mw = doc.getElementById('mainWrap');
  if (mw) mw.style.opacity = '1';
});
