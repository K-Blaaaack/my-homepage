/**
 * search.js —— 纯搜索视图：订阅数据层拿到清单/索引，自己渲染搜索弹窗。
 * 不碰文章列表、不碰正文、不写 URL hash。
 * 搜索结果点击通过 onOpenResult 回调交给主壳（页内打开文章 / 筛选标签）。
 */

import { rankDocs, rankEntities } from '../core/rank.js';

export function createSearchView({ doc, win, dataLayer, router, onCloseHook }) {
  let root = null;
  let input = null;
  let list = null;
  let status = null;
  let results = [];
  let active = 0;
  let isOpen = false;
  let lastFocus = null;
  let latestDocs = [];

  // 数据就绪后预热搜索索引（只拉一次）
  dataLayer.loadSearchIndex().then((idx) => { latestDocs = idx.docs || []; }).catch(() => {});
  dataLayer.subscribe((s) => {
    // 远端新文章进来时若本地索引没有，用清单即时补充候选
    if (!latestDocs.length && s.articles.length) {
      latestDocs = s.articles.map((a) => ({ u: a.url, t: a.title, g: a.tags, s: a.summary, b: '', d: a.date }));
    }
  });

  function ensureBuilt() {
    if (root) return;
    root = doc.createElement('div');
    root.className = 'ovl ovl-search';
    root.id = 'ovlSearch';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', '搜索');
    root.hidden = true;
    root.innerHTML = [
      '<div class="ovl-backdrop" data-close></div>',
      '<div class="ovl-panel" role="document">',
      '  <h2 class="ovl-title">搜索文章与标签</h2>',
      '  <button type="button" class="ovl-close" aria-label="关闭搜索">Esc</button>',
      '  <input class="ovl-input" type="search" aria-label="搜索关键词" placeholder="输入标题、标签或正文关键词…" autocomplete="off" spellcheck="false">',
      '  <p class="ovl-status" role="status" aria-live="polite"></p>',
      '  <ul class="ovl-list" role="listbox" aria-label="搜索结果"></ul>',
      '  <p class="ovl-hint">↑↓ 选择 · Enter 打开 · Esc 关闭</p>',
      '</div>',
    ].join('');
    doc.body.appendChild(root);
    input = root.querySelector('.ovl-input');
    list = root.querySelector('.ovl-list');
    status = root.querySelector('.ovl-status');
    root.querySelector('.ovl-close').addEventListener('click', close);
    root.querySelector('[data-close]').addEventListener('click', close);
    input.addEventListener('input', renderResults);
    input.addEventListener('keydown', onInputKey);
    list.addEventListener('click', (e) => {
      const li = e.target.closest && e.target.closest('.ovl-item');
      if (li) choose(Number(li.dataset.i));
    });
  }

  function renderResults() {
    const q = input.value.trim();
    const meta = dataLayer.get();
    const articlesForSearch = latestDocs.length
      ? latestDocs.map((d) => ({ u: d.u, t: d.t, g: d.g, s: d.s, b: d.b || '', d: d.d }))
      : meta.articles.map((a) => ({ u: a.url, t: a.title, g: a.tags, s: a.summary, b: '', d: a.date }));

    const docHits = rankDocs(articlesForSearch, q, 8);
    const tagHits = rankEntities(meta.tags, q, 'tag', 4);
    results = docHits.concat(tagHits).sort((a, b) => b.score - a.score);
    active = 0;

    list.innerHTML = results.map((r, i) => {
      const label = r.kind === 'tag' ? `# ${r.t}` : r.t;
      return `<li class="ovl-item" id="ovl-opt-${i}" role="option" aria-selected="${i === 0}" data-i="${i}"><span class="ovl-kind">${r.kind === 'tag' ? '标签' : '文章'}</span><span class="ovl-label"></span><span class="ovl-sub"></span></li>`;
    }).join('');
    Array.from(list.children).forEach((li, i) => {
      const r = results[i];
      li.querySelector('.ovl-label').textContent = r.kind === 'tag' ? `# ${r.t}` : r.t;
      li.querySelector('.ovl-sub').textContent = r.s || '';
    });
    status.textContent = q ? `${results.length} 条结果` : '输入关键词开始搜索';
  }

  function move(delta) {
    if (!results.length) return;
    active = (active + delta + results.length) % results.length;
    Array.from(list.children).forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    const el = list.children[active];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }

  function choose(i) {
    const r = results[i];
    if (!r) return;
    close();
    if (r.kind === 'tag') {
      // 标签点击：回到首页情报区并应用标签筛选
      router.navigate({ name: 'home', section: 'dispatch' });
      win.setTimeout(() => doc.dispatchEvent(new CustomEvent('kb:filter-tag', { detail: { tag: r.t } })), 30);
      return;
    }
    // 文章点击：交给 router 做页内打开
    const slug = decodeURIComponent((r.u || '').split('/').filter(Boolean).pop() || '');
    if (slug) router.navigate({ name: 'article', slug });
    else win.location.assign(r.u);
  }

  function onInputKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  }

  function open(prefill = '') {
    ensureBuilt();
    lastFocus = doc.activeElement;
    isOpen = true;
    root.hidden = false;
    doc.body.style.overflow = 'hidden';
    if (prefill) input.value = prefill;
    input.focus();
    renderResults();
  }

  function close() {
    if (!root || !isOpen) return;
    isOpen = false;
    root.hidden = true;
    doc.body.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
    if (onCloseHook) onCloseHook();
  }

  doc.addEventListener('kb:open-search', (e) => {
    e.preventDefault();
    open((e.detail && e.detail.q) || '');
  });
  doc.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });

  return { open, close };
}
