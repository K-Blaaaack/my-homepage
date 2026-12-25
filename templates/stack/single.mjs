/** /stack/ 完整技术栈页（统一终末地模块网格） */
import { esc } from '../../build/html.mjs';

export function stackMain({ page, html, stack }) {
  const groups = ((stack && stack.groups) || []).map((group, i) => `
    <div class="mod stack-page-card stack-card">
      <header class="mod-hd">${esc(group.name)}<span class="mh-r">${String(i + 1).padStart(2, '0')}</span></header>
      <div class="mod-bd">
        <div class="stack-en">${esc(group.en || '')}</div>
        <div class="tags">${(group.items || []).map((it) => `<span class="tag">${esc(it)}</span>`).join('')}</div>
      </div>
    </div>`).join('');

  return `<div class="sec page-shell-sec">
  <div class="arch-head">
    <div>
      <p class="arch-crumb">// STACK / INDEX</p>
      <h1 class="arch-title">技术栈</h1>
      <p class="arch-sub">${html ? '' : '从系统底层到应用层，按领域整理的完整技术栈清单。'}</p>
    </div>
    <a href="/" class="mini-btn">← 返回首页</a>
  </div>
  ${html ? `<div class="mod stack-lead-mod"><div class="mod-bd">${html}</div></div>` : ''}
  <div class="stack-page-grid">${groups}</div>
</div>`;
}
