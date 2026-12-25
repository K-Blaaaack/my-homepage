/** 顶栏 TopBar */
import { esc } from '../../build/html.mjs';

function links(site, activeKey) {
  return site.nav
    .map((item) => {
      const on = item.key === activeKey;
      return `<a href="${esc(item.href)}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`;
    })
    .join('');
}

export function navPartial({ site, activeKey = '' }) {
  return `<header class="nav">
  <div class="nav-in">
    <a class="nav-brand" href="/" aria-label="K-Black的小破站 首页"><img class="nav-logo-img" src="/img/logo-wide.svg" alt="K-Black的小破站" width="2048" height="617"></a>
    <nav class="nav-links" aria-label="主导航">${links(site, activeKey)}</nav>
    <div class="nav-right"><button type="button" class="nav-tool-btn" data-open-search aria-label="搜索">搜索</button><button type="button" class="nav-tool-btn" data-theme-toggle aria-pressed="false" aria-label="切换主题"><span class="nav-theme-label">AUTO</span></button><a class="nav-action" href="/posts/">文章 →</a><button class="burger" id="burger" type="button" aria-label="打开导航菜单" aria-expanded="false" aria-controls="mob"><i></i><i></i><i></i></button></div>
  </div>
</header>`;
}

export function mobPartial({ site, activeKey = '' }) {
  return `<div class="mob" id="mob"><div class="mob-ghost" aria-hidden="true">K-BLACK</div>${links(site, activeKey)}</div>`;
}
