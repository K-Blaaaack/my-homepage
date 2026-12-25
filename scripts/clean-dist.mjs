#!/usr/bin/env node
// clean-dist.mjs —— 全量干净构建前清空 dist/（只清理构建产物目录）
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.cwd(), 'dist');
if (dist.endsWith(`${path.sep}dist`)) {
  fs.rmSync(dist, { recursive: true, force: true });
  console.log('[clean] dist/ 已清空');
}
