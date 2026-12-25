/** 页脚：深灰页脚，字标 + 链接 + 版权与真实构建信息 */
import { esc } from '../../build/html.mjs';

export function footerPartial({ site, year }) {
  const copy = site.footer && site.footer.copy ? site.footer.copy : `${site.title}. All rights reserved.`;
  return `<footer class="foot">
  <div class="foot-in">
    <div>
      <img class="foot-logo" src="/img/logo-wide.svg" alt="小破站" width="150" height="45">
      <div class="foot-copy">&copy; ${year} ${esc(copy)}</div>
    </div>
    <div class="foot-links">
      <a href="${esc(site.github)}" target="_blank" rel="noopener">GitHub</a>
      <a href="mailto:${esc(site.email)}">Email</a>
      <a href="${esc(site.base)}" target="_blank" rel="noopener">Site</a>
    </div>
  </div>
  <div class="foot-bottom">BUILT WITH NODE · ${year}</div>
</footer>`;
}
