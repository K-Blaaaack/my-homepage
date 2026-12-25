/** /tags/ 与 /tags/<slug>/ 列表页外壳 */
import { errorShell } from '../partials/error-shell.mjs';

export function taxonomyPage({ lang, title, heading, dataPage = 'list', tagSlug, posts, metaTags, metaCount, sourcesConfig, assets }) {
  return errorShell({ lang, title, dataPage, tagSlug, heading, posts, metaTags, metaCount, sourcesConfig, assets });
}
