// Secondary controls live in the rail on wide screens and below the dial on phones.
export function createDashboard(doc) {
  let index = 0;
  let posts = [];
  let root;

  function showPost() {
    const article = posts[index];
    const tray = root.querySelector('.brief');
    tray.hidden = !article;
    if (!article) return;
    const link = tray.querySelector('a');
    link.href = article.url;
    link.textContent = article.title;
    tray.querySelector('output').textContent = String(index + 1).padStart(2,'0') + ' / ' + posts.length;
    tray.querySelectorAll('button').forEach(b => { b.disabled = posts.length < 2; });
  }

  function mount() {
    const rail = root.querySelector('.rail');
    rail.insertAdjacentHTML('afterbegin', `<button type="button" class="rail-search" data-open-search>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
      全站检索 <kbd>/</kbd></button>`);
    rail.insertAdjacentHTML('beforeend', `<section class="counters" aria-label="站点统计">
       <a href="/posts/"><b></b>文章</a><a href="/#workshop"><b></b>标签</a><a href="/stack/"><b></b>技术组</a>
      </section>
      <section class="topics"><h3>热门标签 <span>＃</span></h3><div></div></section>
      <a class="repo-link" href="https://github.com/K-Blaaaack/" target="_blank" rel="noopener">GitHub <span>↗</span></a>`);
    root.querySelector('.mast').insertAdjacentHTML('afterend', `<section class="brief" hidden aria-label="最近发布">
      <strong>最近发布</strong><a aria-live="polite"></a>
      <button type="button" aria-label="上一条"></button><output></output><button type="button" aria-label="下一条"></button>
    </section>`);
    root.querySelectorAll('.brief button').forEach((button,i) => {
      button.addEventListener('click', () => {
        index = (index + (i ? 1 : -1) + posts.length) % posts.length;
        showPost();
      });
    });
  }

  return function render(state) {
    const journal = doc.querySelector('.journal');
    if (!journal) return;
    if (root !== journal) {
      root = journal;
      mount();
    }
    posts = state.articles.slice(0,5);
    if (index >= posts.length) index = 0;
    showPost();
    const counts = [state.articles.length,state.tags.length,state.stack.length];
    root.querySelectorAll('.counters b').forEach((b,i) => { b.textContent = counts[i]; });
    const tags = root.querySelector('.topics div');
    const active = tags.querySelector('[aria-pressed=true]')?.dataset.topic;
    tags.replaceChildren(...state.tags.slice(0,6).map(tag => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.topic = tag.name;
      button.setAttribute('aria-pressed', String(active === tag.name));
      button.textContent = tag.name;
      const count = doc.createElement('b');
      count.textContent = tag.count;
      button.append(count);
      return button;
    }));
  };
}
