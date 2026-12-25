/** 统一 404 与标签页外壳：完整顶栏 + 指纹资源 + 轻量壳入口 */
import { esc } from '../../build/html.mjs';
import { CONTENT_BASE, CONTENT_FALLBACK, BUILD_AT, dayPath, buildSourcesConfig } from '../../build/config.mjs';
import { cssLink } from './head/css.mjs';
import { jsScripts, modulePreloads } from './head/js.mjs';

const arrow = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 6h10M7 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>';

function taxonomyShell({ title, heading, tagSlug, posts = [], metaTags = [] }) {
  const tagsHtml = metaTags.map((t) =>
    `<a class="arch-tag${t.slug === tagSlug ? ' on' : ''}" href="${esc(t.url)}" data-tag-url="${esc(t.url)}">${esc(t.name)} <span class="tag-n">${t.count}</span></a>`
  ).join('');
  const isAll = !tagSlug;
  const rows = isAll ? '' : posts.map((p, i) =>
    `<a class="pl-row" href="${esc(p.url)}"><span class="pl-no">${String(i + 1).padStart(2, '0')}</span><span class="pl-date">${dayPath(p.date)}</span><span class="pl-main"><b>${esc(p.title)}</b><span>${esc(p.summaryText || '')}</span></span><span class="pl-cat">${esc(p.tags && p.tags[0] || '文章')}</span><span class="pl-read">${p.readingMinutes || 1}M</span></a>`
  ).join('');

  return `<section class="sec archive-sec">
  <div class="arch-head">
    <div>
      <p class="arch-crumb">// ${isAll ? 'INDEX / TAGS' : 'TAGS / ' + esc(heading)}</p>
      <h1 class="arch-title">${isAll ? '标签索引' : esc(heading || title)}</h1>
      <p class="arch-sub">${isAll ? `共 ${metaTags.length} 个标签 · 点击标签筛选相关文章` : `共 ${posts.length} 篇相关文章 · 点标题直接阅读`}</p>
    </div>
    <a href="/posts/" class="mini-btn">全部文章 →</a>
  </div>
  <div class="mod">
    <header class="mod-hd">${isAll ? '全部标签' : '标签文章'}<span class="mh-r">${isAll ? metaTags.length + ' TAGS' : posts.length + ' 篇'}</span></header>
    <div class="arch-tags">${tagsHtml}</div>
    ${isAll ? '' : `<div class="arch-rows">${rows}</div>`}
  </div>
</section>`;
}

export function errorShell(props) {
  const { lang, title, metaCount, assets, dataPage, sourcesConfig } = props;
  const is404 = dataPage === '404';

  const inner = is404
    ? `<section class="nf-screen" aria-label="404 页面不存在">
  <div class="nf-terrain" aria-hidden="true"><img src="/img/contour.svg" alt=""></div>
  <div class="nf-cross-h" aria-hidden="true"></div>

  <div class="nf-topline">
    <span class="nf-code-pill">ERR · 404</span>
    <span class="nf-route mono" id="nfRoute">// K-BLACK.TOP</span>
  </div>

  <div class="nf-main">
    <div class="nf-hero">
      <div class="nf-bignum-row">
        <div class="nf-bignum">404</div>
        <div class="nf-cn-title">页面不存在</div>
      </div>
      <p class="nf-desc">这条路径没有对应的页面，可能已被移动或地址输错了。</p>
      <div class="nf-cta-row">
        <a href="/" class="nf-btn-primary">返回首页 ${arrow}</a>
        <button type="button" class="nf-btn" data-open-search>搜索文章</button>
      </div>
      <p class="nf-tip">按 <kbd class="kbd">/</kbd> 快速搜索 · <a href="/posts/">浏览文章库 →</a></p>
    </div>
  </div>

  <aside class="nf-spec" aria-label="状态信息">
    <div class="nf-spec-hd">状态图签 <span>HTTP 404</span></div>
    <div class="nf-spec-row"><span>结果</span><b>未找到页面</b></div>
    <div class="nf-spec-row"><span>时间</span><b class="mono" id="nfClock">--:--:--</b></div>
  </aside>

  <nav class="nf-footlinks" aria-label="快速入口">
    <a href="/posts/">全部文章 →</a>
    <a href="/#workshop">技术栈矩阵 →</a>
    <a href="/#profile">关于 →</a>
  </nav>
  <div id="remoteArticle" hidden data-slug=""></div>
</section>`
    : taxonomyShell({ ...props, heading: props.heading || props.title, posts: props.posts || [], metaTags: props.metaTags || [] });

  const header = `<header class="nav">
  <div class="nav-in">
    <a class="nav-brand" href="/" aria-label="K-Black的小破站 首页"><img class="nav-logo-img" src="/img/logo-wide.svg" alt="K-Black的小破站" width="2048" height="617"></a>
    <nav class="nav-links" aria-label="主导航"><a href="/">INDEX 首页</a><a href="/posts/">POSTS 文章</a><a href="/stack/">STACK 技术栈</a><a href="/#profile">ABOUT 关于</a></nav>
    <div class="nav-right"><button type="button" class="nav-tool-btn" data-open-search aria-label="搜索">搜索</button><button type="button" class="nav-tool-btn" data-theme-toggle aria-pressed="false" aria-label="切换主题"><span class="nav-theme-label">AUTO</span></button><a class="nav-action" href="/posts/">文章 →</a></div>
  </div>
</header>`;

  return `<!DOCTYPE html>
<html lang="${esc(lang)}" class="no-js" data-theme="light" data-page="${esc(dataPage)}" data-content-base="${esc(CONTENT_BASE)}" data-content-fallback="${esc(CONTENT_FALLBACK)}">
<head>
<meta charset="UTF-8">
<meta name="kb:meta-count" content="${Number(metaCount) || 0}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#ffffff">
<meta name="kb:build-at" content="${esc(BUILD_AT)}">
<script id="kb-sources" type="application/json">${JSON.stringify(sourcesConfig || {}).replace(/</g, "\\u003c")}</script>
<title>${esc(title)}</title>
${is404 ? '<meta name="robots" content="noindex, follow">' : ''}
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="preconnect" href="https://raw.githubusercontent.com" crossorigin>
${assets ? modulePreloads({ assets }) : ''}
${assets ? cssLink({ assets }) : ''}<link rel="stylesheet" href="${esc((assets && assets.shellCss) || '/css/shell.css')}">
<script>try{var m=localStorage.getItem("kb-theme");if(m==="dark"||(m!=="light"&&matchMedia("(prefers-color-scheme:dark)").matches))document.documentElement.dataset.theme="dark";document.documentElement.dataset.themeMode=m==="light"||m==="dark"?m:"auto"}catch(e){}document.documentElement.classList.remove("no-js");document.documentElement.classList.add("js");</script>
</head>
<body>
<div class="main-wrap" style="opacity:1">${header}<main id="main"><div id="pageView">${inner}</div></main></div>
${assets ? jsScripts({ site: { base: 'https://k-black.top/', title: 'K-BLACK' }, assets }) : ''}
</body>
</html>
`;
}
