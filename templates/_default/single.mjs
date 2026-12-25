/** 独立页面（info / wip 等）：统一模块头与卡片排版 */
import { esc } from '../../build/html.mjs';

export function pageMain({ page, html }) {
  return `<div class="sec page-shell-sec">
  <div class="arch-head">
    <div>
      <p class="arch-crumb">// PAGE / ${esc(page.slug || page.tag || 'INFO').toUpperCase()}</p>
      <h1 class="arch-title">${esc(page.title)}</h1>
    </div>
    <a href="/" class="mini-btn">← 返回首页</a>
  </div>
  <div class="mod page-shell-mod">
    <header class="mod-hd">${esc(page.tag || 'PAGE')}<span class="mh-r">${esc(page.title)}</span></header>
    <div class="page-content mod-bd">${html}</div>
  </div>
</div>`;
}
