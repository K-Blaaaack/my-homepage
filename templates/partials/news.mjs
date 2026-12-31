/** 情报模块 */
import { esc } from '../../build/html.mjs';
import { dayPath } from '../../build/config.mjs';
import { postItemTemplate } from './remote-tpl.mjs';
import { secHd } from './sec-hd.mjs';

export function newsPartial({ home, news, posts }) {
  const copy = home.news || {};
  const limit = Number.isFinite(copy.latest_count) ? copy.latest_count : 5;
  const f = news && news.featured;
  const staticRows = posts.slice(0, limit).map((p) =>
    `<a class="r" href="${esc(p.url)}">${esc(p.title)}<b>${dayPath(p.date)}</b></a>`
  ).join('');
  const tabsHtml = (copy.tabs || []).map((t) => `<button class="tab${t.on ? ' on' : ''}" type="button" data-t="${esc(t.key)}">${esc(t.label)}</button>`).join('');
  return `<section class="sec" id="dispatch">${secHd('BULLETIN', '最新文章')}
${f ? `<div class="notice"><b class="tag-a">${esc(f.tag)}</b><span>${esc(f.title)}</span><span class="notice-d">${esc(f.date)}</span></div>` : ''}
<div class="mod"><header class="mod-hd">内容索引<span class="mh-r" id="newsCount"></span></header>
<div class="filter-bar"><div class="tabs">${tabsHtml}</div><div class="filter-r"><label class="mini-search"><input type="search" id="postFilter" aria-label="筛选列表" placeholder="筛选列表…"></label><div class="seg-mini"><button type="button" aria-pressed="true" data-sort="date">日期</button><button type="button" aria-pressed="false" data-sort="read">时长</button></div></div></div>
<div class="tag-filter-bar" id="tagBar" hidden><span></span><button type="button" id="tagClear" aria-label="清除标签筛选">×</button></div>
<div id="newsList">${staticRows}</div>
<footer class="mod-ft"><span class="mf-note" id="listNote"></span><a href="/posts/" class="more-posts">更多文章 →</a><div class="pager-caps"><button type="button" id="pgPrev" aria-label="上一页">‹</button><b id="pgNum">01</b><span id="pgTotal">01</span><button type="button" id="pgNext" aria-label="下一页">›</button></div></footer></div>
${postItemTemplate()}</section>`;
}
