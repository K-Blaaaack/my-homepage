/** rank.js —— 纯搜索打分函数（零 DOM、零状态依赖，可单测） */

const FIELD = { title: 10, tag: 5, summary: 3, body: 1 };

export function scoreDoc(doc, query) {
  if (!doc || !query) return 0;
  const q = String(query).trim().toLowerCase();
  if (!q) return 0;
  const title = String(doc.t || doc.title || '').toLowerCase();
  const tags = doc.g || doc.tags || [];
  const summary = String(doc.s || doc.summary || '').toLowerCase();
  const body = String(doc.b || doc.body || '').toLowerCase();

  let score = 0;
  if (title.includes(q)) score += FIELD.title;
  for (const tag of tags) {
    if (String(tag).toLowerCase().includes(q)) { score += FIELD.tag; break; }
  }
  if (summary.includes(q)) score += FIELD.summary;
  if (body.includes(q)) score += FIELD.body;

  // 多词查询：整串没命中时，按单词取最高分，避免「整句不匹配就 0 结果」
  if (!score && /\s/.test(q)) {
    for (const term of q.split(/\s+/)) if (term) score = Math.max(score, scoreDoc(doc, term));
  }
  return score;
}

export function rankDocs(docs, query, limit = 12) {
  if (!Array.isArray(docs) || !query) return [];
  return docs
    .map((doc) => ({ doc, score: scoreDoc(doc, query) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || String(b.doc.d || '').localeCompare(String(a.doc.d || '')))
    .slice(0, limit)
    .map((x) => ({ u: x.doc.u || '/', t: x.doc.t || '', s: x.doc.s || '', kind: 'doc', score: x.score }));
}

export function rankEntities(list, query, kind, limit = 6) {
  if (!Array.isArray(list) || !query) return [];
  const q = String(query).trim().toLowerCase();
  return list
    .filter((e) => String(e.name || e.title || '').toLowerCase().includes(q) || String(e.slug || '').toLowerCase().includes(q))
    .slice(0, limit)
    .map((e) => ({ u: e.url || '/', t: e.name || e.title || '', s: kind === 'tag' ? (e.count || 0) + ' 篇' : '', kind, score: FIELD.title }));
}

export function normalizeDocs(index, meta) {
  if (index && Array.isArray(index.docs) && index.docs.length) {
    return index.docs.map((d) => ({ u: d.u || '/', t: d.t || '', g: d.g || [], s: d.s || '', b: d.b || '', d: d.d || '' }));
  }
  if (meta && Array.isArray(meta.articles)) {
    // 索引缺失时降级为清单过滤（契约 §5.2「索引失败 → 清单本地过滤」）
    return meta.articles.map((a) => ({ u: a.url || '/', t: a.title || '', g: a.tags || [], s: a.summary || '', b: '', d: a.date || '' }));
  }
  return [];
}

