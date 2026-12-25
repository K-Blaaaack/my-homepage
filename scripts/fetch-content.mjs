#!/usr/bin/env node
// fetch-content.mjs —— 兼容 Cloudflare Pages 构建命令，转发到 prepare-content.mjs（zip 优先、支持缓存）
import { spawnSync } from 'node:child_process';

const res = spawnSync(process.execPath, ['scripts/prepare-content.mjs'], {
  stdio: 'inherit',
  env: process.env,
});
process.exit(res.status || 0);
