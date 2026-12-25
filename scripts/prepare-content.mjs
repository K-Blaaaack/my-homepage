#!/usr/bin/env node
/**
 * prepare-content.mjs —— 构建前自动准备内容仓库（本地开发与 Cloudflare Pages / GitHub CI 通用）。
 *
 * 查找顺序：
 *  1. 环境变量 CONTENT_DIR 指向的目录已存在 → 直接用；
 *  2. 同级 ../articles 存在（本地双仓开发）→ 用它；
 *  3. .cache/content 已存在且包含 posts → 直接复用（可加 CONTENT_REFRESH=1 强制更新）；
 *  4. 以上都没有 → 自动拉取：
 *     先尝试 git clone --depth 1（20s 超时），超时/失败自动回退到 GitHub zip 包下载 + 纯 Node 内置 zlib 解压。
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';

const ROOT = process.cwd();
const REPO = process.env.CONTENT_REPO || 'K-Blaaaack/articles';
const BRANCH = process.env.CONTENT_BRANCH || 'main';

function isContentRepo(dir) {
  return !!dir && fs.existsSync(dir) && (fs.existsSync(path.join(dir, 'posts')) || fs.existsSync(path.join(dir, 'meta.json')));
}

const envDir = process.env.CONTENT_DIR ? path.resolve(ROOT, process.env.CONTENT_DIR) : null;
if (envDir) {
  if (isContentRepo(envDir)) {
    console.log(`[content] 使用 CONTENT_DIR: ${envDir}`);
    process.exit(0);
  }
  console.error(`[content] 指定的 CONTENT_DIR 不存在或不是内容仓库: ${envDir}`);
  process.exit(1);
}

const sibling = path.resolve(ROOT, '..', 'articles');
if (isContentRepo(sibling)) {
  console.log(`[content] 使用同级内容仓库: ${sibling}`);
  process.exit(0);
}

const cacheDir = path.join(ROOT, '.cache', 'content');
if (process.env.CONTENT_REFRESH !== '1' && isContentRepo(cacheDir)) {
  console.log(`[content] 使用缓存内容仓库: ${cacheDir}`);
  process.exit(0);
}

fs.mkdirSync(path.dirname(cacheDir), { recursive: true });
fs.rmSync(cacheDir, { recursive: true, force: true });

// 方案 1：git clone（带超时）
console.log(`[content] 尝试 git clone ${REPO}@${BRANCH} …`);
const clone = spawnSync('git', ['clone', '--depth', '1', '--branch', BRANCH, `https://github.com/${REPO}.git`, cacheDir], {
  stdio: 'inherit',
  timeout: 12000,
});
if (clone.status === 0 && isContentRepo(cacheDir)) {
  console.log('[content] git clone 成功');
  process.exit(0);
}

// 方案 2：下载 zip（codeload 优先，api.github.com 兜底），纯 Node 解压（兼容无 unzip 环境）
fs.rmSync(cacheDir, { recursive: true, force: true });

/** 极简 ZIP 读取（支持 stored=0 与 deflate=8） */
function extractZip(buffer, destDir) {
  // End of Central Directory: 0x06054b50
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP 结构无效（找不到 EOCD）');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);

  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP central directory 损坏');
    const method = buffer.readUInt16LE(offset + 10);
    const compSize = buffer.readUInt32LE(offset + 20);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const rawName = buffer.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;

    // local header: 30 + nameLen + extraLen
    const lNameLen = buffer.readUInt16LE(localOffset + 26);
    const lExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compSize);
    const content = method === 0 ? compressed : method === 8 ? zlib.inflateRawSync(compressed) : null;
    if (!content) continue;

    // 去掉 zip 顶层目录 `<owner>-<repo>-<sha>/`
    const relParts = rawName.replace(/\\/g, '/').split('/').filter(Boolean);
    relParts.shift();
    if (!relParts.length) continue;
    if (relParts.some((p) => p === '..')) continue; // 防 Zip Slip
    const dest = path.join(destDir, ...relParts);
    if (rawName.endsWith('/')) {
      fs.mkdirSync(dest, { recursive: true });
    } else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, content);
    }
  }
}

async function downloadZip(url) {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(45000), headers: { 'User-Agent': 'kblack-build' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

const zipUrls = [
  // 实测 api.github.com 在国内直连比 codeload 稳定得多，放第一位
  `https://api.github.com/repos/${REPO}/zipball/${BRANCH}`,
  `https://codeload.github.com/${REPO}/zip/refs/heads/${BRANCH}`,
];

let buf = null;
for (const url of zipUrls) {
  try {
    console.log(`[content] 下载 zip: ${url}`);
    buf = await downloadZip(url);
    break;
  } catch (err) {
    console.warn(`[content] 下载失败（继续尝试下一源）: ${err.message}`);
  }
}
if (!buf) {
  console.error('[content] 所有下载源均失败');
  process.exit(1);
}

fs.mkdirSync(cacheDir, { recursive: true });
extractZip(buf, cacheDir);

if (!isContentRepo(cacheDir)) {
  console.error(`[content] 解压后未找到文章目录: ${cacheDir}`);
  process.exit(1);
}
console.log(`[content] zip 解压完成 → ${cacheDir}`);
