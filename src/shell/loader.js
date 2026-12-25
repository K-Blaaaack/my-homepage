/**
 * loader.js —— 《明日方舟：终末地》官网同款开屏逻辑（源码级复刻 + 线路优选任务接入）。
 *
 * 官网机制对应关系：
 *  1. tasks 数组并发执行，真实完成一项才 h(M+1)；15s 超时强制放行（兜底不黑屏）。
 *  2. 弹簧物理（stiffness:120, damping:20）驱动百分比数字平滑滚动，而非跳变。
 *  3. 背景随进度从 blur(8px) → blur(0) 逐渐对焦清晰。
 *  4. 读数组件跟随进度头移动（横屏跟随顶端 top: (100-pct)%），官网同样的交互细节。
 *  5. M >= Z（全部任务就绪）→ 加 .is-leaving：黄幕 scaleX(0→1) 横扫全屏（0.6s 曲线 1,0,.7,1）
 *     → 延迟后整体淡出（1s）→ 1.5s 后 loaded 状态广播 → 2.4s 后 onFinished 移除节点。
 *  6. 把「开屏线路优选（prepareLine）」作为第 1 个真实 task：全部任务在后台并发跑，
 *     开屏进度真实反映 CDN 选线 / 数据就绪 / 字体与首屏资源就位。
 */

export function runLoader({ doc = document, win = window, dataLayer = null } = {}) {
  const loader = doc.getElementById('loader');
  const mainWrap = doc.getElementById('mainWrap') || doc.querySelector('.main-wrap');
  const bar = doc.getElementById('loaderBar');
  const readout = doc.getElementById('loaderReadout');
  const valEl = doc.getElementById('loaderVal');
  const bgEl = doc.getElementById('loaderBg');
  const statusEl = doc.getElementById('loaderStatus');
  const lineEl = doc.getElementById('loaderLine');

  function revealImmediately() {
    doc.documentElement.classList.add('prts-skip');
    if (loader) loader.style.display = 'none';
    if (mainWrap) mainWrap.style.opacity = '1';
    doc.body.style.overflow = '';
    try { win.sessionStorage.setItem('boot:seen', '1'); } catch { /* 忽略 */ }
  }

  if (!loader) {
    if (mainWrap) mainWrap.style.opacity = '1';
    return { done: Promise.resolve() };
  }

  let seen = false;
  try { seen = win.sessionStorage.getItem('boot:seen') === '1'; } catch { /* 忽略 */ }
  const params = new URLSearchParams(win.location.search);
  const mode = params.get('boot');
  const forceReplay = mode === '1' || mode === 'debug';
  const reduced = win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // 构建真实任务列表（所有任务并发跑）
  const tasks = [];

  // 任务 1：线路优选（启用 CDN / probeOnBoot 时做真实测速；否则快速完成）
  tasks.push(() => {
    if (!dataLayer || !dataLayer.prepareLine) return Promise.resolve();
    return dataLayer.prepareLine({
      onProgress: (ev) => {
        if (ev.phase === 'node-ok' && lineEl && ev.ms < 1500) {
          lineEl.textContent = `LINE PROBE · ${ev.label} · ${ev.ms}ms`;
        }
      },
    }).then((ordered) => {
      const st = dataLayer.get();
      const label = st.activeSourceLabel || (ordered && ordered[0] && ordered[0].label) || 'Default CDN';
      const ms = st.probeMs ? `${st.probeMs}ms` : '';
      if (lineEl) lineEl.textContent = `CDN LINE · ${label} ${ms}`.trim();
      if (statusEl) statusEl.textContent = 'Connecting...';
      doc.documentElement.dataset.bootCdn = label;
      return label;
    });
  });

  // 任务 2：本地文章清单就绪（开屏拉完本地清单，揭幕后列表已是真实数据）
  tasks.push(() => {
    if (!dataLayer || !dataLayer.loadMeta) return Promise.resolve();
    return dataLayer.loadMeta().catch(() => {}).then(() => {});
  });

  // 任务 3：首屏图纸对象解码 + 字体就绪（有上限超时，不卡慢设备）
  tasks.push(() => {
    const fontsReady = (doc.fonts && doc.fonts.ready) ? Promise.race([doc.fonts.ready, sleep(1500)]) : Promise.resolve();
    const dg = doc.getElementById('heroDiagram');
    const svgReady = new Promise((resolve) => {
      if (!dg) { resolve(); return; }
      if (dg.contentDocument && dg.contentDocument.readyState === 'complete') { resolve(); return; }
      const t = setTimeout(resolve, 1200);
      dg.addEventListener('load', () => { clearTimeout(t); resolve(); }, { once: true });
    });
    return Promise.all([fontsReady, svgReady]);
  });

  const total = Math.max(1, tasks.length);
  let completed = 0;
  let disposed = false;

  // reducedMotion / 同会话已看过（非强制重播）：直接放行，但后台仍执行所有真实预热任务！
  if (reduced || ((seen || mode === '0') && !forceReplay)) {
    for (const t of tasks) { try { Promise.resolve().then(t).catch(() => {}); } catch { /* 忽略 */ } }
    revealImmediately();
    return { done: Promise.resolve() };
  }

  // 非首页（理论上 loader 只在首页输出）或非横竖屏皆可
  doc.body.style.overflow = 'hidden';
  if (mainWrap) mainWrap.style.opacity = '1'; // 官网底下页面已就位，扫黄幕拉开后直接露出

  // 弹簧物理参数：与官网一致 stiffness:120, damping:20
  const stiffness = 120;
  const damping = 20;
  let pos = 0;      // 当前显示百分比（0..100）
  let vel = 0;
  let rafId = 0;
  let lastT = performance.now();
  let targetPct = 0;
  let leavingStarted = false;

  const isPortrait = () => win.innerHeight >= win.innerWidth;

  function paint(pct) {
    const clamped = Math.max(0, Math.min(100, pct));
    if (bar) {
      if (isPortrait()) {
        bar.style.width = `${clamped}%`;
        bar.style.height = '100%';
      } else {
        // 官网方向：从屏幕顶部往下充填，0% 时高度 0，100% 时满屏
        bar.style.height = `${clamped}%`;
        bar.style.width = '100%';
      }
    }
    if (readout) {
      if (isPortrait()) {
        // 竖屏：横向从左往右，读数在进度前沿右侧
        readout.style.left = `${clamped}%`;
        readout.style.top = '0';
      } else {
        // 横屏：纵向从上往下，读数跟随前沿向下移动（top = pct%）
        readout.style.top = `${clamped}%`;
        readout.style.marginLeft = '';
      }
    }
    if (valEl) valEl.textContent = String(Math.min(100, Math.max(0, parseInt(String(clamped), 10) || 0)));
    if (bgEl) bgEl.style.filter = `blur(${Math.max(0, 8 - (clamped / 100) * 8).toFixed(2)}px)`;
  }

  function loop(now) {
    if (disposed) return;
    const dt = Math.min(0.05, (now - lastT) / 1000); // 限制单帧步长防后台切回爆炸
    lastT = now;
    // 半隐式欧拉积分（Framer Motion spring 同原理）
    const force = (targetPct - pos) * stiffness;
    const dampingForce = -damping * vel;
    vel += (force + dampingForce) * dt;
    pos += vel * dt;
    paint(pos);

    if (!leavingStarted && Math.abs(targetPct - pos) < 0.08 && Math.abs(vel) < 0.15 && targetPct >= 99.99) {
      startLeaving();
      return;
    }
    if (!leavingStarted || pos < 99.9) {
      rafId = win.requestAnimationFrame(loop);
    }
  }

  function startLeaving() {
    if (leavingStarted) return;
    leavingStarted = true;
    paint(100);
    if (statusEl) statusEl.textContent = 'Ready';
    loader.classList.add('is-leaving');

    // 官网节奏：1500ms 后标记 loaded（同时揭开底层可交互），2400ms 后彻底移除
    setTimeout(() => {
      doc.documentElement.classList.add('prts-skip');
      loader.style.display = 'none';
      doc.body.style.overflow = '';
      try { win.sessionStorage.setItem('boot:seen', '1'); } catch { /* 忽略 */ }
      doc.dispatchEvent(new CustomEvent('kb:boot-loaded'));
    }, 1500);
    setTimeout(() => {
      if (loader.parentNode) loader.parentNode.removeChild(loader);
      disposed = true;
    }, 2400);
  }

  // 启动每个真实任务
  for (const runTask of tasks) {
    Promise.resolve()
      .then(runTask)
      .catch(() => { /* 单个任务失败按完成处理，避免卡死 */ })
      .finally(() => {
        if (disposed) return;
        completed = Math.min(total, completed + 1);
        targetPct = (completed / total) * 100;
        if (lineEl && completed < total) {
          lineEl.textContent = `LOADING · ${completed} / ${total} TASKS`;
        }
      });
  }

  // 最小开场展示 800ms（避免极快网络下开屏一闪而过），之后任务齐了就立刻离开
  // 若任务都已完成但弹簧还没推进，定时器会推进 targetPct
  setTimeout(() => {
    // 如果 15 秒还没完成所有任务，强制 targetPct = 100 离场（官网 15s 兜底）
  }, 15000);
  const hardTimeout = setTimeout(() => {
    targetPct = 100;
    if (!leavingStarted) startLeaving();
  }, 15000);
  win.addEventListener('beforeunload', () => clearTimeout(hardTimeout), { once: true });

  paint(0);
  rafId = win.requestAnimationFrame(loop);

  function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
  return { cancel: () => { disposed = true; win.cancelAnimationFrame(rafId); } };
}
