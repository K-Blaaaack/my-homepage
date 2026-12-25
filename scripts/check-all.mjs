#!/usr/bin/env node
// check-all.mjs —— 生产门禁集合：静态契约 + 单元测试 + 构建体积 + 链接完整性 + HTML 校验。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const nodeChecks = [
  ['tokens', 'scripts/check-tokens.mjs'],
  ['links', 'scripts/check-links.mjs'],
  ['budget', 'scripts/check-budget.mjs'],
  ['url-parity', 'scripts/check-parity.mjs'],
  ['architecture', 'scripts/check-architecture.mjs'],
  ['core-unit-tests', 'scripts/test-content-cache.mjs'],
];

let failed = 0;
const summary = [];

for (const [name, file] of nodeChecks) {
  if (!existsSync(file)) { console.error(`[check] 缺少门禁脚本 ${file}`); failed = 1; continue; }
  console.log(`\n── [check] ${name} ──`);
  const res = spawnSync(process.execPath, [file], { stdio: 'inherit' });
  const ok = res.status === 0;
  summary.push({ name, ok });
  if (!ok) failed = 1;
}

console.log(`\n── [check] html-validate ──`);
if (existsSync('node_modules/.bin/html-validate')) {
  const res = spawnSync('node_modules/.bin/html-validate', ['--config', '.htmlvalidate.json', 'dist/**/*.html'], { stdio: 'inherit' });
  const ok = res.status === 0;
  summary.push({ name: 'html-validate', ok });
  if (!ok) failed = 1;
} else {
  console.log('[check] html-validate 未安装（跳过）');
}

console.log('\n[check] 门禁汇总：');
for (const s of summary) console.log(`  ${s.ok ? 'PASS' : 'FAIL'}  ${s.name}`);
console.log(failed ? '[check] FAILED' : '[check] ALL GATES PASS');
process.exit(failed);
