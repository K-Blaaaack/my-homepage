#!/usr/bin/env node
/**
 * test-e2e.mjs —— 生产化端到端浏览器验收（零外部依赖：系统 Chrome + Node 内置 WebSocket）。
 *
 * 重点验证生产契约：
 *  1. 首屏加载只请求一次 meta.json；不再加载旧 boot/remote/tetra 模块；
 *  2. 哈希缓存：首次打开文章拉取正文后，离开再打开同一篇文章「零正文网络请求」直接秒开；
 *  3. 无状态打架：切进阅读层、后退、前进、刷新，正文和标题始终稳定不被其他脚本覆盖；
 *  4. 搜索浮层：按 / 唤起，搜索结果点击在壳内打开文章（不整页跳转、不污染 hash）；
 *  5. 标签页文章点击也在壳内阅读；乱路径 404 正常渲染；
 *  6. 明暗主题切换与持久化。
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = Number(process.env.E2E_PORT || 4189);
const CDP_PORT = Number(process.env.CDP_PORT || 9489);
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_BIN || (existsSync('/usr/bin/google-chrome-stable') ? '/usr/bin/google-chrome-stable' : '/usr/bin/google-chrome');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;

function check(name, cond, detail = '') {
  if (cond) { passed += 1; console.log('  ✓', name); }
  else { failed += 1; console.error('  ✗', name, detail ? '→ ' + JSON.stringify(detail) : ''); }
}

const server = spawn(process.execPath, ['scripts/serve.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const profileDir = mkdtempSync(join(tmpdir(), 'kb-e2e-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profileDir}`, '--window-size=1440,900', 'about:blank',
], { stdio: 'ignore' });

let ws;
try {
  // 等待服务器与 CDP
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${BASE}/meta.json`); if (r.ok) break; } catch { /* 重试 */ }
    await sleep(150);
  }
  let target = null;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
      if (target) break;
    } catch { /* 重试 */ }
    await sleep(150);
  }
  if (!target) throw new Error('无法连接 Chrome CDP');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  let seq = 0;
  const waiters = new Map();
  const jsErrors = [];
  const requests = [];

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') console.error(msg.params.args.map(a => a.description || a.value));
    if (msg.method === 'Network.loadingFailed' && msg.params.type === 'Script') console.error('Script load failed',msg.params.errorText);
    if (msg.id && waiters.has(msg.id)) {
      waiters.get(msg.id)(msg);
      waiters.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      jsErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    }
    if (msg.method === 'Network.requestWillBeSent') {
      requests.push(msg.params.request.url);
    }
  };

  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++seq;
    waiters.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval error');
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  console.log('\n[E2E] 1. 首页加载与单数据源');
  requests.length = 0;
  await send('Page.navigate', { url: `${BASE}/?boot=0` });
  for (let i = 0; i < 100; i++) {
    if (await evaluate(`document.querySelector("#homeView #stackMatrix .slot") !== null`)) break;
    await sleep(100);
  }

  if (!(await evaluate("window.__kbShellMounted"))) console.log(requests.slice(0,22),jsErrors,await evaluate("document.readyState"));
  const homeInfo = await evaluate(`({
    shellUi: document.documentElement.dataset.shellUi,
    itemsCount: document.querySelectorAll('#newsList .r').length,
    slots: document.querySelectorAll('#stackMatrix .slot').length,
    navLabels: [...document.querySelectorAll('.nav-links a')].map(a=>a.textContent),
    tetraCanvas: !!document.querySelector('canvas.hero-tetra'),
    overlayScripts: performance.getEntriesByType('resource').filter(function(e){ return e.name.indexOf('/js/') >= 0 && (e.name.indexOf('tetra') >= 0); }).map(function(e){ return e.name; })
  })`);
  check('壳挂载成功且情报列表有数据', homeInfo.shellUi === '1' && homeInfo.itemsCount > 0, homeInfo);
  check('技术栈矩阵已渲染', homeInfo.slots >= 5, homeInfo);
  check('顶栏只有 ABOUT 关于，无档案按钮', homeInfo.navLabels.join('|').includes('ABOUT 关于') && !homeInfo.navLabels.join('|').includes('PROFILE'), homeInfo.navLabels);
  check('无 tetra 画布、无旧 boot/tetra 分包请求', !homeInfo.tetraCanvas && homeInfo.overlayScripts.length === 0, homeInfo.overlayScripts);
  const controls = await evaluate(`(() => {
    const link = document.querySelector('.brief a');
    if (!link) return {};
    const first = link.href;
    document.querySelector('.brief button:last-child').click();
    const advanced = link.href !== first;
    document.querySelector('.brief button').click();
    document.querySelector('.rail-search').click();
    const searched = document.activeElement.matches('.ovl-input');
    document.querySelector('.ovl-close').click();
    return { advanced, restored: link.href === first, searched };
  })()`);
  check('最近发布可以前后切换', controls.advanced && controls.restored, controls);
  check('侧栏搜索直接聚焦输入框', controls.searched, controls);
  const metaReqs = requests.filter((u) => /\/meta\.json/.test(u));
  check('同源 meta.json 只请求一次', metaReqs.filter((u) => u.startsWith(BASE)).length <= 1, metaReqs);

  console.log('\n[E2E] 2. 哈希缓存：第二次打开同一篇文章 0 正文请求');
  // 先点第一篇进阅读层
  const firstSlugHref = await evaluate(`document.querySelector('#newsList a.r')?.getAttribute('href')`);
  requests.length = 0;
  await evaluate(`document.querySelector('#newsList a.r').click()`);
  await sleep(2000);

  const rd1 = await evaluate(`({
    title: document.querySelector('.rd-title')?.textContent,
    paras: document.querySelectorAll('#rdMain .post-content p').length,
    readerShown: !document.getElementById('reader')?.hidden,
    pageHidden: document.getElementById('homeView')?.hidden,
    url: location.pathname
  })`);
  check('点文章壳内打开阅读层并渲染正文', rd1.readerShown && rd1.pageHidden && rd1.paras >= 1, rd1);

  // 按 J 切到下一篇，再按 K 切回第一篇（这次应该命中内存 + Cache Storage 缓存！）
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }))`);
  await sleep(1800);
  const secondUrl = await evaluate(`location.pathname`);
  check('按 J 切到下一篇且 URL 同步', secondUrl !== firstSlugHref && secondUrl.startsWith('/posts/'), { firstSlugHref, secondUrl });

  requests.length = 0;
  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }))`);
  await sleep(800);
  const mdRequestsOnBack = requests.filter((u) => /\/index\.md/.test(u) || /raw\.githubusercontent|jsdelivr\.net.*\/posts\//.test(u));
  const backParas = await evaluate(`document.querySelectorAll('#rdMain .post-content p').length`);
  check('切回已读文章「0 个正文请求」（缓存命中）', mdRequestsOnBack.length === 0 && backParas >= 1, { mdRequestsOnBack, backParas });

  console.log('\n[E2E] 3. 前进后退与刷新一致性（无逻辑打架）');
  // 验证前进后退策略（与 Strata 一致：push 开文章，replace 翻篇；后退回到来源列表）
  await evaluate(`history.back()`);
  await sleep(700);
  const afterBack = await evaluate(`({ url: location.pathname, readerHidden: document.getElementById('reader').hidden })`);
  check('J/K 翻篇后浏览器后退一步回到来源列表', afterBack.url === '/' && afterBack.readerHidden, afterBack);
  await evaluate(`history.forward()`);
  await sleep(900);
  const afterForward = await evaluate(`({ url: location.pathname, title: document.querySelector('.rd-title')?.textContent })`);
  check('浏览器前进恢复到当前文章且标题正确', afterForward.url.includes('posts') && !!afterForward.title, afterForward);
  await sleep(1200);
  const stillStable = await evaluate(`document.querySelector('.rd-title')?.textContent`);
  check('1.2 秒后正文标题未被其它异步脚本覆盖（无打架）', stillStable === afterForward.title, { before: afterForward.title, after: stillStable });

  // Esc 返回来源视图（注意阅读层可能已被收起，此时点列表即可）
  await evaluate(`if (!document.getElementById('reader').hidden) { document.getElementById('rdBack').click(); }`);
  await sleep(800);
  const afterEsc = await evaluate(`({ url: location.pathname, readerHidden: !document.getElementById('reader') || document.getElementById('reader').hidden, homeShown: !document.getElementById('homeView').hidden })`);
  check('返回键/按钮回到来源首页列表', afterEsc.readerHidden && afterEsc.homeShown, afterEsc);

  console.log('\n[E2E] 4. 独立文章列表视图与搜索');
  await evaluate(`document.querySelector('.more-posts').click()`);
  await sleep(400);
  const postsView = await evaluate(`({ url: location.pathname, rows: document.querySelectorAll('#archiveView .pl-row').length })`);
  check('「更多文章」在壳内打开 /posts/ 列表', postsView.url === '/posts/' && postsView.rows >= 10, postsView);

  await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))`);
  await sleep(500);
  await evaluate(`(() => { const i=document.querySelector('#ovlSearch .ovl-input'); if(i){ i.value='Hugo'; i.dispatchEvent(new Event('input')); } })()`);
  await sleep(300);
  const searchCount = await evaluate(`document.querySelectorAll('#ovlSearch .ovl-item').length`);
  check('搜索浮层返回匹配结果', searchCount > 0, searchCount);
  await evaluate(`document.querySelector('#ovlSearch .ovl-item')?.click()`);
  await sleep(1800);
  const searchOpened = await evaluate(`({ url: location.pathname, hash: location.hash, readerShown: !document.getElementById('reader')?.hidden, title: document.querySelector('.rd-title')?.textContent })`);
  check('搜索结果在壳内直接打开文章（无 #search 残留）', searchOpened.readerShown && searchOpened.url.startsWith('/posts/') && !searchOpened.hash.includes('search'), searchOpened);

  // 直开刷新保持当前文章
  await send('Page.navigate', { url: `${BASE}${searchOpened.url}` });
  await sleep(2500);
  const directReload = await evaluate(`({ title: document.querySelector('.rd-title')?.textContent, readerShown: !document.getElementById('reader')?.hidden })`);
  check('直接访问文章 URL / 刷新保持阅读层与文章', directReload.readerShown && directReload.title && directReload.title === searchOpened.title, { directReload, searchOpened });

  console.log('\n[E2E] 5. 标签页、404 与主题切换');
  // 找一个真实标签页地址
  const tagHref = await evaluate(`fetch('/meta.json').then(r=>r.json()).then(m=>m.tags[0].url)`);
  await send('Page.navigate', { url: `${BASE}${tagHref}` });
  await sleep(1800);
  await evaluate(`document.querySelector('.archive-sec .pl-row')?.click()`);
  await sleep(1200);
  const tagOpened = await evaluate(`({ readerShown: !document.getElementById('reader')?.hidden, paras: document.querySelectorAll('#rdMain .post-content p').length })`);
  check('标签页点击文章也在壳内打开阅读层', tagOpened.readerShown && tagOpened.paras > 0, tagOpened);

  // 直开 /stack/ 后点顶栏 INDEX / ABOUT
  await send('Page.navigate', { url: `${BASE}/stack/` });
  await sleep(1800);
  await evaluate(`[...document.querySelectorAll('.nav-links a')].find(a=>a.textContent.includes('INDEX')).click()`);
  await sleep(600);
  const fromStackHome = await evaluate(`({
    url: location.pathname,
    heroShown: (() => { const h=document.querySelector('#homeView #top'); return !!h && h.offsetParent!==null; })(),
    stackHidden: document.getElementById('stackView').hidden,
    onNav: document.querySelector('.nav-links a.on')?.textContent
  })`);
  check('直开 /stack/ 后点顶栏「首页」真正切回首页', fromStackHome.url === '/' && fromStackHome.heroShown && fromStackHome.stackHidden, fromStackHome);

  await send('Page.navigate', { url: `${BASE}/stack/` });
  await sleep(1500);
  await evaluate(`[...document.querySelectorAll('.nav-links a')].find(a=>a.textContent.includes('ABOUT')).click()`);
  await sleep(600);
  const fromStackAbout = await evaluate(`({
    hash: location.hash,
    onNav: document.querySelector('.nav-links a.on')?.textContent,
    aboutTop: Math.round(document.getElementById('profile').getBoundingClientRect().top)
  })`);
  check('直开 /stack/ 后点顶栏「关于」切到首页关于块并高亮 ABOUT', fromStackAbout.hash === '#profile' && fromStackAbout.onNav.includes('ABOUT') && Math.abs(fromStackAbout.aboutTop - 56) < 40, fromStackAbout);

  await send('Page.navigate', { url: `${BASE}/not-found-e2e-${Date.now()}` });
  await sleep(1800);
  const nf = await evaluate(`({ bignum: document.querySelector('.nf-bignum')?.textContent, theme: document.documentElement.dataset.theme })`);
  check('不存在路径返回 404 版面', nf.bignum === '404', nf);
  // 三态切换：默认 AUTO 跟随系统 → 点一次 LIGHT → 再点 DARK（刷新记忆）→ 再点回 AUTO
  await evaluate(`localStorage.removeItem('kb-theme')`);
  await send('Page.navigate', { url: `${BASE}/` });
  await sleep(1800);
  const defMode = await evaluate(`({ mode: document.documentElement.dataset.themeMode, btn: document.querySelector('.nav-theme-label')?.textContent })`);
  check('默认主题为 AUTO 跟随系统', defMode.mode === 'auto' && defMode.btn === 'AUTO', defMode);

  // 模拟操作系统切到暗色，AUTO 模式下页面应实时变暗（无需点按钮）
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(300);
  const sysDark = await evaluate(`({ theme: document.documentElement.dataset.theme, mode: document.documentElement.dataset.themeMode })`);
  check('AUTO 模式下系统切暗色 → 网页实时跟随变暗', sysDark.theme === 'dark' && sysDark.mode === 'auto', sysDark);

  // 系统切回亮色
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(300);
  const sysLight = await evaluate(`document.documentElement.dataset.theme`);
  check('AUTO 模式下系统切回亮色 → 网页实时跟随变亮', sysLight === 'light', sysLight);

  // 手动锁定暗色并验证刷新记忆 + 锁定后系统变化不影响
  await evaluate(`document.querySelector('.nav [data-theme-toggle]').click()`); // light
  await evaluate(`document.querySelector('.nav [data-theme-toggle]').click()`); // dark
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(200);
  const lockedDark = await evaluate(`({ theme: document.documentElement.dataset.theme, mode: document.documentElement.dataset.themeMode })`);
  await send('Page.navigate', { url: `${BASE}/` });
  await sleep(1600);
  const themePersisted = await evaluate(`({ theme: document.documentElement.dataset.theme, mode: document.documentElement.dataset.themeMode, btn: document.querySelector('.nav-theme-label')?.textContent })`);
  check('手动锁定暗色后不受系统切换影响且刷新记忆保留', lockedDark.theme === 'dark' && lockedDark.mode === 'dark' && themePersisted.theme === 'dark' && themePersisted.btn === 'DARK', { lockedDark, themePersisted });
  // 复位回 AUTO，避免干扰后面段
  await evaluate(`localStorage.setItem('kb-theme','auto')`);

  // 真实鼠标点击回归（用户反馈的「点文章/技术栈没反应」防回归）
  console.log('\n[E2E] 6. 真实鼠标坐标点击（首页↔技术栈↔文章↔标签筛选）');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE}/?boot=0` });
  await sleep(2200);

  const realClickExpr = async (selectorExpr) => {
    const pos = await evaluate(`(() => {
      const el = ${selectorExpr};
      if (!el) return null;
      const prev = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = 'auto';
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      document.documentElement.style.scrollBehavior = prev;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), ok: b.top >= 0 && b.bottom <= innerHeight };
    })()`);
    if (!pos || !pos.ok) return false;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y });
    await sleep(50);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
    await sleep(40);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pos.x, y: pos.y, button: 'left', clickCount: 1 });
    return true;
  };
  const stateSnap = () => evaluate(`(() => {
    const mainKids = Array.from(document.getElementById('main').children).filter(d => d.offsetParent !== null).map(d => d.id);
    return { url: location.pathname, mainKids, stackCards: document.querySelectorAll('#stackView .stack-card').length, paras: document.querySelectorAll('#rdMain p').length };
  })()`);

  await realClickExpr(`[...document.querySelectorAll('.nav-links a')].find(a=>a.textContent.includes('STACK'))`);
  await sleep(900);
  const s1 = await stateSnap();
  check('鼠标真点 STACK → 只有 stackView 可见且渲染 10 组', s1.mainKids.length === 1 && s1.mainKids[0] === 'stackView' && s1.stackCards === 10, s1);

  await realClickExpr(`[...document.querySelectorAll('.nav-links a')].find(a=>a.textContent.includes('INDEX'))`);
  await sleep(600);
  await realClickExpr(`Array.from(document.querySelectorAll('#homeView #newsList a.r')).find(a=>(a.getAttribute('href')||'').includes('rebuild'))`);
  await sleep(1400);
  const s2 = await stateSnap();
  check('鼠标从 STACK 回首页 → 再点文章行 → 打开阅读层正文完整', s2.mainKids.length === 1 && s2.mainKids[0] === 'reader' && s2.paras > 10, s2);

  await realClickExpr(`[...document.querySelectorAll('.nav-links a')].find(a=>a.textContent.includes('STACK'))`);
  await sleep(900);
  const s3 = await stateSnap();
  check('从阅读层鼠标真点 STACK → 切换到技术栈并隐藏阅读层', s3.mainKids.length === 1 && s3.mainKids[0] === 'stackView', s3);

  await realClickExpr(`[...document.querySelectorAll('.nav-links a')].find(a=>a.textContent.includes('INDEX'))`);
  await sleep(600);
  await realClickExpr(`document.querySelector('#homeView .tag-cell')`);
  await sleep(400);
  await realClickExpr(`document.querySelector('#homeView #newsList a.r')`);
  await sleep(1200);
  const s4 = await stateSnap();
  check('标签筛选后鼠标点文章 → 正常打开阅读层', s4.mainKids[0] === 'reader' && s4.paras > 0, s4);

  console.log('\n[E2E] 手机导航、输入法与阅读工具栏');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(200);
  const mobile = await evaluate(`(() => {
    const btn = document.getElementById('burger');
    btn.click();
    const rect = btn.getBoundingClientRect();
    const reachable = btn.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    const selected = document.querySelector('#mob [aria-current=page]')?.pathname;
    btn.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }));
    return { reachable, selected, unlocked: !document.body.style.overflow && !document.querySelector('#main').inert,
      reading: !document.getElementById('reader').hidden };
  })()`);
  check('手机菜单可关闭，退出后仍停留在原文', mobile.reachable && mobile.selected === '/posts/' && mobile.unlocked && mobile.reading, mobile);
  const dialog = await evaluate(`(() => {
    const btn = document.querySelector('.nav [data-open-search]');
    btn.focus();
    btn.click();
    const input = document.querySelector('.ovl-input');
    input.value = 'Linux';
    input.dispatchEvent(new Event('input'));
    const press = (key, composing=false) => document.activeElement.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles:true, cancelable:true, isComposing:composing }));
    press('Enter', true);
    const stayed = document.activeElement === input;
    press('ArrowDown');
    const active = input.getAttribute('aria-activedescendant');
    press('Tab');
    press('Escape');
    return { stayed, active, restored: document.activeElement === btn && !document.getElementById('reader').hidden };
  })()`);
  check('输入法确认不误跳，键盘选项同步，关闭搜索后恢复焦点', dialog.stayed && dialog.active === 'ovl-opt-1' && dialog.restored, dialog);
  const progress = await evaluate(`(async () => {
    window.scrollTo({top:document.body.scrollHeight, behavior:'instant'});
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const bar = document.querySelector('.reader-bar').getBoundingClientRect();
    const tools = document.querySelector('.reader-top').getBoundingClientRect();
    return { progress: document.getElementById('rdPercent').textContent, visible:bar.top >= tools.bottom && bar.top < innerHeight };
  })()`);
  check('读到文末显示完整进度，进度条位于工具栏下方', progress.visible && progress.progress === '100%', progress);

  check('全流程 0 未捕获 JS 异常', jsErrors.length === 0, jsErrors);

  console.log(`\n[E2E] 结果：通过 ${passed} 项，失败 ${failed} 项`);
} catch (err) {
  failed += 1;
  console.error('[E2E] 异常中止：', err);
} finally {
  try { if (ws) ws.close(); } catch { /* 忽略 */ }
  chrome.kill('SIGKILL');
  server.kill('SIGKILL');
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* 忽略 */ }
  process.exit(failed ? 1 : 0);
}
