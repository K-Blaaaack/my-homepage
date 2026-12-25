#!/usr/bin/env node
// serve.mjs —— 本地预览 dist/：模拟 Cloudflare Pages 的 _headers 缓存/安全头与 404 兜底。
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';

const root = join(process.cwd(), 'dist');
const port = Number(process.env.PORT || 4173);
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.sh': 'text/plain; charset=utf-8',
};

function patternToRegex(pat) {
  const escaped = pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + escaped + '$');
}

async function loadHeaderRules() {
  const rules = [];
  try {
    const text = await readFile(join(root, '_headers'), 'utf8');
    let current = null;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (!line.startsWith(' ') && !raw.startsWith('\t')) {
        current = { pattern: patternToRegex(line), headers: {} };
        rules.push(current);
      } else if (current) {
        const idx = line.indexOf(':');
        if (idx > 0) current.headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
  } catch { /* 无 _headers 时使用默认 */ }
  return rules;
}

const headerRules = await loadHeaderRules();

async function resolveFile(urlPath) {
  const rawPath = decodeURIComponent(String(urlPath || '/').split('?')[0]);
  const clean = normalize(rawPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
  let file = join(root, clean);
  if (!file.startsWith(root)) return null;
  try {
    const s = await stat(file);
    if (s.isDirectory()) file = join(file, 'index.html');
    else return { file, status: 200 };
  } catch {
    // 目录形式 /posts/ 若上面没匹配（clean 末尾无斜杠已走 isDirectory），再试补 index.html
  }
  try {
    await stat(file);
    return { file, status: 200 };
  } catch {
    const noExt = !extname(clean);
    return { file: join(root, '404.html'), status: 404, is404: noExt };
  }
}

createServer(async (req, res) => {
  try {
    const found = await resolveFile(req.url || '/');
    if (!found) { res.writeHead(403); res.end(); return; }
    const body = await readFile(found.file);
    const ext = extname(found.file).toLowerCase();
    const pathname = '/' + found.file.slice(root.length + 1).split('\\').join('/');

    const headers = { 'content-type': types[ext] || 'application/octet-stream' };
    // 安全头默认加（对应 /* 规则）
    headers['x-content-type-options'] = 'nosniff';
    headers['referrer-policy'] = 'strict-origin-when-cross-origin';
    headers['cache-control'] = ext === '.html' ? 'no-cache' : 'no-cache';

    for (const rule of headerRules) {
      const testPath = rule.pattern.test(pathname) ? pathname : (ext === '.html' ? '/index.html' : pathname);
      if (rule.pattern.test(testPath)) {
        for (const [k, v] of Object.entries(rule.headers)) headers[k.toLowerCase()] = v;
      }
    }

    res.writeHead(found.status, headers);
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}).listen(port, '0.0.0.0', () => console.log(`[serve] 监听 0.0.0.0:${port}（局域网可访问，伺服 dist/ + _headers）`));
