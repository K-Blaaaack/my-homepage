import { heroPartial } from './partials/hero.mjs';
import { newsPartial } from './partials/news.mjs';
import { profilePartial } from './partials/profile.mjs';
import { profileAboutPartial } from './partials/profile-about.mjs';

export function homeMain({ home, news, posts, site }) {
  return [
    heroPartial({ hero: (home && home.hero) || {} }),
    newsPartial({ home: home || {}, news: news || {}, posts: posts || [] }),
    profilePartial(),
    profileAboutPartial({ profile: (home && home.profile) || {}, about: (home && home.about) || {}, site }),
  ].join('\n');
}
