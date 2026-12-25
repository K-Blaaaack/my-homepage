/** /posts/ 独立文章档案页（与首页壳同一视觉体系） */
import { esc } from '../../build/html.mjs';
import { dayPath } from '../../build/config.mjs';

export function postsListMain({ posts }) {
  const rows = posts
    .map((post, i) => {
      const tag = (post.categories && post.categories[0]) || '文章';
      return `<li><a class="pl-row" href="${esc(post.url)}"><span class="pl-no">${String(i + 1).padStart(2, '0')}</span><span class="pl-date">${dayPath(post.date)}</span><span class="pl-main"><b>${esc(post.title)}</b><span>${esc(post.summaryText || '')}</span></span><span class="pl-cat">${esc(tag)}</span><span class="pl-read">${post.readingMinutes || 1} MIN</span></a></li>`;
    })
    .join('');

  return `<section class="sec archive-sec" id="archivePage">
<div class="arch-head">
  <div>
    <p class="arch-crumb">// INDEX / POSTS</p>
    <h1 class="arch-title">文章档案库</h1>
    <p class="arch-sub">全部 ${posts.length} 篇文章 · 点标题在本页阅读，Esc 或「返回列表」回到这里</p>
  </div>
  <div class="arch-acts">
    <a href="/" class="mini-btn">返回首页</a>
  </div>
</div>
<div class="mod">
  <header class="mod-hd">全部文章 <span class="mh-r" id="archCount">${posts.length} 篇</span></header>
  <div class="arch-bar">
    <div class="arch-search"><input id="archQ" type="search" placeholder="按标题 / 标签搜索文章…" aria-label="搜索文章"></div>
    <div class="arch-seg" role="group" aria-label="排序"><button type="button" aria-pressed="true" data-asort="date">日期</button><button type="button" aria-pressed="false" data-asort="read">时长</button></div>
  </div>
  <div class="arch-tags" id="archTags"></div>
  <ol class="arch-list" id="archList">${rows}</ol>
  <footer class="mod-ft"><span class="mf-note">ARTICLES · ${posts.length}</span><span class="mono">PAGE 01 / 01</span></footer>
</div>
</section>`;
}
