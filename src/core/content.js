/**
 * content.js —— 正文层：拉取、渲染、按内容指纹（hash）缓存。
 *
 * 学 Strata 的关键设计：
 *  1. 缓存键 = 文章内容的 hash（来自 meta.json 的 content hash）。
 *     hash 相同 → 内容必然未变 → 命中 Cache Storage / 内存缓存直接返回，**零网络请求**；
 *     哪篇改了 hash 变了 → 只重拉那一篇，其他篇目照样命中。
 *  2. 存入 Cache Storage 时顺手清理同 slug 的旧 hash 键，不无限膨胀。
 *  3. 缓存不可用时（隐私模式 / 非安全上下文）自动退化为内存缓存，永不报错。
 *
 * 与 Strata 的差异（结合本站双仓布局）：
 *  - 渲染库 marked / highlight.js 由本地构建分包按需 import，不走外部 CDN（国内更稳）；
 *  - 数据源优先用「不可变 commit 地址」（@<commit>，内容锁死不吃旧缓存），再回落 @main / raw；
 *  - 同时内置同源构建期 HTML 兜底（断外网也能秒开已构建文章）。
 */

function unquoteScalar(s) {
  const v = String(s).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1);
  return v;
}

export function parseFrontMatter(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { data: {}, body: src };
  const data = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const item = line.match(/^\s*-\s+(.*)$/);
    if (item && key) {
      if (!Array.isArray(data[key])) data[key] = [];
      data[key].push(unquoteScalar(item[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    key = kv[1];
    const v = kv[2].trim();
    if (!v) { data[key] = []; continue; }
    if (/^\[.*\]$/.test(v)) data[key] = v.slice(1, -1).split(',').map((x) => unquoteScalar(x.trim())).filter(Boolean);
    else data[key] = unquoteScalar(v);
  }
  return { data, body: src.slice(m[0].length) };
}

const CACHE_NAME = 'kb-articles-v1';
const memoryHtml = new Map(); // key: slug@hash → 渲染好的正文 HTML 字符串
const inflight = new Map();   // key: slug@hash → Promise（并发去重）

let markedPromise = null;
let hljsPromise = null;

function loadMarked() {
  if (!markedPromise) markedPromise = import('marked');
  return markedPromise;
}

function loadHljs() {
  if (!hljsPromise) {
    hljsPromise = import('highlight.js/lib/common').then((m) => m.default || m).catch(() => null);
  }
  return hljsPromise;
}

export function slugifyHeading(text) {
  return String(text || '').trim().toLowerCase()
    .replace(/[^\w\u4e00-\u9fa5\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

/** hljs 输出映射为站内已有的 .chroma 代码配色类名，复用一套高亮配色 */
const HL_TO_CHROMA = {
  keyword: 'k', 'keyword-literal': 'kc', 'keyword-type': 'kt', built_in: 'nb', type: 'kt',
  literal: 'l', number: 'm', string: 's', comment: 'c', title: 'nf', title_class: 'nc',
  title_function: 'nf', section: 'nf', attr: 'na', attribute: 'na', variable: 'nv', tag: 'nt', name: 'nt',
};

function highlightCodeBlocks(root, hljs) {
  if (!hljs || !root || !root.querySelectorAll) return;
  const blocks = root.querySelectorAll('pre code');
  blocks.forEach((code) => {
    if (code.dataset.hlDone) return;
    const cls = Array.from(code.classList || []);
    const langClass = cls.find((c) => c.startsWith('language-'));
    const lang = langClass ? langClass.slice(9) : '';
    try {
      let html = '';
      if (lang && hljs.getLanguage(lang)) html = hljs.highlight(code.textContent || '', { language: lang }).value;
      else if (!lang) html = hljs.highlightAuto(code.textContent || '').value;
      else html = code.innerHTML;
      if (html) {
        code.innerHTML = html.replace(/class="hljs-([a-z_-]+)"/g, (_, t) => `class="${HL_TO_CHROMA[t] || 'n'}"`);
        code.dataset.hlDone = '1';
      }
    } catch { /* 高亮失败保留纯文本 */ }
  });
}

function rewriteRelativeAssets(root, baseUrl, slug) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const rewrite = (val) => {
    if (!val || /^(https?:|data:|blob:|mailto:|tel:|#|\/\/)/i.test(val)) return val;
    if (val.startsWith('/')) return val; // 站内绝对路径不动
    const encodedSlug = encodeURIComponent(slug);
    if (cleanBase) return `${cleanBase}/posts/${encodedSlug}/${val}`;
    return `/media/${encodedSlug}/${val}`;
  };
  root.querySelectorAll('img[src]').forEach((img) => { img.src = rewrite(img.getAttribute('src')); });
  root.querySelectorAll('source[srcset]').forEach((el) => {
    const next = String(el.getAttribute('srcset')).split(',').map((part) => {
      const [u, ...rest] = part.trim().split(/\s+/);
      return [rewrite(u), ...rest].join(' ');
    }).join(', ');
    el.setAttribute('srcset', next);
  });
  root.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && /\.(png|jpe?g|gif|webp|svg|mp4|webm|zip|tar\.gz|pdf)$/i.test(href)) a.href = rewrite(href);
  });
}

/** 把 Markdown 渲染为正文 HTML 字符串 + 补全代码高亮、标题锚点 */
export async function renderMarkdown(doc, markdownText, { baseUrl = '', slug = '' } = {}) {
  const { body } = parseFrontMatter(markdownText);
  const { marked } = await loadMarked();
  const html = marked.parse(body, { gfm: true });
  const wrapper = doc.createElement('div');
  wrapper.className = 'post-content remote-article';
  wrapper.innerHTML = html;

  const seen = new Map();
  wrapper.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
    const base = slugifyHeading(h.textContent);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    if (!h.id) h.id = n > 1 ? `${base}-${n - 1}` : base;
  });

  rewriteRelativeAssets(wrapper, baseUrl, slug);
  const hljs = await loadHljs();
  highlightCodeBlocks(wrapper, hljs);

  // 图片延迟加载，外链新窗口打开
  wrapper.querySelectorAll('img').forEach((img) => { img.loading = 'lazy'; });
  wrapper.querySelectorAll('a[href^="http"]').forEach((a) => {
    if (a.hostname !== location.hostname) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  });

  return wrapper.outerHTML;
}

/** 按选定的源适配器渲染 Markdown，正文中的相对图片重写为该源（自建 CDN）的地址 */
export async function renderMarkdownWithAdapter(doc, markdownText, slug, adapter, ref) {
  const { body } = parseFrontMatter(markdownText);
  const { marked } = await loadMarked();
  const html = marked.parse(body, { gfm: true });
  const wrapper = doc.createElement('div');
  wrapper.className = 'post-content remote-article';
  wrapper.innerHTML = html;

  const seen = new Map();
  wrapper.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
    const base = slugifyHeading(h.textContent);
    const n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    if (!h.id) h.id = n > 1 ? `${base}-${n - 1}` : base;
  });

  const rewriteWithSource = (val) => {
    if (!val || /^(https?:|data:|blob:|mailto:|tel:|#|\/\/)/i.test(val)) return val;
    if (val.startsWith('/')) return val;
    if (adapter && adapter.assetUrl) return adapter.assetUrl(ref, val, slug);
    return val;
  };
  wrapper.querySelectorAll('img[src]').forEach((img) => { img.setAttribute('src', rewriteWithSource(img.getAttribute('src'))); });
  wrapper.querySelectorAll('source[srcset]').forEach((el) => {
    const next = String(el.getAttribute('srcset')).split(',').map((part) => {
      const [u, ...rest] = part.trim().split(/\s+/);
      return [rewriteWithSource(u), ...rest].join(' ');
    }).join(', ');
    el.setAttribute('srcset', next);
  });
  wrapper.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href');
    if (href && /\.(png|jpe?g|gif|webp|svg|mp4|webm|zip|tar\.gz|pdf)$/i.test(href)) a.setAttribute('href', rewriteWithSource(href));
  });

  const hljs = await loadHljs();
  highlightCodeBlocks(wrapper, hljs);
  wrapper.querySelectorAll('img').forEach((img) => { img.loading = 'lazy'; });
  wrapper.querySelectorAll('a[href^="http"]').forEach((a) => {
    if (a.hostname !== location.hostname) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
  });
  return wrapper.outerHTML;
}

/** 从同源预渲染 HTML 中提取构建期正文（无 JS 兜底内容在 <noscript> 中） */
export async function fetchLocalPrerendered(doc, slug, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`/posts/${encodeURIComponent(slug)}/`, { signal: ctrl.signal, cache: 'default', credentials: 'same-origin' });
    if (!res.ok) return null;
    const htmlText = await res.text();
    const tpl = doc.createElement('template');
    tpl.innerHTML = htmlText;
    const art = tpl.content.querySelector('article.post-content');
    if (!art) return null;
    const ns = art.querySelector('noscript');
    let inner = art.innerHTML;
    if (ns) {
      // fragment parser 在 template 中会把 <p> 解析成真实 DOM 子节点，此时取 innerHTML；
      // 若脚本环境下拿到的是纯文本字符串（含 '<'），再反序列化一次
      if (ns.children && ns.children.length > 0) {
        inner = ns.innerHTML;
      } else if (ns.textContent && ns.textContent.indexOf('<') >= 0) {
        const t2 = doc.createElement('template');
        t2.innerHTML = ns.textContent;
        inner = t2.innerHTML;
      }
    }
    // 标记预渲染 HTML 中的图片可延迟加载
    const wrap = doc.createElement('div');
    wrap.className = 'post-content';
    wrap.innerHTML = inner;
    wrap.querySelectorAll('img').forEach((i) => { i.loading = 'lazy'; });
    return `<div class="post-content">${wrap.innerHTML}</div>`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function openCacheStore() {
  try {
    if (typeof caches !== 'undefined' && caches.open) return await caches.open(CACHE_NAME);
  } catch { /* 忽略 */ }
  return null;
}

function cacheKeyFor(slug, hash) {
  return `/__article_cache__/${encodeURIComponent(slug)}.${hash || 'main'}.html`;
}

async function readCache(slug, hash) {
  if (!hash) return null;
  const memKey = `${slug}@${hash}`;
  if (memoryHtml.has(memKey)) return memoryHtml.get(memKey);
  const store = await openCacheStore();
  if (!store) return null;
  try {
    const res = await store.match(cacheKeyFor(slug, hash));
    if (!res) return null;
    const html = await res.text();
    memoryHtml.set(memKey, html);
    return html;
  } catch { return null; }
}

async function writeCache(slug, hash, html) {
  const memKey = `${slug}@${hash}`;
  memoryHtml.set(memKey, html);
  if (!hash) return;
  const store = await openCacheStore();
  if (!store) return;
  try {
    await store.put(cacheKeyFor(slug, hash), new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
    // 清理该 slug 的其他旧 hash 键（只留当前版本）
    const keys = await store.keys();
    const prefix = `/__article_cache__/${encodeURIComponent(slug)}.`;
    for (const req of keys) {
      const p = new URL(req.url).pathname;
      if (p.startsWith(prefix) && p !== cacheKeyFor(slug, hash)) {
        store.delete(req).catch(() => {});
      }
    }
  } catch { /* 配额满或隐私模式：忽略，内存缓存已生效 */ }
}

async function fetchMdFrom(url, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-cache',
      credentials: 'omit',
      mode: 'cors',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { text: await res.text(), base: url.split('/posts/')[0] };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 获取文章正文 HTML（带哈希缓存 + 并发去重 + 多源竞速 + 本地预渲染兜底）。
 *
 * @param {object} opts
 *  - doc, slug, hash（内容哈希，做缓存键）, commit（可选，锁死 jsDelivr 版本）
 *  - bases（远端基础地址数组，已按优先级排好）
 *  - force（true 时绕过内存与 Cache Storage 重新拉取）
 */
export function loadArticleBody(doc, { slug, hash = '', buildHash = '', commit = '', sourceAdapters = [], refBranch = 'main' } = {}) {
  if (!slug) return Promise.reject(new Error('缺少 slug'));
  const key = `${slug}@${hash || 'live'}`;
  if (inflight.has(key)) return inflight.get(key);

  const task = (async () => {
    if (hash) {
      const hit = await readCache(slug, hash);
      if (hit) return { html: hit, cached: true, source: 'cache' };
    }

    // 检查远端预渲染兜底：fetch 同源 /posts/<slug>/ 并取出正文（只有已构建过的文章才有）
    const localPromise = fetchLocalPrerendered(doc, slug, 3000);

    // 远端请求构造：未指定 sourceAdapters 时走默认加速节点
    const srcList = sourceAdapters && sourceAdapters.length ? sourceAdapters : [
      { id: 'jsdelivr', kind: 'jsdelivr', base: 'https://cdn.jsdelivr.net', timeoutMs: 4000, articleUrl: (ref, s2) => `https://cdn.jsdelivr.net/gh/K-Blaaaack/articles@${ref}/posts/${encodeURIComponent(s2)}/index.md` },
      { id: 'jsdelivr-fastly', kind: 'jsdelivr', base: 'https://fastly.jsdelivr.net', timeoutMs: 4000, articleUrl: (ref, s2) => `https://fastly.jsdelivr.net/gh/K-Blaaaack/articles@${ref}/posts/${encodeURIComponent(s2)}/index.md` },
    ];

    const refsFor = (src) => {
      const list = [];
      if (src.kind === 'jsdelivr' && commit) list.push(commit);
      list.push(refBranch || 'main');
      return list;
    };
    const tasks = [];
    for (const src of srcList) {
      if (src.fallbackOnly) continue;
      for (const ref of refsFor(src)) {
        tasks.push({ url: src.articleUrl(ref, slug), adapter: src, ref });
      }
    }

    // 情况 A：hash 与本地构建 hash 一致（预渲染 HTML 就是该 hash 的精确构建版）→ 直接用本地并写 hash 缓存，零远端请求！
    if (hash && buildHash && hash === buildHash) {
      const localHtml = await localPromise;
      if (localHtml) {
        await writeCache(slug, hash, localHtml).catch(() => {});
        return { html: localHtml, cached: true, source: 'prerender-local' };
      }
    }

    // 情况 B：远端可能更新 / 未构建新文章 → 远端优先（前 2 个优选源并发竞速），同时等本地兜底（若本地 3s 内到了且远端没回则先亮本地，远端到了再更新）
    const remoteBatch = tasks.slice(0, 4);
    const remotePromise = raceRemoteMd(doc, remoteBatch, slug, refBranch);

    if (hash) {
      // 有 hash 想写缓存：优先等远端真身（最多 3.5s）；等不到再用本地构建版兜底显示（不强标 hash，下次再试远端）
      const winner = await withTimeout(remotePromise, 3500, null);
      if (winner && winner.html) {
        await writeCache(slug, hash, winner.html).catch(() => {});
        return winner;
      }
      const localHtml = await localPromise;
      if (localHtml) return { html: localHtml, cached: false, source: 'local' };
      const lastTry = await remotePromise;
      if (lastTry && lastTry.html) {
        await writeCache(slug, hash, lastTry.html).catch(() => {});
        return lastTry;
      }
      throw new Error('文章正文暂不可达，请稍后重试');
    }

    // 无 hash（兼容模式）：本地与远端竞速
    const winner = await raceValues([remotePromise, localPromise.then((h) => h ? { html: h, cached: false, source: 'local' } : null)]);
    if (winner) return winner;
    throw new Error('文章正文暂不可达，请稍后重试');
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, task);
  return task;
}

/** 统计当前已缓存的正文条数（供调试/测试验证哈希缓存是否命中） */
export function cachedBodyCount() {
  return memoryHtml.size;
}


function withTimeout(promise, ms, fallbackVal) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallbackVal), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallbackVal); });
  });
}

function raceValues(promises) {
  return new Promise((resolve) => {
    let left = promises.length;
    let done = false;
    for (const p of promises) {
      Promise.resolve(p).then((v) => {
        if (done) return;
        if (v && v.html) { done = true; resolve(v); }
        else if (--left === 0) { done = true; resolve(null); }
      }).catch(() => { if (!done && --left === 0) { done = true; resolve(null); } });
    }
  });
}

async function raceRemoteMd(doc, remoteBatch, slug, refBranch) {
  if (!remoteBatch.length) return null;
  const promises = remoteBatch.map((t) =>
    fetchMdFrom(t.url, t.adapter.timeoutMs || 3500).then(({ text }) =>
      renderMarkdownWithAdapter(doc, text, slug, t.adapter, t.ref)
        .then((html) => ({ html, cached: false, source: t.adapter.id, adapterId: t.adapter.id }))
    )
  );
  return raceValues(promises);
}
