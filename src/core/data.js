/**
 * data.js —— 数据层（纯状态，零 DOM 写入）。
 *
 * 通过 src/core/sources.js 管理的内容源 / CDN 适配层拉取远端 meta.json。
 * 本地清单（/meta.json）只拉一次；远端清单并发竞速（自建 CDN 优先，其次 jsDelivr 各节点）。
 */

import { createEmitter } from './emitter.mjs';
import { loadSourceConfig, buildAdapters, probeBestLine, isCustomCdnEnabled } from './sources.js';

export function fmtDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[1]}.${m[2]}.${m[3]}` : String(value || '').slice(0, 10);
}

export function normalizeArticle(raw) {
  const slug = String(raw.slug || '').replace(/^\/+|\/+$/g, '');
  return {
    slug,
    title: raw.title || slug,
    url: `/posts/${encodeURIComponent(slug)}/`,
    date: fmtDate(raw.date),
    rawDate: String(raw.date || ''),
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    label: (raw.categories && raw.categories[0]) || (raw.tags && raw.tags[0]) || '文章',
    summary: raw.summary || '',
    read: Number(raw.reading_minutes || raw.read || 1) || 1,
    words: Number(raw.words || 0) || 0,
    hash: String(raw.hash || raw.sha || '').slice(0, 40),
    buildHash: raw.buildHash ? String(raw.buildHash).slice(0, 16) : (raw._fromLocal ? String(raw.hash || '').slice(0, 16) : ''),
    cover: raw.cover || null,
  };
}

export function mergeArticles(localList, remoteList) {
  const map = new Map();
  for (const a of localList || []) map.set(a.slug, a.slug ? { ...normalizeArticle(a), slug: a.slug } : normalizeArticle(a));
  for (const r of remoteList || []) {
    if (!r || !r.slug) continue;
    const prev = map.get(String(r.slug));
    const n = normalizeArticle(r);
    n.buildHash = (prev && prev.buildHash) || '';
    map.set(String(r.slug), n);
  }
  return Array.from(map.values()).sort((a, b) => b.rawDate.localeCompare(a.rawDate));
}

function normalizeTagsFromArticles(articles, fallbackTags) {
  const counts = new Map();
  for (const a of articles) {
    for (const t of a.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
  }
  if (!counts.size && Array.isArray(fallbackTags)) {
    return fallbackTags.map((t) => ({ name: t.name, slug: t.slug || t.name, count: t.count || 0, url: t.url || '' }));
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, slug: name.toLowerCase().replace(/\s+/g, '-'), count, url: '' }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
}

export async function fetchJson(url, timeoutMs = 4000, cacheMode = 'default') {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => ctrl && ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: cacheMode,
      credentials: /^https?:/.test(url) && (typeof location === 'undefined' || !url.startsWith(location.origin)) ? 'omit' : 'same-origin',
      mode: /^https?:/.test(url) && (typeof location !== 'undefined' && !url.startsWith(location.origin)) ? 'cors' : undefined,
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} @ ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** 多源竞速：忽略失败，返回第一个成功且合法的结果 { source, data } */
export async function raceJsonSources(sources, ref) {
  const candidates = sources.filter((s) => !s.fallbackOnly).map((s) => ({ s, url: s.metaUrl(ref) }));
  const fallback = sources.filter((s) => s.fallbackOnly).map((s) => ({ s, url: s.metaUrl(ref) }));

  const runBatch = (batch, timeoutMs) => new Promise((resolve, reject) => {
    if (!batch.length) { reject(new Error('无可用源')); return; }
    let pending = batch.length;
    let settled = false;
    for (const item of batch) {
      fetchJson(item.url, timeoutMs, 'no-cache')
        .then((data) => {
          if (settled) return;
          if (data && Array.isArray(data.articles)) { settled = true; resolve({ source: item.s, data }); }
          else if (--pending === 0) { settled = true; reject(new Error('清单格式无效')); }
        })
        .catch(() => {
          if (!settled && --pending === 0) { settled = true; reject(new Error('该批次所有源均失败')); }
        });
    }
  });

  try {
    return await runBatch(candidates, 3500);
  } catch {
    return await runBatch(fallback, 3000);
  }
}

export function createDataLayer({ doc = document, win = window } = {}) {
  const sourceCfg = loadSourceConfig({ doc, win });
  const defaultSources = buildAdapters(sourceCfg);

  const store = createEmitter({
    ready: false,
    syncing: false,
    remoteStatus: 'idle', // idle | online | offline
    remoteMetaSourceId: '',
    commit: '',
    activeSourceId: defaultSources[0] ? defaultSources[0].id : '',
    activeSourceLabel: defaultSources[0] ? defaultSources[0].label : '',
    probeMs: 0,
    probeDone: false,
    customCdnEnabled: isCustomCdnEnabled(sourceCfg),
    sources: defaultSources,
    orderedSources: defaultSources,
    meta: null,
    articles: [],
    tags: [],
    pages: [],
    stack: [],
    links: [],
    localCount: 0,
    remoteCount: 0,
    lastSyncAt: 0,
    error: null,
  });

  let metaPromise = null;
  let remoteMetaPromise = null;
  let searchIndexPromise = null;

  function applyLocalMeta(meta) {
    if (!meta) return;
    const prev = store.get();
    const articles = (meta.articles || []).map((r) => normalizeArticle({ ...r, _fromLocal: true })).sort((a, b) => b.rawDate.localeCompare(a.rawDate));
    store.set({
      meta,
      articles,
      tags: (meta.tags && meta.tags.length ? meta.tags : null) || normalizeTagsFromArticles(articles, prev.tags),
      pages: meta.pages || prev.pages,
      stack: (meta.stack && meta.stack.length ? meta.stack : prev.stack),
      links: (meta.links && meta.links.length ? meta.links : prev.links),
      localCount: articles.length,
      ready: true,
    });
  }

  function loadMeta() {
    if (metaPromise) return metaPromise;
    metaPromise = (async () => {
      try {
        const meta = await fetchJson('/meta.json', 5000, 'default');
        applyLocalMeta(meta);
        return meta;
      } catch (err) {
        // 若当前页面本身有远端 meta 已加载则不覆盖
        store.set({ ready: true, error: err.message });
        throw err;
      }
    })().catch((err) => {
      metaPromise = null;
      throw err;
    });
    return metaPromise;
  }

  let linePromise = null;
  function prepareLine({ onProgress } = {}) {
    if (linePromise) return linePromise;
    linePromise = (async () => {
      const t0 = performance.now();
      // 未启用自建 CDN 且配置了不开屏测速：直接返回默认排序
      if (!sourceCfg.probeOnBoot && !isCustomCdnEnabled(sourceCfg)) {
        store.set({ probeDone: true, activeSource: defaultSources[0] });
        return defaultSources;
      }
      try {
        const result = await probeBestLine(sourceCfg, { onProgress });
        store.set({
          probeDone: true,
          probeMs: result.latencyMs || 0,
          activeSourceId: result.winner ? result.winner.id : '',
          activeSourceLabel: result.winner ? result.winner.label : '',
          activeSource: result.winner || result.ordered[0] || null,
          orderedSources: result.ordered,
          sources: result.ordered,
        });
        return result.ordered;
      } catch {
        store.set({ probeDone: true });
        return store.get().orderedSources;
      } finally {
        store.set({ probeDurationMs: Math.round(performance.now() - t0) });
      }
    })().catch((err) => { linePromise = null; throw err; });
    return linePromise;
  }

  function syncRemote({ force = false } = {}) {
    if (remoteMetaPromise && !force) return remoteMetaPromise;
    if (force) remoteMetaPromise = null;
    store.set({ syncing: true });

    remoteMetaPromise = (async () => {
      await Promise.all([loadMeta().catch(() => {}), prepareLine().catch(() => [])]);
      try {
        const { branch } = loadSourceConfig({ doc, win });
        const srcs = store.get().orderedSources && store.get().orderedSources.length ? store.get().orderedSources : defaultSources;
        const winner = await raceJsonSources(srcs, branch || 'main');
        const { source, data: remote } = winner;
        const merged = mergeArticles(store.get().articles, remote.articles);
        store.set({
          syncing: false,
          remoteStatus: 'online',
          commit: String(remote.commit || ''),
          // 清单并发请求的胜者可能与开屏选中的正文首选线路不同。
          remoteMetaSourceId: source.id,
          remoteMeta: remote,
          articles: merged,
          tags: normalizeTagsFromArticles(merged, store.get().tags),
          localCount: merged.length,
          remoteCount: remote.articles.length,
          lastSyncAt: Date.now(),
          error: null,
        });
        return store.get();
      } catch (err) {
        store.set({ syncing: false, remoteStatus: 'offline', error: err.message || String(err), lastSyncAt: Date.now() });
        return store.get();
      }
    })().finally(() => {
      setTimeout(() => { remoteMetaPromise = null; }, 30000);
    });

    return remoteMetaPromise;
  }

  function loadSearchIndex() {
    if (searchIndexPromise) return searchIndexPromise;
    searchIndexPromise = fetchJson('/search/index.json', 5000, 'default')
      .then((data) => ({ docs: Array.isArray(data.docs) ? data.docs : [] }))
      .catch(async () => {
        await loadMeta().catch(() => {});
        return { docs: null };
      });
    return searchIndexPromise;
  }

  return { get: store.get, subscribe: store.subscribe, prepareLine, loadMeta, syncRemote, loadSearchIndex };
}
