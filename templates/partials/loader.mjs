/**
 * 开屏加载器：复刻《明日方舟：终末地》官网 Loading 视觉与退场机制
 * - 字标使用本站专属方形主字标（K-Black的小破站 · LITTLE WEBSITE）
 * - 横屏左缘竖向黄进度条 / 竖屏底部横向黄进度条，读数带弹簧物理跟随
 * - 退场：黄色横扫全屏（scaleX 0→1）后整体淡出
 */
export function loaderPartial() {
  return `<div class="ef-loader" id="loader" role="status" aria-live="polite" aria-label="正在加载">
<div class="ef-loader-bg" id="loaderBg" aria-hidden="true"></div>
<div class="ef-loader-brand">
  <div class="ef-loader-logo"><img src="/img/logo-square-loader.svg" alt="K-Black的小破站" width="1024" height="1130"></div>
</div>
<div class="ef-loader-more">
  <div class="ef-loader-deco" aria-hidden="true"><span class="deco-sq"></span><span class="deco-text">DATA TRANSMISSION // ONLINE</span></div>
  <div class="ef-loader-divider" aria-hidden="true"></div>
  <div class="ef-loader-slogan">OVER THE FRONTIER / INTO THE FRONT</div>
  <div class="ef-loader-triangles" aria-hidden="true"></div>
</div>
<div class="ef-loader-progress">
  <div class="ef-loader-bar" id="loaderBar"></div>
  <div class="ef-loader-readout" id="loaderReadout">
    <div class="ef-loader-num"><span id="loaderVal">0</span><span class="ef-loader-pct">%</span></div>
    <div class="ef-loader-updating" id="loaderStatus">Updating...</div>
  </div>
</div>
<div class="ef-boot-status" id="loaderLine" aria-hidden="true">INITIALIZING...</div>
</div>`;
}
