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
  const index = new Map();

  // Use current article metadata even when the static full-text index is older.
  dataLayer.loadSearchIndex().then(({ docs }) => {
    for (const item of docs || []) index.set(item.u, item);
    if (isOpen) renderResults();
  });
  dataLayer.subscribe((next, prev) => {
    if (isOpen && (next.articles !== prev.articles || next.tags !== prev.tags)) renderResults();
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
      '  <input class="ovl-input" type="search" role="combobox" aria-controls="ovlList" aria-expanded="true" aria-autocomplete="list" aria-label="搜索关键词" placeholder="输入标题、标签或正文关键词…" autocomplete="off" spellcheck="false">',
      '  <p class="ovl-status" role="status" aria-live="polite"></p>',
      '  <ul class="ovl-list" id="ovlList" role="listbox" aria-label="搜索结果"></ul>',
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
    root.addEventListener('keydown', onDialogKey);
    list.addEventListener('click', (e) => {
      const li = e.target.closest && e.target.closest('.ovl-item');
      if (li) choose(Number(li.dataset.i));
    });
  }

  function renderResults() {
    const q = input.value.trim();
    const meta = dataLayer.get();
    const articles = meta.articles.length ? meta.articles.map(a => ({
      u: a.url, t: a.title, s: a.summary, g: a.tags, d: a.date, b: index.get(a.url)?.b || '',
    })) : Array.from(index.values());
    const docHits = q ? rankDocs(articles, q, 8)
      : articles.slice(0, 3).map(a => ({ ...a, kind: 'doc', score: 0 }));
    const tagHits = rankEntities(meta.tags, q, 'tag', 4);
    results = docHits.concat(tagHits).sort((a, b) => b.score - a.score);
    active = 0;

    list.innerHTML = results.map((r, i) => {
      return `<li class="ovl-item" id="ovl-opt-${i}" role="option" aria-selected="${i === 0}" data-i="${i}"><span class="ovl-kind">${r.kind === 'tag' ? '标签' : '文章'}</span><span class="ovl-label"></span><span class="ovl-sub"></span></li>`;
    }).join('');
    Array.from(list.children).forEach((li, i) => {
      const r = results[i];
      li.querySelector('.ovl-label').textContent = r.kind === 'tag' ? `# ${r.t}` : r.t;
      li.querySelector('.ovl-sub').textContent = r.s || '';
    });
    list.scrollTop = 0;
    if (results.length) input.setAttribute('aria-activedescendant', list.firstElementChild.id);
    else input.removeAttribute('aria-activedescendant');
    status.textContent = q
      ? (results.length ? `找到 ${results.length} 条结果` : '没有匹配的文章或标签，试试更短的关键词')
      : '最近发布';
  }

  function move(delta) {
    if (!results.length) return;
    active = (active + delta + results.length) % results.length;
    Array.from(list.children).forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    const el = list.children[active];
    input.setAttribute('aria-activedescendant', el.id);
    el.scrollIntoView({ block: 'nearest', behavior: 'instant' });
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

  function onDialogKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Tab') {
      e.preventDefault();
      (doc.activeElement === input ? root.querySelector('.ovl-close') : input).focus();
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.target !== input) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
  }

  function open(prefill = '') {
    ensureBuilt();
    if (!isOpen) lastFocus = doc.activeElement;
    isOpen = true;
    root.hidden = false;
    doc.body.style.overflow = 'hidden';
    input.value = prefill;
    input.focus({ preventScroll: true });
    renderResults();
  }

  function close() {
    if (!root || !isOpen) return;
    isOpen = false;
    root.hidden = true;
    doc.body.style.overflow = '';
    lastFocus?.focus({ preventScroll: true });
    if (onCloseHook) onCloseHook();
  }

  doc.addEventListener('kb:open-search', (e) => {
    e.preventDefault();
    open((e.detail && e.detail.q) || '');
  });
  return { open, close };
}
