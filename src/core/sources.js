/**
 * sources.js —— 内容源 / CDN 适配与线路优选层。
 *
 * 支持源类型（kind）：
 *  - 'custom'       ：自建文章 CDN 服务器，默认 `{base}/{ref}/{path}`，也可用 urlTemplate 自定义：
 *                     占位符 {base} {owner} {repo} {ref} {path} {slug}
 *  - 'jsdelivr'     ：jsDelivr 标准 `{base}/gh/{owner}/{repo}@{ref}/{path}`（自建 CDN 若兼容 jsDelivr 协议也可用此 kind）
 *  - 'github-raw'   ：GitHub Raw `{base}/{owner}/{repo}/{ref}/{path}`（仅兜底）
 *  - 'github-proxy' ：GitHub 代理加速 `{base}/https://raw.githubusercontent.com/{owner}/{repo}/{ref}/{path}`
 *
 * 配置（构建时写入 <script id="kb-sources" type="application/json">，来自 data/site.toml [cdn] 段）：
 * {
 *   ownerRepo: "K-Blaaaack/articles",
 *   branch: "main",
 *   probeOnBoot: true,             // 开屏时是否真实测速选定线路
 *   custom: { id, name, kind, base, urlTemplate },   // 主自建 CDN（可选）
 *   nodes: [ { id, name, base, kind?, urlTemplate? } ], // 多个自建 CDN 节点（可选）
 *   sources: [ ... ],              // 公共加速源列表（jsDelivr 四节点等）
 * }
 */

export const DEFAULT_CONFIG = {
  ownerRepo: 'K-Blaaaack/articles',
  branch: 'main',
  probeOnBoot: true,
  custom: null,
  customTemplate: '',
  nodes: [],
  sources: [
    { id: 'jsdelivr', label: 'jsDelivr 主站', kind: 'jsdelivr', base: 'https://cdn.jsdelivr.net' },
    { id: 'jsdelivr-fastly', label: 'Fastly 节点', kind: 'jsdelivr', base: 'https://fastly.jsdelivr.net' },
    { id: 'jsdelivr-gcore', label: 'Gcore 节点', kind: 'jsdelivr', base: 'https://gcore.jsdelivr.net' },
    { id: 'jsdelivr-cf', label: 'Cloudflare 节点', kind: 'jsdelivr', base: 'https://testingcf.jsdelivr.net' },
    { id: 'github-raw', label: 'GitHub Raw 兜底', kind: 'github-raw', base: 'https://raw.githubusercontent.com', fallbackOnly: true },
  ],
};

function encodePathPart(p) {
  // 先 decode 再 encode，保证中文与特殊字符都是标准 UTF-8 百分号编码
  let raw = String(p || '');
  try { raw = decodeURIComponent(raw); } catch { /* 忽略非法转义 */ }
  return raw.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}

export function createSourceAdapter(def, cfg = DEFAULT_CONFIG) {
  const base = String(def.base || '').replace(/\/+$/, '');
  const [owner, repo] = String(def.ownerRepo || cfg.ownerRepo || DEFAULT_CONFIG.ownerRepo).split('/');
  const kind = def.kind || (base.includes('jsdelivr') ? 'jsdelivr' : 'custom');

  function fillTemplate(template, ref, relPath, slug = '') {
    return String(template)
      .replaceAll('{base}', base)
      .replaceAll('{owner}', owner)
      .replaceAll('{repo}', repo)
      .replaceAll('{ref}', encodeURIComponent(ref || cfg.branch))
      .replaceAll('{path}', encodePathPart(relPath))
      .replaceAll('{slug}', encodeURIComponent(slug || ''));
  }

  const urlFor = (ref, relPath, slug = '') => {
    const tpl = def.urlTemplate || (kind === 'custom' ? (def.template || cfg.customTemplate) : '');
    if (tpl) return fillTemplate(tpl, ref, relPath, slug);
    if (kind === 'github-raw') return `${base}/${owner}/${repo}/${encodeURIComponent(ref)}/${encodePathPart(relPath)}`;
    if (kind === 'github-proxy') return `${base}/https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${encodePathPart(relPath)}`;
    if (kind === 'jsdelivr') return `${base}/gh/${owner}/${repo}@${encodeURIComponent(ref)}/${encodePathPart(relPath)}`;
    // custom 默认：目录结构与仓库一致 `{base}/{ref}/{path}`
    return `${base}/${encodeURIComponent(ref)}/${encodePathPart(relPath)}`;
  };

  return {
    id: def.id || `${kind}:${base}`,
    label: def.label || def.name || base.replace(/^https?:\/\//, ''),
    kind,
    base,
    fallbackOnly: !!def.fallbackOnly,
    timeoutMs: def.timeoutMs || 4000,
    metaUrl: (ref) => urlFor(ref, 'meta.json'),
    articleUrl: (ref, slug) => urlFor(ref, `posts/${slug}/index.md`, slug),
    assetUrl: (ref, relPath, slugDir) => {
      let p = String(relPath || '').replace(/^\.\//, '');
      if (!p.startsWith('posts/')) p = `posts/${slugDir || ''}/${p}`.replace(/([^:]\/)\/+/g, '$1');
      return urlFor(ref, p);
    },
  };
}

export function loadSourceConfig({ doc = document, win = window } = {}) {
  const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));

  try {
    const el = doc.getElementById('kb-sources');
    if (el && el.textContent.trim()) {
      const injected = JSON.parse(el.textContent);
      if (injected.ownerRepo) cfg.ownerRepo = injected.ownerRepo;
      if (injected.branch) cfg.branch = injected.branch;
      if (typeof injected.probeOnBoot === 'boolean') cfg.probeOnBoot = injected.probeOnBoot;
      if (injected.custom) cfg.custom = injected.custom;
      if (injected.customTemplate) cfg.customTemplate = injected.customTemplate;
      if (Array.isArray(injected.nodes)) cfg.nodes = injected.nodes;
      if (Array.isArray(injected.sources) && injected.sources.length) cfg.sources = injected.sources;
      if (injected.disableRawFallback) cfg.sources = cfg.sources.filter((s) => s.kind !== 'github-raw');
    }
  } catch (err) {
    if (typeof console !== 'undefined') console.warn('[sources] 配置解析失败，使用默认源', err);
  }

  // 兼容旧的 html data-content-base
  try {
    const htmlBase = doc && doc.documentElement && doc.documentElement.getAttribute('data-content-base');
    if (!cfg.custom && htmlBase && !/jsdelivr/i.test(htmlBase)) {
      cfg.custom = { id: 'legacy-base', name: '自定义源', base: htmlBase, kind: 'custom' };
    }
  } catch { /* 忽略 */ }

  // URL 参数 ?cdn=... 临时灰度测试（仅当次会话有效，可用 ?cdn=off 清除）
  try {
    const u = new URL(win.location.href);
    const p = u.searchParams.get('cdn');
    if (p === 'off') win.sessionStorage.removeItem('kb:probe-custom');
    else if (p) {
      win.sessionStorage.setItem('kb:probe-custom', JSON.stringify({
        base: p, urlTemplate: u.searchParams.get('cdn_tpl') || '', kind: u.searchParams.get('cdn_kind') || 'custom',
      }));
    }
    const saved = win.sessionStorage.getItem('kb:probe-custom');
    if (saved) {
      const o = JSON.parse(saved);
      if (o && o.base) {
        cfg.custom = { id: 'url-custom', name: '测试CDN', kind: o.kind, base: o.base, urlTemplate: o.urlTemplate };
      }
    }
  } catch { /* 忽略 */ }

  return cfg;
}

/** 是否启用了自建 CDN（决定是否在开屏做线路优选） */
export function isCustomCdnEnabled(cfg) {
  return !!(cfg.custom && cfg.custom.base) || (Array.isArray(cfg.nodes) && cfg.nodes.some((n) => n && n.base));
}

/** 生成候选适配器列表：自建 CDN 节点全部排在公共源之前 */
export function buildAdapters(cfg) {
  const list = [];
  const push = (def) => {
    if (!def || !def.base) return;
    const ad = createSourceAdapter(def, cfg);
    if (!list.some((x) => x.base === ad.base && x.kind === ad.kind)) list.push(ad);
  };
  for (const n of cfg.nodes || []) push({ ...n, kind: n.kind || 'custom' });
  if (cfg.custom) push({ ...cfg.custom, kind: cfg.custom.kind || 'custom' });
  for (const s of cfg.sources || []) push(s);
  return list;
}

async function measureLatency(adapter, branch, timeoutMs = 2500) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // 轻量探针：拉 meta.json 的前几百字节或直接 GET（jsDelivr 无压缩 meta 只有几 KB，开销极小）
    const res = await fetch(adapter.metaUrl(branch), {
      cache: 'no-store',
      credentials: 'omit',
      mode: 'cors',
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await res.text(); // 必须读完响应体才算真实线路可用
    return Math.max(1, Math.round(performance.now() - t0));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 真实测速选线（开屏时调用）：
 *  - 自建 CDN 启用时：自建节点之间先比，若全部可用则优先选延迟最低的自建节点；若全部超时/失败，自动回退到公共加速源。
 *  - 并发同时探测自建节点和公共加速源，缩短总等待时间。
 */
export async function probeBestLine(cfg, { onProgress } = {}) {
  const all = buildAdapters(cfg);
  const primaryCandidates = all.filter((a) => !a.fallbackOnly);
  const rawFallback = all.filter((a) => a.fallbackOnly);

  if (onProgress) onProgress({ phase: 'start', total: primaryCandidates.length });

  const tasks = primaryCandidates.map(async (adapter) => {
    try {
      const ms = await measureLatency(adapter, cfg.branch || 'main', 2600);
      if (onProgress) onProgress({ phase: 'node-ok', id: adapter.id, label: adapter.label, ms });
      return { adapter, ms, ok: true };
    } catch {
      if (onProgress) onProgress({ phase: 'node-fail', id: adapter.id, label: adapter.label });
      return { adapter, ms: Infinity, ok: false };
    }
  });

  const settled = await Promise.all(tasks);
  const okCustom = settled.filter((r) => r.ok && (r.adapter.kind === 'custom'));
  const okAll = settled.filter((r) => r.ok).sort((a, b) => a.ms - b.ms);

  // 有自建 CDN 可用时优先用延迟最低的自建 CDN；否则用最快的公共节点
  const chosen = (isCustomCdnEnabled(cfg) && okCustom.length) ? okCustom.sort((a, b) => a.ms - b.ms)[0] : okAll[0];

  if (chosen) {
    const ranked = okAll.map((r) => r.adapter);
    // 把选中的线路排到第一位，其余可用源作为热备，raw 兜底放最后
    const ordered = [chosen.adapter, ...ranked.filter((a) => a.id !== chosen.adapter.id), ...rawFallback];
    return { winner: chosen.adapter, latencyMs: chosen.ms, ordered, results: settled };
  }

  // 全部失败：仍返回有序列表供后续重试
  return { winner: null, latencyMs: null, ordered: all, results: settled };
}
