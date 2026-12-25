/** 首屏：整屏工程图纸大留白（等高线地形 + 轴网刻度 + 大字标题，无几何线稿） */
import { esc } from '../../build/html.mjs';
import { loadSite } from '../../build/config.mjs';

function initialUptime() {
  try {
    const t0 = new Date(loadSite().startTime).getTime();
    const sec = Math.max(0, Math.floor((Date.now() - t0) / 1000));
    const d = Math.floor(sec / 86400);
    const h = String(Math.floor((sec % 86400) / 3600)).padStart(2, '0');
    return `${d}D ${h}h`;
  } catch { return '390D'; }
}

export function heroPartial({ hero }) {
  return `<section class="hero" id="top">
<div class="hero-terrain" aria-hidden="true"><img src="/img/contour.svg" alt=""></div>
<div class="hero-map-frame" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
<div class="hero-content"><div class="title-plate">
<div class="hero-eyebrow"><span class="ey-rule"></span>${esc(hero.prefix || 'PERSONAL PAGE://')}</div>
<h1 class="hero-title">${esc(hero.title || 'K-BLACK')}</h1>
<p class="hero-sub">自有构建内核，运行时拉取内容。</p>
<div class="hero-cta-row"><a href="#dispatch" class="hero-cta">${esc(hero.cta || 'READ MORE')} →</a><button type="button" class="btn-ghost" data-open-search>检索 /</button></div>
</div></div>
<div class="hero-dock">
<span class="dock-left"><strong>INDEX 00</strong> ${esc(hero.scroll || 'SCROLL')} ↓</span>
<div class="dock-mid"><span>运行 <b id="dockUptime">${esc(initialUptime())}</b></span></div>
<div class="dock-actions"><button type="button" class="dock-btn" data-act="posts">文章库</button><a class="dock-btn primary" href="#dispatch">向下 ↓</a></div>
</div>
</section>`;
}
