// 任意のURLを1件だけ計測する
//   npm run check -- https://example.com
//   （GitHub Actions では Issue 本文や手動実行の入力から URL を受け取る）
import fs from 'node:fs';
import path from 'node:path';
import { normalizeUrl, readJSON, writeJSON, files, jstDate, RESULTS, idFor } from './lib/store.js';
import { launch } from './lib/browser.js';
import { auditAndSave } from './run-queue.js';

function pickUrl() {
  const arg = process.argv.slice(2).find((a) => /^https?:\/\//.test(a));
  const src = arg || process.env.CHECK_URL || process.env.ISSUE_BODY || '';
  const m = src.match(/https?:\/\/[^\s<>"')\]]+/);
  return m ? normalizeUrl(m[0]) : null;
}

async function main() {
  const url = pickUrl();
  if (!url) {
    console.error('URLが見つかりません');
    fs.writeFileSync('check-summary.md', '⚠️ URLが見つかりませんでした。`https://` から始まるURLを入力してください。\n');
    process.exit(1);
  }
  // 巡回済みとして記録（同じURLが後でギャラリーに載っても二重計測しない）
  const seen = readJSON(files.seen, {});
  if (!seen[url]) seen[url] = { firstSeen: jstDate(), sources: ['manual'] };
  else if (!seen[url].sources.includes('manual')) seen[url].sources.push('manual');
  writeJSON(files.seen, seen);

  // すでにギャラリー経由で計測済みのサイトを測り直す場合は、ランキングから外れないよう
  // 「手動」扱いにせず、元の掲載元・計測日を引き継ぐ
  const prev = readJSON(path.join(RESULTS, `${idFor(url)}.json`), null);
  const fromGallery = prev && !prev.manual;
  const browser = await launch();
  const r = await auditAndSave(browser, fromGallery
    ? { url, sources: prev.sources, manual: false, addedAt: prev.discoveredAt, keepDate: prev.date }
    : { url, sources: seen[url].sources, manual: true, addedAt: jstDate() });
  await browser.close();

  const pages = process.env.PAGES_URL ? `${process.env.PAGES_URL.replace(/\/$/, '')}/#site-${r.id}` : '';
  const icon = { bad: '❌', warn: '⚠️', good: '✅' };
  const md = r.ok
    ? [
        `## ${r.static?.title || r.domain}`,
        `${url}`,
        '',
        fromGallery ? `（ギャラリー掲載サイトの再計測：ランキング上の計測日 ${r.date} のまま更新しました）\n` : '',
        `**総合 ${r.score} 点**（axe ${r.breakdown.axe} / コントラスト ${r.breakdown.contrast} / キーボード ${r.breakdown.keyboard} / 構造 ${r.breakdown.structure} / 動き ${r.breakdown.motion ?? '—'}）`,
        '',
        ...r.findings.map((f) => `- ${icon[f.level]} **${f.area}** ${f.text}`),
        '',
        pages ? `ダッシュボードで詳細を見る：${pages}` : '',
      ].join('\n')
    : `❌ 計測できませんでした：${url}\n\n理由：${r.error}`;
  fs.writeFileSync('check-summary.md', md + '\n');
  console.log(md);
}

main().catch((e) => { console.error(e); process.exit(1); });
