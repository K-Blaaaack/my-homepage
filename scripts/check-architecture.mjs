#!/usr/bin/env node
/**
 * check-architecture.mjs —— 生产化架构契约门禁（替代旧 boot 阶段检查与旧 CSS 零回归检查）。
 *
 * 断言的是「四层分离、单一数据流、哈希正文缓存、资产全指纹化、无 Soft 404 假代码」。
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
if (!existsSync('dist')) { console.error('[arch] dist/ 不存在，请先运行 npm run build'); process.exit(1); }

const problems = [];
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

/* 1. 四层模块必须存在 */
for (const f of ['src/core/data.js', 'src/core/router.js', 'src/core/content.js', 'src/shell/app.js', 'src/shell/search.js', 'src/shell/loader.js', 'src/js/main.js']) {
  if (!existsSync(f)) problems.push(`缺少核心模块: ${f}`);
}

/* 2. 旧打架逻辑彻底下线 */
for (const f of ['src/js/boot.js', 'src/js/remote.js', 'src/js/tetra.js', 'src/js/shell.js']) {
  if (existsSync(f)) problems.push(`废弃模块仍存在（会造成多实例抢数据）: ${f}`);
}
const mainSrc = read('src/js/main.js');
if (/from\s+['"]\.\/boot|from\s+['"]\.\/remote|tetra|overlay\.js/.test(mainSrc)) {
  problems.push('main.js 仍在引用旧 boot / remote / tetra / overlay');
}
if (!/createDataLayer/.test(mainSrc) || !/createRouter/.test(mainSrc)) {
  problems.push('main.js 未装配 dataLayer / router');
}

/* 3. 数据层不许直接写页面正文/列表 DOM */
const dataSrc = read('src/core/data.js');
if (/innerHTML|appendChild|querySelector/.test(dataSrc)) {
  problems.push('数据层 src/core/data.js 出现了 DOM 写入（越界）');
}

/* 4. 正文层必须具备哈希缓存与 Cache Storage */
const contentSrc = read('src/core/content.js');
if (!/caches\.open/.test(contentSrc) || !/hash/.test(contentSrc)) {
  problems.push('正文层缺少按 hash 键的 Cache Storage 缓存');
}

/* 5. 产物检查：所有页面引用指纹 CSS，不允许 ?v= 查询串引用 CSS/JS */
for (const f of readdirSync('dist').filter((x) => x.endsWith('.html')).concat(['posts/index.html', '404.html'])) {
  const html = read('dist/' + f);
  if (!html) continue;
  if (/href="[^"]*\?v=/.test(html) || /src="[^"]*\?v=/.test(html)) {
    problems.push(`${f} 使用 ?v= 查询串而非内容哈希文件名引用静态资产`);
  }
}
if (existsSync('dist/css/shell.css')) {
  problems.push('存在未指纹化的 dist/css/shell.css');
}
if (existsSync('dist/swarm')) {
  problems.push('仍存在 dist/swarm 彩蛋脚本目录');
}

/* 6. Pages Functions：不允许无条件把 404 改成 200 */
const fnSrc = read('functions/posts/[[slug]].js');
if (!/articleExistsInRepo/.test(fnSrc) || !/status:\s*404/.test(fnSrc)) {
  problems.push('functions/posts/[[slug]].js 未做存在性验证或未返回真 404（Soft 404 风险）');
}

if (problems.length) {
  console.error('[arch] FAIL');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('[arch] ok · 四层分离 · 单一数据流 · hash 缓存 · 全指纹资产 · 无 Soft 404');
