/**
 * Cloudflare Pages Function：/posts/:slug 兜底路由（生产版）
 *
 * 目标：
 *  - 已构建的文章：直接命中静态 HTML（由 _routes.json 限定不触发本函数，或由 next() 返回 200）；
 *  - 刚 push 到内容仓库、站点尚未重建的新文章：验证仓库里确实存在这篇 index.md，
 *    存在则返回阅读壳（HTTP 200），前端运行时用哈希缓存拉取正文渲染；
 *  - 乱输或不存在的 slug：返回真正的 HTTP 404 + 404 页面（杜绝 Soft 404 被搜索引擎收录垃圾页）。
 */

const REPO_OWNER = 'K-Blaaaack';
const REPO_NAME = 'articles';
const BRANCH = 'main';
const EDGE_CACHE_TTL = 45; // 远端存在性验证结果在边缘缓存 45 秒（避免每个访客都打 GitHub）

async function articleExistsInRepo(slug) {
  const encoded = encodeURIComponent(slug);
  // 用 jsDelivr 元数据 / raw HEAD 验证：raw 对不存在的路径返回 404，且支持快速 HEAD
  const urls = [
    `https://raw.githubusercontent.com/${REPO_OWNER}/${REPO_NAME}/${BRANCH}/posts/${encoded}/index.md`,
    `https://cdn.jsdelivr.net/gh/${REPO_OWNER}/${REPO_NAME}@${BRANCH}/posts/${encoded}/index.md`,
  ];
  for (const url of urls) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      try {
        const res = await fetch(url, { method: 'HEAD', signal: ctrl.signal, cf: { cacheTtl: EDGE_CACHE_TTL, cacheEverything: true } });
        if (res.ok) return true;
        if (res.status === 404) return false;
      } finally {
        clearTimeout(timer);
      }
    } catch { /* 尝试下一个源 */ }
  }
  return false;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);

  // 1. 先走静态资源
  const res = await next();
  if (res.status !== 404) return res;

  // 2. 非 HTML 导航请求（如 .json/.xml/.png）直接返回原始 404
  const accept = request.headers.get('accept') || '';
  const looksLikeAsset = /\.[a-z0-9]{2,5}$/i.test(url.pathname);
  if (looksLikeAsset || (accept && !accept.includes('text/html') && !accept.includes('*/*'))) return res;

  // 3. 提取 slug 并向内容仓库验证真实存在
  const m = /^\/posts\/([^/]+)\/?$/.exec(url.pathname);
  if (!m) return res;
  let slug = '';
  try { slug = decodeURIComponent(m[1]); } catch { return res; }

  const exists = await articleExistsInRepo(slug);
  if (!exists) {
    // 不存在：返回标准 404 页面与 404 状态码
    try {
      const nf = await env.ASSETS.fetch(new URL('/404.html', request.url));
      if (nf.ok) {
        return new Response(await nf.text(), {
          status: 404,
          headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
    } catch { /* 回落原始 res */ }
    return res;
  }

  // 4. 确实存在的新文章：返回 200 壳
  try {
    const shell = await env.ASSETS.fetch(new URL('/404.html', request.url));
    if (!shell.ok) return res;
    return new Response(await shell.text(), {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-kb-shell': 'runtime-article',
      },
    });
  } catch {
    return res;
  }
}
