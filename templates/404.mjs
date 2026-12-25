/** 404 页面：工业错误诊断整屏版面 */
import { errorShell } from './partials/error-shell.mjs';

export function notFoundPage({ lang, siteTitle, metaCount, sourcesConfig, assets }) {
  return errorShell({
    lang,
    title: `404 - ${siteTitle}`,
    dataPage: '404',
    metaCount,
    sourcesConfig,
    assets,
  });
}
