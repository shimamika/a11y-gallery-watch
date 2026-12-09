import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
export const DATA = path.join(ROOT, 'data');
export const DOCS_DATA = path.join(ROOT, 'docs', 'data');
export const RESULTS = path.join(DOCS_DATA, 'results');

for (const d of [DATA, DOCS_DATA, RESULTS]) fs.mkdirSync(d, { recursive: true });

export function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 1) + '\n');
}

// URLを正規化（ハッシュ・追跡パラメータ・末尾の index.html を除去）
export function normalizeUrl(raw) {
  try {
    const u = new URL(raw.trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ref$|fbclid|gclid|mc_|_ga)/i.test(k)) u.searchParams.delete(k);
    }
    u.hostname = u.hostname.toLowerCase();
    u.pathname = u.pathname.replace(/\/index\.(html?|php)$/i, '/');
    let s = u.toString();
    if (u.pathname === '/' && !u.search) s = `${u.protocol}//${u.host}/`;
    return s;
  } catch { return null; }
}

export function domainOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function idFor(url) {
  return crypto.createHash('sha1').update(url).digest('hex').slice(0, 12);
}

// JSTの日付文字列 YYYY-MM-DD
export function jstDate(d = new Date()) {
  return new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
}

export const files = {
  seen: path.join(DATA, 'seen.json'),       // { url: { firstSeen, sources[] } }
  queue: path.join(DATA, 'queue.json'),     // [{ url, sources[], addedAt, manual? }]
  log: path.join(DATA, 'collect-log.json'), // 直近の巡回ログ
  index: path.join(DOCS_DATA, 'index.json'),
  weekly: path.join(DOCS_DATA, 'weekly.json'),
};
