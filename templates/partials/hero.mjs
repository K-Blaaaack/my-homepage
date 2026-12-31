import { esc } from '../../build/html.mjs';

export function heroPartial({ hero }) {
  return `<section id="top" class="mast">
    <div class="identity">
      <span><i aria-hidden="true">◢ ◢ ◢</i>　个人技术日志</span>
      <h1>${esc(hero.title || 'K-BLACK')}</h1>
      <div class="reg-strip" aria-hidden="true"><i></i><i></i><i></i><span></span></div>
      <p>记录 Linux 内核、家庭实验室和嵌入式开发。</p>
      <a href="/posts/">浏览文章 <b aria-hidden="true">↘</b></a>
    </div>
    <nav class="console" aria-label="工作台快捷入口">
      <div class="dial" aria-hidden="true">
        <img src="/img/dial.svg" alt="">
        <img src="/img/rack.svg" class="machine" alt="">
      </div>
      <a href="/#dispatch" class="node node-log"><svg viewBox="0 0 24 24"><use href="/img/shortcuts.svg#log"/></svg>最新</a>
      <a href="/stack/" class="node node-stack"><svg viewBox="0 0 24 24"><use href="/img/shortcuts.svg#stack"/></svg>技术栈</a>
      <a href="/#profile" class="node node-me"><svg viewBox="0 0 24 24"><use href="/img/shortcuts.svg#me"/></svg>关于</a>
    </nav>
  </section>`;
}
