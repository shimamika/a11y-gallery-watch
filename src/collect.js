// 各ギャラリーから新しく掲載されたサイトを集め、計測キューに積む
import * as cheerio from 'cheerio';
import { sources, blockedDomains } from '../config/sources.js';
import { readJSON, writeJSON, normalizeUrl, domainOf, files, jstDate } from './lib/store.js';

const UA = 'Mozilla/5.0 (compatible; a11y-gallery-watch/1.0; +https://github.com/) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, tries = 2) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'ja,en;q=0.8' }, signal: AbortSignal.timeout(25000), redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(2000);
    }
  }
}

function isBlocked(url, galleryDomain) {
  const d = domainOf(url);
  if (!d) return true;
  if (galleryDomain && (d === galleryDomain || d.endsWith('.' + galleryDomain))) return true;
  return blockedDomains.some((b) => d === b || d.endsWith('.' + b));
}

function externalLinks($, base, galleryDomain, scope = 'body') {
  const out = [];
  $(scope).find('a[href]').each((_, a) => {
    try {
      const u = new URL($(a).attr('href'), base).toString();
      if (!isBlocked(u, galleryDomain)) out.push(u);
    } catch {}
  });
  return out;
}

async function collectSource(src) {
  const galleryDomain = src.url ? domainOf(src.url) : 'prtimes.jp';
  let urls = [];
  let note = '';

  if (src.type === 'selector') {
    const html = await get(src.url);
    const $ = cheerio.load(html);
    $(src.selector).each((_, a) => {
      const href = $(a).attr('href');
      if (!href) return;
      if (src.excludeText && src.excludeText.test($(a).text().trim())) return;
      try { urls.push(new URL(href, src.url).toString()); } catch {}
    });
    urls = urls.filter((u) => !isBlocked(u, galleryDomain));
    if (urls.length === 0) {
      urls = externalLinks($, src.url, galleryDomain, $('main').length ? 'main' : 'body');
      note = 'セレクタが0件のため外部リンク全体から抽出（ギャラリー側の構造変更の可能性）';
    }
  } else if (src.type === 'rss') {
    const xml = await get(src.url);
    const $ = cheerio.load(xml, { xmlMode: true });
    $('item > link').each((_, l) => urls.push($(l).text().trim()));
    urls = urls.filter((u) => !isBlocked(u, galleryDomain));
  } else if (src.type === 'detail') {
    const html = await get(src.url);
    const $ = cheerio.load(html);
    const details = [...new Set($(src.detailLink).map((_, a) => new URL($(a).attr('href'), src.url).toString()).get())].slice(0, src.maxDetails);
    for (const d of details) {
      await sleep(800);
      try {
        const $$ = cheerio.load(await get(d));
        let found = null;
        $$(src.visitLink).each((_, a) => {
          if (found) return;
          const href = $$(a).attr('href');
          if (href && src.visitText.test($$(a).text().trim()) && !isBlocked(href, galleryDomain)) found = href;
        });
        if (found) urls.push(found);
      } catch (e) { note += `詳細ページ失敗: ${d} `; }
    }
  } else if (src.type === 'prtimes') {
    const releases = new Map();
    for (const q of src.queries) {
      await sleep(1000);
      const html = await get(`https://prtimes.jp/main/action.php?run=html&page=searchkey&search_word=${encodeURIComponent(q)}`);
      const $ = cheerio.load(html);
      $('a[href*="/main/html/rd/p/"]').each((_, a) => {
        const href = new URL($(a).attr('href'), 'https://prtimes.jp/').toString().split('?')[0];
        const title = $(a).text().trim() || $(a).attr('title') || '';
        if (!releases.has(href) || title.length > releases.get(href).length) releases.set(href, title);
      });
    }
    const matched = [...releases].filter(([, t]) => src.titleMust.every((re) => re.test(t))).slice(0, src.maxReleases);
    for (const [rel, title] of matched) {
      await sleep(1000);
      try {
        const $ = cheerio.load(await get(rel));
        const body = $('[class*="press-release-body"]').first().length ? $('[class*="press-release-body"]').first() : $('article').first();
        const links = externalLinks($, rel, 'prtimes.jp', body);
        // 本文で最も多く出てくるドメインを「公開されたサイト」とみなす
        const count = {};
        for (const l of links) count[domainOf(l)] = (count[domainOf(l)] || 0) + 1;
        const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
        if (top) urls.push(links.find((l) => domainOf(l) === top[0]));
      } catch (e) { note += `リリース取得失敗: ${title.slice(0, 20)} `; }
    }
    note = `タイトル条件に合うリリース ${matched.length}件 ` + note;
  }

  urls = [...new Set(urls.map(normalizeUrl).filter(Boolean))];
  return { urls, note };
}

export async function collect() {
  const seen = readJSON(files.seen, {});
  const queue = readJSON(files.queue, []);
  const queued = new Set(queue.map((q) => q.url));
  const today = jstDate();
  const log = { date: today, at: new Date().toISOString(), sources: [] };
  const firstRun = Object.keys(seen).length === 0;

  for (const src of sources) {
    try {
      const { urls, note } = await collectSource(src);
      let added = 0;
      for (const [i, url] of urls.entries()) {
        if (seen[url]) {
          if (!seen[url].sources.includes(src.id)) seen[url].sources.push(src.id);
          continue;
        }
        seen[url] = { firstSeen: today, sources: [src.id] };
        // 初回は過去の掲載分まで一覧に並んでいるので、各ギャラリーの新しい5件だけ計測に回す
        if (firstRun && i >= 5) continue;
        if (!queued.has(url)) { queue.push({ url, sources: [src.id], addedAt: today }); queued.add(url); added++; }
      }
      log.sources.push({ id: src.id, found: urls.length, added, note: note || undefined });
      console.log(`[collect] ${src.id}: ${urls.length}件取得 / 新規 ${added}件 ${note}`);
    } catch (e) {
      log.sources.push({ id: src.id, error: String(e.message || e) });
      console.warn(`[collect] ${src.id}: 失敗 ${e.message}`);
    }
  }
  // 同じURLが複数ギャラリーにある場合、キュー側の sources も更新
  for (const q of queue) q.sources = seen[q.url]?.sources || q.sources;

  writeJSON(files.seen, seen);
  writeJSON(files.queue, queue);
  const logs = readJSON(files.log, []);
  logs.unshift(log);
  writeJSON(files.log, logs.slice(0, 30));
  console.log(`[collect] キュー合計 ${queue.length}件${firstRun ? '（初回実行）' : ''}`);
  return log;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  collect().catch((e) => { console.error(e); process.exit(1); });
}
