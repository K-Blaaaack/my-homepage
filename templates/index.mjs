import { heroPartial } from './partials/hero.mjs';
import { newsPartial } from './partials/news.mjs';
import { profilePartial } from './partials/profile.mjs';
import { profileAboutPartial } from './partials/profile-about.mjs';

export function homeMain({ home, news, posts, site }) {
  return `<div class="journal"><div class="entries">${[
    heroPartial({ hero: (home && home.hero) || {} }),
    newsPartial({ home: home || {}, news: news || {}, posts: posts || [] }),
    profilePartial(),
    profileAboutPartial({ profile: (home && home.profile) || {}, about: (home && home.about) || {}, site }),
  ].join("\n")}</div><aside class="rail"><nav class="contents" aria-label="本页目录"><small>// 本页</small><a href="/#top">首页概览</a><a href="/#dispatch">最新文章</a><a href="/#workshop">技术与工具</a><a href="/#profile">关于我</a></nav></aside></div>`;
}
