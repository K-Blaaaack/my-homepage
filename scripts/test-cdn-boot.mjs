#!/usr/bin/env node
/**
 * test-cdn-boot.mjs —— 终末地官网开屏 + CDN 启用时「开屏决定线路」专项验收（自带静态服务器，无 Fetch 拦截）。
 *
 * 场景：
 *  1. 配置自建快 CDN（15ms）+ 慢 CDN（350ms）：开屏播放中真实测速 → 选中「快自建CDN」→ 黄幕扫屏退场揭开首屏 → 正文从快 CDN 拉取。
 *  2. 关掉所有自建 CDN：重新开屏测速 → 自动回退公共加速节点 → 开屏正常结束。
 *  3. 抓图：桌面开屏进度中、退场扫黄幕瞬间、手机竖屏开屏。
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, statSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';

const PORT = Number(process.env.E2E_PORT || 4202);
const CDP_PORT = Number(process.env.CDP_PORT || 9525);
const FAST_CDN_PORT = 4203;
const SLOW_CDN_PORT = 4204;
const BASE = `http://127.0.0.1:${PORT}`;
const DIST = join(process.cwd(), 'dist');

let fastHits = 0;

const makeCdn = (port, delayMs, onHit) => createServer((req, res) => {
  const run = () => {
    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    let rel = decodeURIComponent(u.pathname).replace(/^\/[^/]+\//, '');
    const local = join(process.cwd(), '../articles', rel);
    if (onHit) onHit();
    if (existsSync(local) && statSync(local).isFile()) {
      const ext = extname(local).toLowerCase();
      const ct = ext === '.json' ? 'application/json' : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.jpg' ? 'image/jpeg' : 'text/markdown; charset=utf-8';
      res.writeHead(200, { 'content-type': ct, 'access-control-allow-origin': '*' });
      res.end(readFileSync(local));
    } else {
      res.writeHead(404, { 'access-control-allow-origin': '*' });
      res.end('nf');
    }
  };
  setTimeout(run, delayMs);
}).listen(port);

const fastServer = makeCdn(FAST_CDN_PORT, 15, () => { fastHits += 1; });
const slowServer = makeCdn(SLOW_CDN_PORT, 350, null);

let activeSourcesJson = '';
const customSourcesJson = JSON.stringify({
  ownerRepo: 'K-Blaaaack/articles',
  branch: 'main',
  probeOnBoot: true,
  custom: { id: 'fast-cdn', name: '自建加速CDN', kind: 'custom', base: `http://127.0.0.1:${FAST_CDN_PORT}`, urlTemplate: '{base}/{ref}/{path}' },
  nodes: [{ id: 'slow-cdn', name: '备用慢CDN', kind: 'custom', base: `http://127.0.0.1:${SLOW_CDN_PORT}`, urlTemplate: '{base}/{ref}/{path}' }],
});
activeSourcesJson = customSourcesJson;

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.xml': 'application/xml' };

const siteServer = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = join(DIST, urlPath);
  try {
    if (statSync(file).isDirectory()) file = join(file, 'index.html');
  } catch {
    if (!extname(file)) file = join(DIST, '404.html');
  }
  try {
    let buf = readFileSync(file);
    const ext = extname(file).toLowerCase();
    if (ext === '.html') {
      let html = buf.toString('utf8').replace(/<script id="kb-sources"[^>]*>[\s\S]*?<\/script>/,
        `<script id="kb-sources" type="application/json">${activeSourcesJson}</script>`);
      // 测试预演：确保每次开屏都重新播放
      res.writeHead(file.endsWith('404.html') ? 404 : 200, { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(html);
      return;
    }
    res.writeHead(200, { 'content-type': types[ext] || 'application/octet-stream' });
    res.end(buf);
  } catch {
    res.writeHead(404);
    res.end('404');
  }
}).listen(PORT);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log('  ✓', name); }
  else { failed++; console.log('  ✗', name, JSON.stringify(detail)); }
};

const prof = mkdtempSync(join(tmpdir(), 'kb-cdnboot-'));
const chrome = spawn(process.env.CHROME_BIN || '/usr/bin/google-chrome-stable', [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${prof}`, '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  await sleep(800);
  let target = null;
  for (let i = 0; i < 50; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json(); target = l.find((t) => t.type === 'page'); if (target) break; } catch {}
    await sleep(150);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });

  let seq = 0;
  const waiters = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiters.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const shot = async (file) => {
    const s = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(file, Buffer.from(s.result.data, 'base64'));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  const outDir = prof;
  console.log('[CDN-BOOT] 1. 开屏测速选中延迟最低的自建 CDN，并按终末地官网黄幕退场');
  await send('Page.navigate', { url: `${BASE}/?boot=1` });

  // 轮询抓拍开屏进度中段（黄色进度条 + 大号读数）
  let caughtLoading = false;
  for (let i = 0; i < 20; i++) {
    await sleep(100);
    const st = await evaluate(`(() => { const l=document.getElementById('loader'); if(!l || l.classList.contains('is-leaving')) return null; return { pct: document.getElementById('loaderVal')?.textContent, w: document.getElementById('loaderBar')?.style.height }; })()`);
    if (st && parseInt(st.pct || '0', 10) >= 15 && parseInt(st.pct || '0', 10) < 95) {
      await shot(join(outDir, 'boot-loading.png'));
      caughtLoading = true;
      break;
    }
  }

  let caughtLeaving = false;
  for (let i = 0; i < 40; i++) {
    const leaving = await evaluate(`!!document.querySelector('#loader.is-leaving')`);
    if (leaving) {
      await sleep(500);
      await shot(join(outDir, 'boot-sweep.png'));
      caughtLeaving = true;
      break;
    }
    await sleep(100);
  }
  await sleep(2800);

  const bootInfo = await evaluate(`({
    bootCdn: document.documentElement.dataset.bootCdn,
    activeSourceId: window.__kb.dataLayer.get().activeSourceId,
    firstSourceId: window.__kb.dataLayer.get().orderedSources[0]?.id,
    metaSourceId: window.__kb.dataLayer.get().remoteMetaSourceId,
    probeMs: window.__kb.dataLayer.get().probeMs,
    loaderRemoved: !document.getElementById('loader')
  })`);
  check('抓到了开屏真实进度读数画面', caughtLoading);
  check('抓到了黄色扫幕退场动画', caughtLeaving);
  check('开屏后遮罩被完全移除（无残留）', bootInfo.loaderRemoved === true, bootInfo);
  check('开屏选线选中了延迟最低的快自建 CDN（而非 350ms 的慢节点）', bootInfo.activeSourceId === 'fast-cdn', bootInfo);
  check('清单同步后首选线路仍与开屏测速一致', bootInfo.metaSourceId && bootInfo.firstSourceId === bootInfo.activeSourceId, bootInfo);

  console.log('[CDN-BOOT] 2. 正文确实从选中的自建 CDN 拉取');
  await evaluate(`(() => {
    const a = [...document.querySelectorAll('#newsList a.r')].find(x => (x.getAttribute('href')||'').includes('rebuild-without-hugo'));
    a.click();
  })()`);
  await sleep(3000);
  const bodyInfo = await evaluate(`({
    paras: document.querySelectorAll('#rdMain .post-content p').length,
    source: document.documentElement.dataset.lastBodySource
  })`);
  check('正文成功渲染（>10 段）', bodyInfo.paras > 10, bodyInfo);
  check('正文请求命中选中的自建快 CDN', fastHits > 0, { fastHits, bodyInfo });

  // 关闭自建 CDN，重新开屏
  console.log('[CDN-BOOT] 3. 自建 CDN 下线 → 开屏自动回退公共加速源');
  fastServer.close();
  slowServer.close();
  activeSourcesJson = customSourcesJson; // 仍然声明这两个自建 CDN，但它们已关机
  await send('Page.navigate', { url: `${BASE}/?boot=1` });
  await sleep(6000);

  const fallbackInfo = await evaluate(`({
    loaderGone: !document.getElementById('loader'),
    activeSourceId: window.__kb.dataLayer.get().activeSourceId,
    probeDone: window.__kb.dataLayer.get().probeDone
  })`);
  check('自建 CDN 全部下线后开屏依然正常揭开', fallbackInfo.loaderGone && fallbackInfo.probeDone, fallbackInfo);
  check('自动切换到公共加速源（不再尝试用挂掉的自建 CDN 读正文）', fallbackInfo.activeSourceId !== 'fast-cdn' && fallbackInfo.activeSourceId !== 'slow-cdn', fallbackInfo);

  // 手机竖屏开屏（不启用自建 CDN 配置，纯公共源）
  console.log('[CDN-BOOT] 4. 手机竖屏开屏布局');
  activeSourcesJson = JSON.stringify({ ownerRepo: 'K-Blaaaack/articles', branch: 'main', probeOnBoot: true });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: `${BASE}/?boot=1` });
  await sleep(600);
  await shot(join(outDir, 'boot-mobile.png'));
  check('手机端页面没有横向溢出', await evaluate('document.documentElement.scrollWidth <= innerWidth'));
  await sleep(400);

  console.log(`\n[CDN-BOOT] 通过 ${passed} 项，失败 ${failed} 项`);
} catch (err) {
  failed++;
  console.error('[CDN-BOOT] 异常：', err);
} finally {
  try { if (ws) ws.close(); } catch {}
  try { fastServer.close(); } catch {}
  try { slowServer.close(); } catch {}
  chrome.kill('SIGKILL');
  siteServer.close();
  try { rmSync(prof, { recursive: true, force: true }); } catch {}
  process.exit(failed ? 1 : 0);
}
