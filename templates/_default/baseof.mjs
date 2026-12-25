/** 统一页面外壳：首屏防闪烁主题脚本、SEO meta、字体与指纹 CSS/JS、渐进增强兜底 */
import { esc } from '../../build/html.mjs';
import { CONTENT_BASE, CONTENT_FALLBACK, BUILD_AT, buildSourcesConfig } from '../../build/config.mjs';
import { headMeta } from '../partials/head/meta.mjs';
import { cssLink } from '../partials/head/css.mjs';
import { jsScripts, modulePreloads } from '../partials/head/js.mjs';
import { svgDefs } from '../partials/svg-defs.mjs';
import { loaderPartial } from '../partials/loader.mjs';
import { navPartial, mobPartial } from '../partials/nav.mjs';
import { footerPartial } from '../partials/footer.mjs';

const ICONS = `<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`;

// 每会话开屏冷却：head 里提前打 prts-skip，避免已看过开屏的用户看到一闪而过的遮罩
const BOOT_HEAD = `<script>try{var m=localStorage.getItem("kb-theme");if(m==="dark"||(m!=="light"&&matchMedia("(prefers-color-scheme:dark)").matches))document.documentElement.dataset.theme="dark";document.documentElement.dataset.themeMode=m==="light"||m==="dark"?m:"auto";if(sessionStorage.getItem("boot:seen")==="1")document.documentElement.classList.add("prts-skip")}catch(e){}document.documentElement.classList.remove("no-js");document.documentElement.classList.add("js")</script>
<script>setTimeout(function(){if(!window.__kb){document.documentElement.classList.remove("js");document.documentElement.classList.add("no-js");var l=document.getElementById("loader");if(l)l.style.display="none";var m=document.getElementById("mainWrap");if(m)m.style.opacity="1"}},4000);</script>
<noscript><style>.ef-loader{display:none!important}.main-wrap{opacity:1!important}</style></noscript>`;

export function documentShell({ site, page, assets, year, main, metaCount }) {
  const isHome = page.dataPage === 'home';
  const html = `<!DOCTYPE html>
<html lang="${esc(site.lang)}" class="no-js" data-theme="light" data-page="${esc(page.dataPage)}" data-content-base="${esc(CONTENT_BASE)}" data-content-fallback="${esc(CONTENT_FALLBACK)}">
<head>
<meta charset="UTF-8">
<meta name="kb:meta-count" content="${Number(metaCount) || 0}">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<meta name="kb:build-at" content="${esc(BUILD_AT)}">
<script id="kb-sources" type="application/json">${JSON.stringify(buildSourcesConfig(site)).replace(/</g, "\\u003c")}</script>

${headMeta({ site, page })}
${ICONS}
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="preconnect" href="https://raw.githubusercontent.com" crossorigin>
${modulePreloads({ assets })}
${cssLink({ assets })}<link rel="stylesheet" href="${esc((assets && assets.shellCss) || '/css/shell.css')}">
${BOOT_HEAD}
</head>
<body>
<a class="skip" href="#main">跳到主内容</a>
${isHome ? loaderPartial() + '\n' : ''}${svgDefs()}
<div class="main-wrap"${isHome ? ' id="mainWrap"' : ' style="opacity:1"'}>
${navPartial({ site, activeKey: page.activeKey || '' })}
${mobPartial({ site, activeKey: page.activeKey || '' })}
<main id="main">
<div id="pageView">${main}</div>
</main>
${footerPartial({ site, year })}
</div>
${jsScripts({ site, assets })}
</body>
</html>
`;
  return html.replace(/\s*\n\s*/g, ' ');
}
