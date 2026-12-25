/** 关于（档案与关于合并为一张完整整屏模块，上下排版，不重复技术栈） */
import { esc } from '../../build/html.mjs';
import { BUILD_AT } from '../../build/config.mjs';

function escInitRuntime() {
  try {
    const start = new Date('2025-11-29T10:11:45+08:00').getTime();
    return Math.max(0, Math.floor((Date.now() - start) / 86400000)) + 'D';
  } catch { return '390D'; }
}

export function profileAboutPartial({ profile, about, site }) {
  const p = profile || {};
  const a = about || {};
  const intro = (p.intro || []).map((l) => `<p>${esc(l)}</p>`).join('');
  const interest = (p.interests_tags || []).map((t) => esc(t)).join(' · ');
  const facts = (a.cards || []).map((c, i) => {
    const body = String(c.body || '').replaceAll('{email}', esc(site.email)).replaceAll('{github_source}', esc(site.githubSource));
    return `<div class="pa-kv"><b>${esc(c.title)}</b><div>${body}</div></div>`;
  }).join('');

  return `<section class="pa-screen" id="profile">
<div class="pa-wrap">
<header class="pa-hd"><span>关于</span><span class="mh-en">ABOUT</span><span class="mh-sp"></span><a href="#top" data-pa-top="1">↑ 回到首屏</a></header>
<div class="pa-body">
  <div class="pa-id">
    <div class="pa-id-l">
      <div class="pa-eyebrow">OPERATOR · K-BLACK</div>
      <h2 class="pa-name">[ K-Black ]</h2>
      <div class="pa-role"><b>ROLE</b><span>DEVELOPER</span></div>
    </div>
    <div class="pa-stats">
      <div><span>运行时长</span><b class="mono" id="paRuntime">${esc(escInitRuntime())}</b></div>
      <div><span>最近构建</span><b class="mono" id="paBuild">${esc(BUILD_AT.slice(0, 10))}</b></div>
    </div>
  </div>
  <div class="pa-intro">${intro}</div>
  <div class="pa-kv"><b>兴趣方向</b><div class="pa-tags-line">${interest}</div></div>
  <div class="pa-sep" role="separator"></div>
  <div class="pa-site">${facts}</div>
</div>
<footer class="pa-ft"><span>SECTION 03 · ABOUT</span><div><button type="button" class="dock-btn" data-open-search>搜索</button><a href="#dispatch" class="dock-btn">↑ 情报索引</a></div></footer>
</div>
</section>`;
}
