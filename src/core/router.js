/**
 * router.js —— 路由层：只做 URL ↔ 路由状态的双向映射，绝不直接改 DOM。
 *
 * 设计原则（消除历史回环与状态打架）：
 *  - 程序内跳转走 navigate(to, { replace })：先 pushState/replaceState，再发布新的 route 状态；
 *  - 浏览器后退/前进/手动改 hash 走 popstate/hashchange：从 location 反解 route 并发布（不再写 history）；
 *  - 因为 pushState 不会触发 popstate，天然不存在回环。
 *
 * 支持的路由形态：
 *  - '/'                        → { name: 'home', section: '' }
 *  - '/#dispatch' / '/#workshop'→ { name: 'home', section: 'dispatch'|'workshop' }
 *  - '/#profile'                → { name: 'about' }
 *  - '/posts/'                  → { name: 'posts' }
 *  - '/posts/<slug>/'           → { name: 'article', slug }
 */

import { createEmitter } from './emitter.mjs';

export function parseLocation(loc) {
  const path = loc.pathname || '/';
  const hash = loc.hash || '';
  const m = /^\/posts\/([^/]+)\/?$/.exec(path);
  if (m) {
    try { return { name: 'article', slug: decodeURIComponent(m[1]) }; } catch { return { name: 'article', slug: m[1] }; }
  }
  if (path === '/posts' || path === '/posts/') return { name: 'posts' };
  if (path === '/stack' || path === '/stack/') return { name: 'stack' };
  if (hash === '#profile' || hash === '#about') return { name: 'about' };
  if (hash && hash.length > 1) {
    const id = hash.slice(1);
    if (!id.startsWith('#')) return { name: 'home', section: id };
  }
  if (path !== '/' && path !== '/index.html') return { name: 'other', pathname: path };
  return { name: 'home', section: '' };
}

export function buildUrl(route) {
  switch (route.name) {
    case 'article': return `/posts/${encodeURIComponent(route.slug)}/`;
    case 'posts': return '/posts/';
    case 'stack': return '/stack/';
    case 'about': return '/#profile';
    default: return route.section ? `/#${route.section}` : '/';
  }
}

export function createRouter({ win = window } = {}) {
  const store = createEmitter(parseLocation(win.location));
  let applyingFromBrowser = false;

  function onBrowserNav() {
    if (applyingFromBrowser) return;
    store.set(parseLocation(win.location));
  }
  win.addEventListener('popstate', onBrowserNav);
  win.addEventListener('hashchange', onBrowserNav);

  function navigate(route, { replace = false, scroll = true } = {}) {
    const url = buildUrl(route);
    const current = win.location.pathname + win.location.hash;
    applyingFromBrowser = true;
    try {
      if (url !== current) {
        if (replace) win.history.replaceState({ kb: true }, '', url);
        else win.history.pushState({ kb: true }, '', url);
      }
      store.set(route);
    } finally {
      applyingFromBrowser = false;
    }
    return url;
  }

  return { get: store.get, subscribe: store.subscribe, navigate };
}
