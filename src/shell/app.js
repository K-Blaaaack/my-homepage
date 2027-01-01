import { createDashboard } from './dashboard.js';
import { bindOutline } from './outline.js';
/**
 * app.js —— 壳层视图：只做 DOM 投影。
 *
 * 数据来自 dataLayer（清单 / 标签 / 技术栈 / 外链），正文来自 contentLayer（按 hash 缓存）。
 * 页面切换来自 router（URL 变化 → 路由状态 → 显示对应视图）。
 * 本文件之外没有任何脚本修改列表或文章 DOM。
 */

import { loadSourceConfig, buildAdapters } from '../core/sources.js';
import { loadArticleBody } from '../core/content.js';
import { createSearchView } from './search.js';
import { createThemeController } from './theme.js';

const $ = (s, r = document) => (r ? r.querySelector(s) : null);
const $$ = (s, r = document) => Array.from(r ? r.querySelectorAll(s) : []);
const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const GRP_HUES = ['var(--grp-1)', 'var(--grp-2)', 'var(--grp-3)', 'var(--grp-4)', 'var(--grp-5)', 'var(--grp-6)', 'var(--grp-7)'];
const BASE_TITLE = 'K-BLACK';

export function startApp({ doc = document, win = window, dataLayer, router } = {}) {
  if (win.__kbShellMounted) return;
  win.__kbShellMounted = true;
  doc.documentElement.dataset.shellUi = '1';

  const viewState = {
    cat: 'all',
    query: '',
    tag: '',
    sort: 'date',
    page: 1,
    pageSize: 7,
    stackGroup: 'all',
    stackSel: 0,
    stackExpanded: false,
    tagExpanded: false,
    activeSlug: '',
    fromRoute: { name: 'home', section: '' },
    lastHomeScroll: 0,
    lastNonArticleRoute: { name: 'home', section: '' },
  };

  let readerEl = null;
  let archiveEl = null;
  const arch = { q: '', tag: '', sort: 'date' };
  const localPrerenderCache = new Map(); // 当前页若是预渲染文章页，缓存它的正文供直开秒用
  const localPrerenderHashes = new Map();

  /* ───────────── 主题（auto 默认跟随系统） ───────────── */
  const themeCtl = createThemeController({ doc, win });

  const dashboard = createDashboard(doc);
  const refreshOutline = bindOutline(doc, win);

  /* ───────────── 时钟 ───────────── */
  const T_START = new Date('2025-11-29T10:11:45+08:00').getTime();
  const metaBuild = doc.querySelector('meta[name="kb:build-at"]')?.getAttribute('content');
  const T_BUILD = metaBuild ? new Date(metaBuild).getTime() : Date.now();
  const fmtDur = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 86400)}D ${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  };
  function tickClocks() {
    const now = Date.now();
    const du = $('#dockUptime');
    if (du && !du.dataset.live) { du.dataset.live = '1'; }
    if (du) du.textContent = fmtDur(now - T_START);
    const pr = $('#paRuntime');
    if (pr) pr.textContent = fmtDur(now - T_START);
    const pb = $('#paBuild');
    if (pb) pb.textContent = fmtDur(now - T_BUILD);
    const clock = $('#nfClock');
    if (clock) {
      const d = new Date();
      clock.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    }
  }
  tickClocks();
  win.setInterval(tickClocks, 1000);

  /* ───────────── 首页模块渲染 ───────────── */
  function buildFeedItems(state) {
    const posts = (state.articles || []).map((a) => ({
      kind: 'post', c: 'post', slug: a.slug, url: a.url, date: a.date, rawDate: a.rawDate,
      title: a.title, tags: a.tags || [], read: a.read || 1, label: a.label || '文章',
    }));
    const links = (state.links || []).map((l) => ({
      kind: 'link',
      c: 'site',
      url: l.url,
      date: l.icon || 'LINK',
      rawDate: '2000-01-01',
      title: `${l.name} - ${l.desc || ''}`,
      tags: [],
      read: 0,
      ext: !!l.external,
      label: l.icon || '站点',
    }));
    return posts.concat(links);
  }

  function mountWorkshopSkeleton() {
    const host = $('#workshopMods');
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = '1';
    host.innerHTML = `
      <div class="mod span-7">
        <header class="mod-hd"><span class="mh-t">技术栈矩阵</span><span class="mh-en">STACK MATRIX</span><span class="mh-sp"></span><a class="mh-a" href="/stack/" data-act="workshop">完整清单 →</a></header>
        <div class="chips-bar" id="stackGroups"></div>
        <div class="mod-bd"><div class="stack-layout"><div class="matrix" id="stackMatrix"></div>
          <aside class="detail" id="stackDetail">
            <div class="detail-k">SELECTED</div><div class="detail-title" id="sdTitle">点击矩阵项</div><div class="detail-sub" id="sdGroup">技术栈 · 分组详情</div>
            <div class="hair"></div>
            <div class="mini-row"><span class="k">所属分组</span><span class="v" id="sdGroupV">—</span></div>
            <div class="mini-row"><span class="k">相关文章</span><span class="v" id="sdCount">—</span></div>
            <p class="detail-note" id="sdNote">选中格子由角括号标记。</p>
          </aside>
        </div></div>
        <footer class="mod-ft"><span class="mf-note" id="stackNote">STACK</span><span class="mono">MATRIX</span></footer>
      </div>
      <div class="mod span-5">
        <header class="mod-hd"><span class="mh-t">标签索引</span><span class="mh-en">TAGS</span><span class="mh-sp"></span><span class="mh-r" id="tagCountHd">--</span></header>
        <div class="mod-bd"><p class="mod-tip">点击标签就地筛选上方情报，不离开本页。</p><div class="tag-matrix" id="tagMatrix"></div><div class="tag-summary" id="tagSummary"></div></div>
        <footer class="mod-ft"><button type="button" class="link-more" id="tagMore">展开全部标签 +</button><button type="button" class="mini-btn" data-act="posts">更多文章 →</button></footer>
      </div>
      <div class="mod span-12">
        <header class="mod-hd"><span class="mh-t">工具箱与外链</span><span class="mh-en">SHORTCUTS</span><span class="mh-sp"></span><span class="mh-r">EXTERNAL ↗</span></header>
        <div class="mod-bd pad-0"><div class="shortcuts" id="shortcutBox"></div></div>
      </div>
      <div class="mod span-12 mod-telemetry">
        <header class="mod-hd"><span class="mh-t">运行仪表</span><span class="mh-en">TELEMETRY</span><span class="mh-sp"></span><span class="mh-r">LIVE</span></header>
        <div class="mod-bd tele-grid">
          <div><div class="metric-row"><span class="k">本年度进度</span><span class="v mono" id="yearPct">--%</span></div><div class="pbar"><div class="pbar-fill" id="yearBar"></div></div><div class="seg-progress" id="monthSegs"></div></div>
          <div class="metric-kv"><span class="k">已发文章</span><span class="v mono" id="metricArticles">--</span></div>
          <div class="metric-kv"><span class="k">标签总数</span><span class="v mono" id="metricTags">--</span></div>
          <div class="metric-kv"><span class="k">内容源</span><span class="v mono">ARTICLES REPO</span></div>
        </div>
      </div>`;
  }

  let lastFeedHtml = '';
  function renderFeed() {
    const host = $('#newsList');
    if (!host) return;
    const state = dataLayer.get();
    const all = buildFeedItems(state);
    const q = viewState.query.toLowerCase();
    const filtered = all.filter((it) => {
      if (viewState.cat !== 'all' && it.c !== viewState.cat) return false;
      if (viewState.tag && !it.tags.includes(viewState.tag)) return false;
      if (q && !(it.title.toLowerCase().includes(q) || it.tags.join(' ').toLowerCase().includes(q))) return false;
      return true;
    }).sort((a, b) => viewState.sort === 'read' ? b.read - a.read : b.rawDate.localeCompare(a.rawDate));

    const pages = Math.max(1, Math.ceil(filtered.length / viewState.pageSize));
    viewState.page = Math.max(1, Math.min(viewState.page, pages));
    const start = (viewState.page - 1) * viewState.pageSize;
    const slice = filtered.slice(start, start + viewState.pageSize);

    const nextHtml = slice.length ? slice.map((it, i) => {
      const target = it.ext ? ' target="_blank" rel="noopener"' : '';
      const slugAttr = it.kind === 'post' ? ` data-slug="${esc(it.slug)}"` : '';
      return `<a class="r" href="${esc(it.url)}" data-c="${esc(it.c)}"${slugAttr}${target}><span class="c-no">${pad(start + i + 1)}</span><span class="c-date">${esc(it.date)}</span><span class="c-t">${esc(it.title)}</span><span class="c-cat">${esc(it.label)}</span><span class="c-m">${it.read ? it.read + ' 分钟' : '↗'}</span></a>`;
    }).join('') : '<div class="empty-row">没有匹配的条目</div>';

    if (nextHtml !== lastFeedHtml || host.children.length === 0) {
      host.innerHTML = nextHtml;
      lastFeedHtml = nextHtml;
    }

    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('#newsCount', `${filtered.length} / ${all.length}`);
    set('#pgNum', pad(viewState.page));
    set('#pgTotal', pad(pages));
    const prev = $('#pgPrev'); if (prev) prev.disabled = viewState.page <= 1;
    const next = $('#pgNext'); if (next) next.disabled = viewState.page >= pages;
    set('#listNote', viewState.tag ? `# ${viewState.tag} · ${filtered.length} 条` : viewState.query ? `「${viewState.query}」· ${filtered.length} 条` : `共 ${filtered.length} 条`);

    $$('[data-topic]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.topic === viewState.tag)));
    const tb = $('#tagBar');
    if (tb) {
      tb.hidden = !viewState.tag;
      const s = $('span', tb);
      if (s) s.textContent = `标签筛选：# ${viewState.tag}（${filtered.length}）`;
    }
    $$('#dispatch .tab').forEach((t) => {
      const selected = t.dataset.t === viewState.cat;
      t.classList.toggle('on', selected);
      t.setAttribute('aria-pressed', String(selected));
    });
  }

  function renderTagMatrix() {
    const box = $('#tagMatrix');
    if (!box) return;
    const tags = dataLayer.get().tags || [];
    box.innerHTML = tags.slice(0, viewState.tagExpanded ? 80 : 18).map((t) =>
      `<button type="button" class="tag-cell${viewState.tag === t.name ? ' on' : ''}" data-tag="${esc(t.name)}"><span>${esc(t.name)}</span><b>${t.count}</b></button>`
    ).join('');

    const sum = $('#tagSummary');
    if (sum) {
      const top = tags[0];
      const cats = new Set(dataLayer.get().articles.map((a) => a.label).filter(Boolean));
      sum.innerHTML = `<div class="mini-row"><span class="k">最高频标签</span><span class="v">${esc(top ? top.name : '—')}（${top ? top.count : 0}）</span></div><div class="mini-row"><span class="k">覆盖分类</span><span class="v">${cats.size} 类</span></div><div class="mini-row"><span class="k">已收录标签</span><span class="v">${tags.length}</span></div>`;
    }
    const tc = $('#tagCountHd');
    if (tc) tc.textContent = `${tags.length} TAGS`;
    const more = $('#tagMore');
    if (more) {
      more.hidden = tags.length <= 18;
      more.textContent = viewState.tagExpanded ? '收起标签 −' : `展开全部 ${tags.length} 个 +`;
    }
  }

  const abbrOf = (name) => {
    const clean = String(name).replace(/[^A-Za-z0-9+ ]/g, ' ').trim();
    if (!clean) return String(name).slice(0, 2);
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    const up = parts[0].replace(/[^A-Z]/g, '');
    return up.length >= 2 ? up.slice(0, 2) : clean.slice(0, 2).toUpperCase();
  };

  function renderStackMatrix() {
    const box = $('#stackMatrix');
    const chipsBar = $('#stackGroups');
    if (!box || !chipsBar) return;
    const groups = dataLayer.get().stack || [];

    const flat = [];
    groups.forEach((g, gi) => (g.items || []).forEach((it) => flat.push({ name: it, group: g.name, gEn: g.en, hue: GRP_HUES[gi % GRP_HUES.length] })));
    chipsBar.innerHTML = [{ name: '全部', key: 'all' }].concat(groups.map((g) => ({ name: g.name, key: g.name })))
      .map((g) => `<button type="button" class="chip-sm${viewState.stackGroup === g.key ? ' on' : ''}" data-sgroup="${esc(g.key)}">${esc(g.name)}</button>`).join('');

    const raw = flat.filter((it) => viewState.stackGroup === 'all' || it.group === viewState.stackGroup);
    const expanded = viewState.stackExpanded || viewState.stackGroup !== 'all';
    const filtered = expanded ? raw : raw.slice(0, 20);
    if (viewState.stackSel >= filtered.length) viewState.stackSel = 0;

    box.innerHTML = filtered.map((it, i) =>
      `<button type="button" class="slot${i === viewState.stackSel ? ' sel' : ''}" data-sidx="${i}" style="--hue:${it.hue}"><span class="slot-ab">${esc(abbrOf(it.name))}</span><span class="slot-nm">${esc(it.name.split('/')[0].slice(0, 8))}</span></button>`
    ).join('');
    if (raw.length > 20) {
      box.insertAdjacentHTML('beforeend', `<button type="button" class="slot slot-more" data-stack-more="1">${expanded ? '收起 −' : `全部 ${raw.length} +`}</button>`);
    }

    const sel = filtered[viewState.stackSel];
    if (!sel) return;
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('#sdTitle', sel.name);
    set('#sdGroup', `${sel.gEn || sel.group} · ITEM`);
    set('#sdGroupV', sel.group);
    const kw = sel.name.split('/')[0].trim().toLowerCase().slice(0, 5);
    const related = dataLayer.get().articles.filter((a) => a.tags.some((t) => t.toLowerCase().includes(kw)) || a.title.toLowerCase().includes(kw));
    set('#sdCount', `${related.length} 篇`);
    const note = $('#sdNote');
    if (note) {
      note.innerHTML = related.length
        ? related.slice(0, 3).map((a) => `<a href="${esc(a.url)}" class="sd-link">${esc(a.title)}</a>`).join('')
        : '暂无直接同标签文章。';
    }
    set('#stackNote', `${sel.group} · 显示 ${filtered.length}/${raw.length} 项`);
  }

  function renderShortcuts() {
    const box = $('#shortcutBox');
    if (!box) return;
    const links = dataLayer.get().links || [];
    box.innerHTML = links.map((l) =>
      `<a class="sc" href="${esc(l.url)}"${l.external ? ' target="_blank" rel="noopener"' : ''}><span class="sc-ic">${esc(l.icon || '↗')}</span><span class="sc-body"><b>${esc(l.name)}</b><span>${esc(l.desc || '')}</span></span><span class="sc-go">↗</span></a>`
    ).join('');
  }

  function renderMetrics() {
    const s = dataLayer.get();
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('#metricArticles', String(s.articles.length));
    set('#metricTags', String(s.tags.length));
    const now = new Date();
    const pct = Math.round((now - new Date(now.getFullYear(), 0, 1)) / (new Date(now.getFullYear() + 1, 0, 1) - new Date(now.getFullYear(), 0, 1)) * 100);
    set('#yearPct', `${pct}%`);
    const bar = $('#yearBar');
    if (bar) bar.style.width = `${pct}%`;
    const segs = $('#monthSegs');
    if (segs) {
      const months = new Set(s.articles.filter((a) => a.rawDate.slice(0, 4) === String(now.getFullYear())).map((a) => Number(a.rawDate.slice(5, 7))));
      segs.innerHTML = Array.from({ length: 12 }, (_, i) => `<i${months.has(i + 1) ? ' data-on="true"' : ''}></i>`).join('');
    }
  }

  /* ───────────── 常驻视图容器管理（保证首页 DOM 永不丢失） ───────────── */
  let homeViewEl = null;
  let stackViewEl = null;
  let miscViewEl = null;
  let homeHtmlCache = null;
  let homeFetchPromise = null;
  let stackHtmlCache = null;
  let stackFetchPromise = null;

  function ensureHomeHtml() {
    if (homeHtmlCache) return Promise.resolve(homeHtmlCache);
    if (homeFetchPromise) return homeFetchPromise;
    homeFetchPromise = fetch('/', { cache: 'default', credentials: 'same-origin' })
      .then((r) => r.text())
      .then((txt) => {
        const t = doc.createElement('template');
        t.innerHTML = txt;
        const pv = t.content.querySelector('#pageView');
        homeHtmlCache = pv ? pv.innerHTML : '';
        return homeHtmlCache;
      })
      .catch(() => '')
      .finally(() => { homeFetchPromise = null; });
    return homeFetchPromise;
  }

  function ensureStackHtml() {
    if (stackHtmlCache) return Promise.resolve(stackHtmlCache);
    if (stackFetchPromise) return stackFetchPromise;
    stackFetchPromise = fetch('/stack/', { cache: 'default', credentials: 'same-origin' })
      .then((r) => r.text())
      .then((txt) => {
        const t = doc.createElement('template');
        t.innerHTML = txt;
        const pv = t.content.querySelector('#pageView');
        stackHtmlCache = pv ? pv.innerHTML : '';
        return stackHtmlCache;
      })
      .catch(() => '')
      .finally(() => { stackFetchPromise = null; });
    return stackFetchPromise;
  }

  function mountViewContainers() {
    if (homeViewEl && homeViewEl.isConnected) return;
    const main = doc.getElementById('main') || doc.body;
    // 清理任何残留的同名容器，保证全局唯一
    Array.from(doc.querySelectorAll('#homeView, #stackView, #archiveView, #reader, #miscView')).forEach((el) => el.remove());

    const pv = doc.getElementById('pageView');
    const dp = dataPageOf(doc);

    homeViewEl = doc.createElement('div');
    homeViewEl.id = 'homeView';
    homeViewEl.hidden = true;

    if (pv && dp === 'home') {
      while (pv.firstChild) homeViewEl.appendChild(pv.firstChild);
      pv.remove();
      homeHtmlCache = homeViewEl.innerHTML;
    } else {
      if (pv) {
        if (dp === 'page' && /^\/stack/.test(win.location.pathname)) {
          stackViewEl = doc.createElement('div');
          stackViewEl.id = 'stackView';
          while (pv.firstChild) stackViewEl.appendChild(pv.firstChild);
          pv.parentNode.insertBefore(stackViewEl, pv);
          stackHtmlCache = stackViewEl.innerHTML;
          stackViewEl.hidden = true;
        } else {
          miscViewEl = doc.createElement('div');
          miscViewEl.id = 'miscView';
          while (pv.firstChild) miscViewEl.appendChild(pv.firstChild);
          pv.parentNode.insertBefore(miscViewEl, pv);
          miscViewEl.hidden = true;
        }
        pv.remove();
      }
      // 后台备好首页 HTML 存入缓存；只填充 homeViewEl 内部，绝不触碰当前正在显示的视图！
      ensureHomeHtml().then((html) => {
        if (html && homeViewEl && !homeViewEl.innerHTML.trim()) {
          homeViewEl.innerHTML = html;
          lastFeedHtml = '';
          mountWorkshopSkeleton();
          refreshOutline();
          renderAllHomeParts();
          themeCtl.apply();
          // 若当前用户此刻正停留在首页/关于视图，才刷新一下当前路由表现（不改路由本身）
          const cur = router.get();
          if (cur.name === 'home' || cur.name === 'about') renderRoute(cur, true);
        }
      });
    }

    if (homeViewEl.parentNode !== main) main.prepend(homeViewEl);
    if (!stackViewEl) {
      stackViewEl = doc.createElement('div');
      stackViewEl.id = 'stackView';
      stackViewEl.hidden = true;
      main.appendChild(stackViewEl);
    }
  }

  function renderAllHomeParts() {
    renderFeed();
    renderTagMatrix();
    renderStackMatrix();
    renderShortcuts();
    renderMetrics();
    dashboard(dataLayer.get());
  }

  function showStackView() {
    if (!stackViewEl || !stackViewEl.isConnected) {
      stackViewEl = doc.createElement('div');
      stackViewEl.id = 'stackView';
      const main = doc.getElementById('main') || doc.body;
      main.appendChild(stackViewEl);
    }
    // 优先用数据层已加载的技术栈直接同步渲染（0 网络等待，无需拉 HTML）
    const groups = dataLayer.get().stack || [];
    if (groups.length) {
      const sig = groups.length + ':' + groups.map((g) => (g.items || []).length).join(',');
      if (stackViewEl.dataset.sig !== sig) {
        stackViewEl.dataset.sig = sig;
        const cards = groups.map((g, i) =>
          `<div class="mod stack-page-card stack-card"><header class="mod-hd">${esc(g.name)}<span class="mh-r">${pad(i + 1)}</span></header><div class="mod-bd"><div class="stack-en">${esc(g.en || '')}</div><div class="tags">${(g.items || []).map((it) => `<span class="tag">${esc(it)}</span>`).join('')}</div></div></div>`
        ).join('');
        stackViewEl.innerHTML = `<div class="sec page-shell-sec"><div class="arch-head"><div><p class="arch-crumb">// STACK / INDEX</p><h1 class="arch-title">技术栈</h1><p class="arch-sub">从系统底层到应用层，按领域整理的完整技术栈清单。</p></div><button type="button" class="mini-btn" data-act="home">← 返回首页</button></div><div class="stack-page-grid">${cards}</div></div>`;
      }
    } else if (!stackViewEl.innerHTML.trim()) {
      stackViewEl.innerHTML = '<div class="empty-row">正在加载技术栈…</div>';
      dataLayer.loadMeta().then(() => showStackView());
    }
    stackViewEl.hidden = false;
    bindStackViewLinks();
  }

  function bindStackViewLinks() {
    if (!stackViewEl) return;
    // /stack/ 页内的文章链接也走壳内阅读层（全局委托已处理 a[href^="/posts/"]）
  }

  /* ───────────── 阅读层视图 ───────────── */
  function ensureReader() {
    if (readerEl) return readerEl;
    readerEl = doc.createElement('section');
    readerEl.id = 'reader';
    readerEl.className = 'reader';
    readerEl.hidden = true;
    readerEl.setAttribute('aria-label', '文章阅读');
    readerEl.innerHTML = `
      <div class="reader-top">
        <button type="button" class="back-btn" id="rdBack"><span aria-hidden="true">←</span> 返回列表</button>
        <div class="reader-crumb" id="rdCrumb">// INDEX / POSTS</div>
        <div class="reader-tools">
          <span class="rd-percent" id="rdPercent"></span>
          <button type="button" class="rd-top-link" data-pa-top aria-label="回到文章顶部">↑ 顶部</button>
          <span class="kbd-hint"><kbd class="kbd">J</kbd><kbd class="kbd">K</kbd> 上下篇</span>
          <button type="button" class="mini-btn" data-open-search>搜索 /</button>
          <button type="button" class="mini-btn" data-theme-toggle aria-pressed="false"><span class="nav-theme-label">AUTO</span></button>
        </div>
      </div>
      <div class="reader-bar"><span class="rb-fill" id="rdProgress"></span></div>
      <div class="reader-body">
        <div class="reader-main" id="rdMain"></div>
        <aside class="reader-side" id="rdSide"></aside>
      </div>
      <div class="reader-nav">
        <button type="button" class="rd-step" id="rdPrev"><span class="rd-step-k">PREV</span><span class="rd-step-t">上一篇</span></button>
        <div class="reader-ind"><b id="rdIdx">01</b><span>/</span><span id="rdTot">--</span></div>
        <button type="button" class="rd-step rd-step--next" id="rdNext"><span class="rd-step-k">NEXT</span><span class="rd-step-t">下一篇</span></button>
      </div>`;
    ($('#main') || doc.body).appendChild(readerEl);

    $('#rdBack', readerEl).addEventListener('click', navigateBack);
    $('#rdPrev', readerEl).addEventListener('click', () => stepArticle(-1));
    $('#rdNext', readerEl).addEventListener('click', () => stepArticle(1));
    readerEl.addEventListener('toggle', refreshOutline, true);
    readerEl.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('.toc-l');
      if (!a) return;
      e.preventDefault();
      if (win.innerWidth <= 980) a.closest('details').open = false;
      const heading = $('#rdMain #' + win.CSS.escape(a.getAttribute('href').slice(1)));
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ behavior: win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      }
    });
    return readerEl;
  }

  function updateReaderStepper(slug) {
    const arts = dataLayer.get().articles;
    const idx = arts.findIndex((a) => a.slug === slug);
    const prev = $('#rdPrev');
    const next = $('#rdNext');
    if (idx < 0 || !prev || !next) return;
    prev.disabled = idx <= 0;
    next.disabled = idx >= arts.length - 1;
    $('.rd-step-t', prev).textContent = idx > 0 ? arts[idx - 1].title : '已是最新一篇';
    $('.rd-step-t', next).textContent = idx < arts.length - 1 ? arts[idx + 1].title : '已经是最后一篇';
    $('#rdIdx').textContent = pad(idx + 1);
    $('#rdTot').textContent = pad(arts.length);
  }

  function paintArticleShell(metaA, slug, html) {
    const main = $('#rdMain');
    const side = $('#rdSide');
    const crumb = $('#rdCrumb');
    if (crumb) crumb.textContent = `// INDEX / POSTS / ${metaA.date || ''}`;
    const tags = (metaA.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
    const head = `<header class="rd-head"><p class="rd-crumb-sm">// ${esc(metaA.label || '文章')} · ${esc(metaA.date || '')}</p><h1 class="rd-title">${esc(metaA.title || slug)}</h1><div class="rd-tags">${tags}<span class="rd-read mono">${metaA.read || '—'} MIN</span></div></header>`;
    main.innerHTML = head + html;

    // 代码面板顶部工具栏：左侧语言标签，右侧复制按钮（不遮挡代码正文）
    $$('pre', main).forEach((pre) => {
      if (pre.parentElement && pre.parentElement.classList.contains('code-wrap')) return;
      const wrap = doc.createElement('div');
      wrap.className = 'code-wrap';
      pre.parentNode.insertBefore(wrap, pre);
      wrap.appendChild(pre);

      const codeEl = pre.querySelector('code');
      const cls = codeEl ? Array.from(codeEl.classList || []) : [];
      const langCls = cls.find((c) => c.startsWith('language-'));
      const lang = langCls ? langCls.slice(9).toUpperCase() : 'CODE';

      const bar = doc.createElement('div');
      bar.className = 'code-bar';
      const langSpan = doc.createElement('span');
      langSpan.className = 'code-lang';
      langSpan.textContent = lang;
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.textContent = '复制';
      btn.setAttribute('aria-live', 'polite');
      let reset;
      btn.addEventListener('click', async () => {
        const source = codeEl || pre;
        win.clearTimeout(reset);
        try {
          await win.navigator.clipboard.writeText(source.textContent);
          btn.textContent = '已复制';
          btn.classList.add('copied');
        } catch {
          // Clipboard access can be blocked in an embedded preview.
          win.getSelection()?.selectAllChildren(source);
          btn.classList.remove('copied');
          btn.textContent = '请手动复制';
        }
        reset = win.setTimeout(() => { btn.textContent = '复制'; btn.classList.remove('copied'); }, 2000);
      });
      bar.appendChild(langSpan);
      bar.appendChild(btn);
      wrap.insertBefore(bar, pre);
    });

    if (side) {
      const hs = Array.from(main.querySelectorAll('h2, h3'));
      const ids = new Set();
      hs.forEach((h, index) => {
        if (!h.id || ids.has(h.id)) {
          let n = index;
          do { h.id = 'section-' + n++; } while (ids.has(h.id));
        }
        ids.add(h.id);
      });
      side.classList.toggle('no-headings', !hs.length);
      side.innerHTML = `<details class="toc-box" ${win.innerWidth > 980 ? "open" : ""}><summary class="toc-hd">本文目录</summary>${
        hs.length ? hs.map((h) => `<a class="toc-l${h.tagName === 'H3' ? ' sub' : ''}" href="#${esc(h.id)}">${esc(h.textContent)}</a>`).join('') : '<div class="toc-none">本文无小节标题</div>'
      }</details><div class="meta-mini">
        <div class="mini-row"><span class="k">发布</span><span class="v">${esc(metaA.date || '—')}</span></div>
        <div class="mini-row"><span class="k">阅读</span><span class="v">${metaA.read || '—'} MIN</span></div>
        <div class="mini-row"><span class="k">字数</span><span class="v">${metaA.words || '—'}</span></div>
      </div>`;
    }
    refreshOutline();
    updateReaderStepper(slug);
  }

  function paintArticleLoading(metaA, slug) {
    const main = $('#rdMain');
    main.innerHTML = `<header class="rd-head"><p class="rd-crumb-sm">// ${esc(metaA.label || '文章')}</p><h1 class="rd-title">${esc(metaA.title || slug)}</h1></header><div class="rd-skel" aria-busy="true"><div class="sk"></div><div class="sk w90"></div><div class="sk w80"></div><div class="sk w60"></div></div>`;
    if ($('#rdSide')) $('#rdSide').innerHTML = '<div class="toc-box"><div class="toc-hd">ON THIS PAGE · 加载中</div></div>';
  }

  function activeSourceAdapters() {
    const dS = dataLayer.get();
    return (dS.orderedSources && dS.orderedSources.length ? dS.orderedSources : buildAdapters(loadSourceConfig({ doc, win })));
  }
  function currentRefBranch() {
    return loadSourceConfig({ doc, win }).branch || 'main';
  }

  async function showArticle(slug) {
    ensureReader();
    const arts = dataLayer.get().articles;
    let metaA = arts.find((a) => a.slug === slug) || null;
    const inlinePre = (() => {
      const pvTitle = doc.querySelector('#pageView .post-title, #miscView .post-title, article[data-slug]')?.textContent;
      const h1 = doc.querySelector('article[data-slug] .post-header h1, #pageView h1.post-title');
      return h1 ? h1.textContent.trim() : '';
    })();
    if (!metaA) {
      const foundH1 = doc.querySelector('#miscView h1, #pageView h1, main h1');
      const fallbackTitle = (foundH1 && foundH1.textContent.trim() !== '技术栈' && foundH1.textContent.trim() !== '档案') ? foundH1.textContent.trim() : slug;
      metaA = { slug, title: fallbackTitle || slug, tags: [] };
    }
    viewState.activeSlug = slug;
    doc.title = `${metaA.title || slug} - ${BASE_TITLE}`;

    // 若当前页本身就是该篇预渲染页（HTML 里内嵌 noscript 正文），直接取出秒开
    if (!localPrerenderCache.has(slug)) {
      const inlineArt = $('#pageView article.post-content[data-slug]');
      if (inlineArt && inlineArt.getAttribute('data-slug') === slug) {
        const ns = inlineArt.querySelector('noscript');
        if (ns) {
          const rawInner = (ns.children && ns.children.length > 0) ? ns.innerHTML : ns.textContent;
          const t = doc.createElement('template');
          t.innerHTML = rawInner;
          localPrerenderCache.set(slug, `<div class="post-content">${t.innerHTML}</div>`);
          localPrerenderHashes.set(slug, (doc.querySelector('meta[name="kb:post-hash"]') || {}).content || '');
        }
      }
    }
    if (localPrerenderCache.has(slug)) {
      paintArticleShell(metaA, slug, localPrerenderCache.get(slug));
      // 后台拉取最新远端清单，比对远端 hash 与预渲染 hash
      dataLayer.syncRemote({ force: true }).then(() => {
        const mA = dataLayer.get().articles.find((a) => a.slug === slug);
        if (!mA || viewState.activeSlug !== slug) return;
        const preHash = localPrerenderHashes.get(slug) || mA.buildHash || '';
        if (mA.hash && preHash && mA.hash === preHash) return; // 远端 hash 与预渲染一致，内容未变
        loadArticleBody(doc, {
          slug, hash: mA.hash, buildHash: mA.buildHash, commit: dataLayer.get().commit,
          sourceAdapters: activeSourceAdapters(),
          refBranch: currentRefBranch(),
        })
          .then((r) => {
            if (viewState.activeSlug === slug && r.html && r.source !== 'local') paintArticleShell(mA, slug, r.html);
          }).catch(() => {});
      }).catch(() => {});
      return;
    }

    paintArticleLoading(metaA, slug);
    dataLayer.loadMeta().then(() => {
      const fresh = dataLayer.get().articles.find((a) => a.slug === slug);
      const tEl = $('#rdMain .rd-title');
      if (fresh && tEl && viewState.activeSlug === slug) {
        metaA = fresh;
        tEl.textContent = fresh.title;
        doc.title = `${fresh.title} - ${BASE_TITLE}`;
      }
    }).catch(() => {});
    try {
      const dState = dataLayer.get();
      const srcs = activeSourceAdapters();
      const res = await loadArticleBody(doc, {
        slug,
        hash: metaA.hash || '',
        buildHash: metaA.buildHash || '',
        commit: dState.commit || '',
        sourceAdapters: srcs,
        refBranch: currentRefBranch(),
      });
      // 只画当前仍然打开的那篇（用户中途切走则不覆盖）
      if (viewState.activeSlug !== slug || router.get().name !== 'article') return;
      paintArticleShell(metaA, slug, res.html);
      doc.documentElement.dataset.lastBodySource = res.source || 'unknown';
    } catch (err) {
      if (viewState.activeSlug !== slug) return;
      $('#rdMain').innerHTML = `<header class="rd-head"><h1 class="rd-title">${esc(metaA.title || slug)}</h1></header><div class="alert-box"><b>正文加载失败</b><p>${esc(err.message || String(err))}</p></div>`;
    }
  }

  function stepArticle(delta) {
    const arts = dataLayer.get().articles;
    const idx = arts.findIndex((a) => a.slug === viewState.activeSlug);
    const next = arts[idx + delta];
    if (next) router.navigate({ name: 'article', slug: next.slug }, { replace: true });
  }

  function navigateBack() {
    const prev = viewState.lastNonArticleRoute || { name: 'home', section: 'dispatch' };
    if (win.history.state?.kb && win.history.length > 1) {
      win.history.back();
    } else {
      router.navigate(prev, { replace: true });
    }
  }

  /* ───────────── 独立文章列表（/posts/）视图 ───────────── */
  function ensureArchive() {
    if (archiveEl) return archiveEl;
    archiveEl = doc.createElement('section');
    archiveEl.id = 'archiveView';
    archiveEl.className = 'sec archive-sec';
    archiveEl.hidden = true;
    archiveEl.innerHTML = `
      <div class="arch-head">
        <div>
          <p class="arch-crumb">// INDEX / POSTS</p>
          <h1 class="arch-title">文章档案库</h1>
          <p class="arch-sub" id="archSub">全部文章</p>
        </div>
        <button type="button" class="mini-btn" id="archBack">← 返回首页</button>
      </div>
      <div class="mod">
        <header class="mod-hd">全部文章<span class="mh-r" id="archCount"></span></header>
        <div class="arch-bar">
          <label class="mini-search"><input id="archQ" aria-label="按标题或标签搜索文章" type="search" placeholder="按标题 / 标签搜索文章…"></label>
          <div class="arch-seg" role="group" aria-label="排序"><button type="button" aria-pressed="true" data-asort="date">日期</button><button type="button" aria-pressed="false" data-asort="read">时长</button></div>
        </div>
        <div class="arch-tags" id="archTags"></div>
        <div class="arch-rows" id="archRows"></div>
      </div>`;
    ($('#main') || doc.body).appendChild(archiveEl);
    $('#archBack', archiveEl).addEventListener('click', () => router.navigate({ name: 'home' }));
    $('#archQ', archiveEl).addEventListener('input', (e) => { arch.q = e.target.value.trim(); renderArchiveRows(); });
    archiveEl.addEventListener('click', (e) => {
      const sb = e.target.closest && e.target.closest('[data-asort]');
      if (sb) {
        arch.sort = sb.dataset.asort;
        $$('[data-asort]', archiveEl).forEach((b) => b.setAttribute('aria-pressed', String(b === sb)));
        renderArchiveRows();
      }
      const tb = e.target.closest && e.target.closest('.arch-tag');
      if (tb) {
        arch.tag = arch.tag === tb.dataset.tag ? '' : tb.dataset.tag;
        renderArchiveRows();
      }
    });
    return archiveEl;
  }

  function renderArchiveRows() {
    if (!archiveEl) return;
    const s = dataLayer.get();
    const all = s.articles || [];
    const hot = (s.tags || []).slice(0, 12);
    const tags = $('#archTags');
    const buttons = [{ name: '', count: 0 }, ...hot].map(t => {
      const selected = arch.tag === t.name;
      const text = t.name ? esc(t.name) + ' ' + esc(t.count) : '全部';
      return `<button type="button" class="arch-tag${selected ? ' on' : ''}" aria-pressed="${selected}" data-tag="${esc(t.name)}">${text}</button>`;
    }).join('');
    const focused = tags.contains(doc.activeElement) ? doc.activeElement.dataset.tag : null;
    tags.innerHTML = buttons;
    if (focused !== null) $$('.arch-tag', tags).find(b => b.dataset.tag === focused)?.focus({ preventScroll: true });

    const q = arch.q.toLowerCase();
    const list = all.filter((a) => {
      if (arch.tag && !a.tags.includes(arch.tag)) return false;
      if (q && !(a.title.toLowerCase().includes(q) || a.tags.join(' ').toLowerCase().includes(q))) return false;
      return true;
    }).sort((a, b) => arch.sort === 'read' ? b.read - a.read : b.rawDate.localeCompare(a.rawDate));

    $('#archRows').innerHTML = list.length ? list.map((a, i) =>
      `<a class="pl-row" href="${esc(a.url)}"><span class="pl-no">${pad(i + 1)}</span><span class="pl-date">${esc(a.date)}</span><span class="pl-main"><b>${esc(a.title)}</b><span>${esc(a.summary || '')}</span></span><span class="pl-cat">${esc(a.label)}</span><span class="pl-read">${a.read} 分钟</span></a>`
    ).join('') : '<div class="empty-row">没有匹配的文章</div>';
    $('#archCount').textContent = `${list.length} / ${all.length} 篇`;
    $('#archSub').textContent = arch.tag ? `筛选标签：# ${arch.tag}` : `共 ${all.length} 篇文章`;
  }

  function scrollToSection(id, behavior = 'smooth') {
    const el = doc.getElementById(id);
    if (!el) return;
    const nav = doc.querySelector('.nav');
    const offset = nav ? Math.round(nav.getBoundingClientRect().height) : 56;
    const top = id === 'top' ? 0 : el.getBoundingClientRect().top + win.scrollY - offset;
    const reduced = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    win.scrollTo({ top: Math.max(0, top), behavior: reduced ? 'instant' : behavior });
  }

  /* ───────────── 路由 → 视图投影（唯一入口） ───────────── */
  let lastRenderedRouteKey = '';
  function renderRoute(route, force = false) {
    if (!homeViewEl) mountViewContainers();
    if (route.name !== 'article') viewState.lastNonArticleRoute = route;
    if (route.name !== 'article') viewState.activeSlug = '';

    const key = `${route.name}:${route.slug || route.section || ''}`;
    refreshOutline();
    const changed = force || key !== lastRenderedRouteKey;

    if (readerEl) readerEl.hidden = true;
    if (archiveEl) archiveEl.hidden = true;
    if (stackViewEl) stackViewEl.hidden = true;
    if (miscViewEl) miscViewEl.hidden = true;

    if (route.name === 'article') {
      homeViewEl.hidden = true;
      ensureReader().hidden = false;
      if (changed) win.scrollTo({ top: 0, behavior: "instant" });
      showArticle(route.slug);
    } else if (route.name === 'posts') {
      homeViewEl.hidden = true;
      ensureArchive().hidden = false;
      renderArchiveRows();
      doc.title = `文章档案库 - ${BASE_TITLE}`;
      if (changed) win.scrollTo({ top: 0, behavior: 'instant' });
    } else if (route.name === 'stack') {
      homeViewEl.hidden = true;
      showStackView();
      doc.title = `技术栈 - ${BASE_TITLE}`;
      if (changed) win.scrollTo({ top: 0, behavior: 'instant' });
    } else if (route.name === 'other') {
      homeViewEl.hidden = true;
      if (!miscViewEl) {
        miscViewEl = doc.createElement('div');
        miscViewEl.id = 'miscView';
        miscViewEl.hidden = true;
        const mainEl = doc.getElementById('main') || doc.body;
        mainEl.appendChild(miscViewEl);
      }
      // 若 miscView 为空（例如从文章跳到 /tags/），拉取目标页静态内容填充
      if (!miscViewEl.innerHTML.trim() && route.pathname) {
        fetch(route.pathname, { credentials: 'same-origin' }).then((r) => r.text()).then((txt) => {
          const t = doc.createElement('template');
          t.innerHTML = txt;
          const src = t.content.querySelector('#pageView');
          if (src && miscViewEl) {
            miscViewEl.innerHTML = src.innerHTML;
            if (router.get().name === 'other') miscViewEl.hidden = false;
          }
        });
      }
      if (miscViewEl) miscViewEl.hidden = false;
      syncNavHighlight(route);
      return;
    } else {
      homeViewEl.hidden = false;
      // 确保 homeView 有内容（异步填充中时不要白屏）
      if (!homeViewEl.innerHTML.trim() && homeHtmlCache) {
        homeViewEl.innerHTML = homeHtmlCache;
        mountWorkshopSkeleton();
        refreshOutline();
        renderAllHomeParts();
        themeCtl.apply();
      }
      if (route.name === 'about') {
        doc.title = `关于 - ${BASE_TITLE}`;
        if (changed) {
          scrollToSection('profile', 'instant');
          win.setTimeout(() => { if (router.get().name === 'about') scrollToSection('profile', 'instant'); }, 100);
        }
      } else {
        doc.title = BASE_TITLE;
        if (changed) {
          if (route.section) scrollToSection(route.section, 'instant');
          else win.scrollTo({ top: 0, behavior: 'instant' });
        }
      }
    }
    lastRenderedRouteKey = key;
    syncNavHighlight(route);
  }

  function syncNavHighlight(route) {
    const map = { home: '/', about: '/#profile', posts: '/posts/', stack: '/stack/' };
    let curHref = map[route.name] || '';
    if (route.name === 'article') curHref = '/posts/';
    $$('.nav-links a, #mob a').forEach((a) => {
      const href = a.getAttribute('href') || '';
      a.classList.toggle('on', href === curHref);
      if (href === curHref) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  router.subscribe(renderRoute);

  /* ───────────── 数据订阅：数据更新时只刷新对应的数据视图 ───────────── */
  let lastMetaSignature = '';
  dataLayer.subscribe((s) => {
    const sig = `${s.articles.map((a) => a.slug + a.hash).join(',')}|${s.links.length}|${s.stack.length}`;
    if (sig !== lastMetaSignature) {
      lastMetaSignature = sig;
      if (homeViewEl && homeViewEl.isConnected) {
        mountWorkshopSkeleton();
        renderAllHomeParts();
      }
      if (archiveEl && !archiveEl.hidden) renderArchiveRows();
      // 若阅读层当前文章不在本地清单但远端补进来了，刷新上下篇计数
      if (readerEl && !readerEl.hidden && viewState.activeSlug) updateReaderStepper(viewState.activeSlug);
    }
  });

  /* ───────────── 事件委托（交互） ───────────── */
  const burger = $('#burger');
  const menu = $('#mob');
  function setMenu(open) {
    if (!menu || !burger || menu.classList.contains('open') === open) return;
    if (!open && menu.contains(doc.activeElement)) burger.focus({ preventScroll: true });
    menu.inert = !open;
    menu.classList.toggle('open', open);
    if (open) menu.querySelector('a')?.focus({ preventScroll: true });
    burger.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? '关闭导航菜单' : '打开导航菜单');
    doc.body.style.overflow = open ? 'hidden' : '';
    $$('#main, body > footer').forEach(el => { el.inert = open; });
  }
  win.matchMedia('(max-width:1024px)').addEventListener('change', () => setMenu(false));
  win.addEventListener('popstate', () => setMenu(false));
  const searchView = createSearchView({ doc, win, dataLayer, router });

  doc.addEventListener('kb:filter-tag', (e) => {
    viewState.tag = e.detail?.tag || '';
    viewState.query = '';
    const field = $('#postFilter');
    if (field) field.value = '';
    viewState.cat = 'all';
    viewState.page = 1;
    renderFeed();
    renderTagMatrix();
  });

  doc.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('#burger')) { setMenu(!menu?.classList.contains('open')); return; }
    if (t.closest('.nav a, #mob a, [data-open-search]')) setMenu(false);
    if (t.closest('[data-open-search]')) { searchView.open(); return; }
    // 主题切换
    if (t.closest('[data-theme-toggle]')) {
      themeCtl.cycle();
      return;
    }

    // 行为按钮
    const actBtn = t.closest('[data-act]');
    if (actBtn) {
      e.preventDefault();
      const a = actBtn.dataset.act;
      if (a === 'posts') router.navigate({ name: 'posts' });
      else if (a === 'home') router.navigate({ name: 'home' });
      else if (a === 'workshop') router.navigate({ name: 'home', section: 'workshop' });
      return;
    }
    if (t.closest('[data-pa-top]')) { e.preventDefault(); win.scrollTo({ top: 0, behavior: win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); return; }

    // 情报筛选/分页
    const tab = t.closest('.tab');
    if (tab) {
      viewState.cat = tab.dataset.t || 'all';
      if (viewState.tag) { viewState.tag = ''; renderTagMatrix(); }
      viewState.page = 1;
      renderFeed();
      return;
    }
    if (t.closest('#pgPrev')) { viewState.page -= 1; renderFeed(); return; }
    if (t.closest('#pgNext')) { viewState.page += 1; renderFeed(); return; }
    if (t.closest('#tagClear')) { viewState.tag = ''; viewState.page = 1; renderFeed(); renderTagMatrix(); return; }
    const sortBtn = t.closest('[data-sort]');
    if (sortBtn) {
      viewState.sort = sortBtn.dataset.sort; viewState.page = 1;
      $$('[data-sort]').forEach((b) => b.setAttribute('aria-pressed', String(b === sortBtn)));
      renderFeed(); return;
    }
    const topic = t.closest('[data-topic]');
    if (topic) {
      const tag = topic.dataset.topic === viewState.tag ? '' : topic.dataset.topic;
      doc.dispatchEvent(new CustomEvent('kb:filter-tag', { detail: { tag } }));
      scrollToSection('dispatch');
      return;
    }
    const tagCell = t.closest('.tag-cell');
    if (tagCell) {
      const tagName = tagCell.dataset.tag || '';
      viewState.tag = viewState.tag === tagName ? '' : tagName;
      viewState.cat = 'all'; viewState.page = 1;
      renderFeed(); renderTagMatrix();
      if (viewState.tag && router.get().name === 'home') scrollToSection('dispatch');
      return;
    }
    if (t.closest('#tagMore')) { viewState.tagExpanded = !viewState.tagExpanded; renderTagMatrix(); return; }
    const sg = t.closest('[data-sgroup]');
    if (sg) { viewState.stackGroup = sg.dataset.sgroup; viewState.stackSel = 0; renderStackMatrix(); return; }
    if (t.closest('[data-stack-more]')) { viewState.stackExpanded = !viewState.stackExpanded; renderStackMatrix(); return; }
    const slot = t.closest('.slot');
    if (slot && slot.dataset.sidx !== undefined) { viewState.stackSel = Number(slot.dataset.sidx); renderStackMatrix(); return; }

    // 站内链接拦截（统一走 router，不整页刷新）
    const tagLink = t.closest('a[data-tag-url]');
    if (tagLink) {
      e.preventDefault();
      const tagHref = tagLink.getAttribute('href') || '';
      // 用页面里预渲染的所有标签缓存过滤，或者直接 fetch 该标签页 HTML 片段（本地 5ms 秒回，无白屏）
      if (miscViewEl) {
        fetch(tagHref, { credentials: 'same-origin' }).then((r) => r.text()).then((txt) => {
          const tpl = doc.createElement('template');
          tpl.innerHTML = txt;
          const nextSec = tpl.content.querySelector('.archive-sec');
          const curSec = miscViewEl.querySelector('.archive-sec');
          if (nextSec && curSec) {
            curSec.replaceWith(nextSec);
            miscViewEl.hidden = false;
            win.history.pushState({ kb: 'tag', url: tagHref }, '', tagHref);
            lastRenderedRouteKey = 'other:' + tagHref;
            doc.title = (tpl.querySelector('title')?.textContent || doc.title);
          }
        });
      }
      return;
    }

    const a = t.closest('a');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const rawHref = a.getAttribute('href') || '';
    if (!rawHref.startsWith('/') && !rawHref.startsWith('#')) return;
    const url = new URL(rawHref, win.location.origin);
    if (url.origin !== win.location.origin) return;

    if (/^\/posts\/[^/]+\/?$/.test(url.pathname)) {
      e.preventDefault();
      router.navigate({ name: 'article', slug: decodeURIComponent(url.pathname.split('/')[2]) });
      return;
    }
    if (url.pathname === '/posts/' || url.pathname === '/posts') {
      e.preventDefault();
      router.navigate({ name: 'posts' });
      return;
    }
    if (url.pathname === '/stack/' || url.pathname === '/stack') {
      e.preventDefault();
      router.navigate({ name: 'stack' });
      return;
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      e.preventDefault();
      if (url.hash === '#profile' || url.hash === '#about') router.navigate({ name: 'about' });
      else {
        const section = url.hash.slice(1);
        const current = router.get();
        if (current.name === 'home' && (current.section || '') === section) {
          scrollToSection(section || 'top', 'instant');
        } else router.navigate({ name: 'home', section });
      }
      return;
    }
  });

  doc.addEventListener('input', (e) => { if (e.target.id !== 'postFilter') return; viewState.query = e.target.value.trim(); viewState.page = 1; renderFeed(); });

  doc.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.target.closest?.('#ovlSearch')) return;
    if (menu?.classList.contains('open')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenu(false);
        burger.focus();
        return;
      }
      if (e.key !== '/') return;
      setMenu(false);
    }
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === '/') {
      // overlay 或 searchView 已监听 /；若 searchView 不在打开状态由事件触发
      e.preventDefault();
      searchView.open();
      return;
    }
    if (readerEl && !readerEl.hidden) {
      if (e.key === 'j' || e.key === 'J') { e.preventDefault(); stepArticle(1); }
      else if (e.key === 'k' || e.key === 'K') { e.preventDefault(); stepArticle(-1); }
      else if (e.key === 'Escape') { e.preventDefault(); navigateBack(); }
    } else if (archiveEl && !archiveEl.hidden && e.key === 'Escape') {
      e.preventDefault();
      router.navigate({ name: 'home' });
    }
  });

  // 鼠标按下记录目标文章：防止按住期间异步数据刷新替换列表行导致 click 丢失
  let pointerDownPost = null;
  doc.addEventListener('pointerdown', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="/posts/"]') : null;
    pointerDownPost = a ? a.getAttribute('href') : null;
  }, { passive: true, capture: true });
  doc.addEventListener('pointerup', (e) => {
    const href = pointerDownPost;
    pointerDownPost = null;
    if (!href || e.defaultPrevented || e.button !== 0) return;
    const clickedLink = e.target && e.target.closest ? e.target.closest('a') : null;
    // 若 click 事件正常触发会处理；此处兜底 click 因 DOM 替换未触发的情况：延迟 60ms 检查是否已跳走
    setTimeout(() => {
      const m = /^\/posts\/([^/]+)\/?$/.exec(href);
      if (m && router.get().name !== 'article' && !(clickedLink && e.target.closest('a') && clickedLink.getAttribute('href') === href && router.get().slug === m[1])) {
        // 只有当 DOM 确实被替换（click 未触发）才补跳
        if (e.target && e.target.isConnected === false) {
          router.navigate({ name: 'article', slug: decodeURIComponent(m[1]) });
        }
      }
    }, 60);
  });

  // 鼠标悬停预热文章正文（利用 hash 缓存）
  doc.addEventListener('pointerover', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="/posts/"]') : null;
    if (!a) return;
    const slug = decodeURIComponent((a.getAttribute('href') || '').split('/')[2] || '');
    if (!slug) return;
    const m = dataLayer.get().articles.find((x) => x.slug === slug);
    if (!m) return;
    loadArticleBody(doc, {
      slug: m.slug, hash: m.hash, commit: dataLayer.get().commit,
      sourceAdapters: activeSourceAdapters(), refBranch: currentRefBranch(),
    }).catch(() => {});
  }, { passive: true });

  /* ───────────── 404 页：未构建的新文章自动拉取 ───────────── */
  const routeEl = $('#nfRoute');
  if (routeEl) routeEl.textContent = '// ' + win.location.host + win.location.pathname;

  function handleNotFoundOrStaticArticle() {
    // 1. 404 路径 /posts/<slug>/：走正文哈希缓存拉远端新文章
    if (dataPageOf(doc) === '404') {
      const m = /^\/posts\/([^/]+)\/?$/.exec(win.location.pathname);
      if (m) {
        const slug = decodeURIComponent(m[1]);
        dataLayer.loadMeta().then(() => dataLayer.syncRemote().catch(() => {})).finally(() => {
          const found = dataLayer.get().articles.find((a) => a.slug === slug) || { slug, title: slug, hash: '', tags: [], date: '' };
          loadArticleBody(doc, {
            slug, hash: found.hash, commit: dataLayer.get().commit,
            sourceAdapters: activeSourceAdapters(), refBranch: currentRefBranch(),
          })
            .then((res) => {
              const box = $('#remoteArticle');
              if (box) { box.hidden = false; box.innerHTML = `<div class="remote-head"><h1 class="remote-title">${esc(found.title)}</h1></div>${res.html}`; }
              doc.documentElement.classList.add('remote-post');
              doc.title = `${found.title} - ${BASE_TITLE}`;
            })
            .catch(() => { /* 保持 404 界面 */ });
        });
      }
      return;
    }

  }

  function dataPageOf(d) {
    return (d.documentElement && d.documentElement.dataset.page) || 'home';
  }

  handleNotFoundOrStaticArticle();

  /* ───────────── 启动数据层与路由同步 ───────────── */
  mountWorkshopSkeleton();
  refreshOutline();

  mountViewContainers();

  // 数据预取与远端同步（后台执行，任何结果都通过 dataLayer 订阅广播，不直接互相覆盖 DOM）
  dataLayer.loadMeta()
    .then(() => {
      // 远端清单只在非文章详情层时静默更新；阅读层若用户正在看文章则只更新上下篇计数
      return dataLayer.syncRemote().catch(() => {});
    })
    .catch(() => {});

  // 初始路由：other（如 /tags/、/info/）显示 miscViewEl 保留原装静态页，其余走壳内视图
  if (router.get().name === 'other' && miscViewEl) {
    miscViewEl.hidden = false;
    lastRenderedRouteKey = `other:${win.location.pathname}`;
    syncNavHighlight({ name: 'other' });
  } else {
    renderRoute(router.get(), true);
  }
}

function dataPageOf(doc) {
  return (doc.documentElement && doc.documentElement.dataset.page) || 'home';
}
