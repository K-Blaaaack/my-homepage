#!/usr/bin/env node
/**
 * test-content-cache.mjs —— 数据层与正文哈希缓存层的单元测试（Node 内直接运行，无 DOM 也能测数据层）。
 */
import assert from 'node:assert/strict';
import { normalizeArticle, mergeArticles } from '../src/core/data.js';
import { parseFrontMatter } from '../src/core/content.js';
import { parseLocation, buildUrl } from '../src/core/router.js';

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log('  ✓', name);
}

ok('normalizeArticle 将路径、日期、标签归一化', () => {
  const a = normalizeArticle({ slug: 'hello-world', title: '测试', date: '2026-10-27T12:00:00+08:00', tags: ['Linux'], categories: ['内核'], reading_minutes: 5, hash: 'abc1234567890def' });
  assert.equal(a.url, '/posts/hello-world/');
  assert.equal(a.date, '2026.10.27');
  assert.equal(a.read, 5);
  assert.equal(a.label, '内核');
  assert.equal(a.hash, 'abc1234567890def');
});

ok('mergeArticles 远端同 slug 覆盖，本地独有保留（防旧缓存误删）', () => {
  const local = [{ slug: 'a', title: '本地A', date: '2026-01-01', hash: 'h1' }, { slug: 'b', title: '本地B', date: '2026-01-02', hash: 'h2' }];
  const remote = [{ slug: 'a', title: '远端新A', date: '2026-01-01', hash: 'h9' }];
  const merged = mergeArticles(local, remote);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((x) => x.slug === 'a').title, '远端新A');
  assert.equal(merged.find((x) => x.slug === 'a').hash, 'h9');
  assert.ok(merged.some((x) => x.slug === 'b'));
});

ok('parseFrontMatter 解析标量与数组', () => {
  const md = '---\ntitle: "测试标题"\ntags: [Linux, 内核]\ndraft: false\n---\n正文段落\n';
  const { data, body } = parseFrontMatter(md);
  assert.equal(data.title, '测试标题');
  assert.deepEqual(data.tags, ['Linux', '内核']);
  assert.equal(body.trim(), '正文段落');
});

ok('router URL 与状态互逆映射（中文 slug 编码安全）', () => {
  const loc1 = { pathname: '/posts/', hash: '' };
  assert.deepEqual(parseLocation(loc1), { name: 'posts' });
  assert.equal(buildUrl({ name: 'posts' }), '/posts/');

  const r = parseLocation({ pathname: '/posts/%E5%86%85%E6%A0%B8%E6%B5%8B%E8%AF%95/', hash: '' });
  assert.deepEqual(r, { name: 'article', slug: '内核测试' });
  assert.equal(buildUrl(r), '/posts/%E5%86%85%E6%A0%B8%E6%B5%8B%E8%AF%95/');

  assert.deepEqual(parseLocation({ pathname: '/', hash: '#profile' }), { name: 'about' });
  assert.equal(buildUrl({ name: 'about' }), '/#profile');
});

console.log(`[content] ${passed} 项核心单元测试全部通过`);
