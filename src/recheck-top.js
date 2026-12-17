// 木曜の選出の直前に、今週の上位サイトを最新の計測方法で測り直す
// （週の途中で計測方法を改善しても、選出には最新の判定が使われるようにするため）
import fs from 'node:fs';
import path from 'node:path';
import { readJSON, RESULTS, jstDate } from './lib/store.js';
import { rankSites, weekRange } from './lib/rank.js';
import { launch } from './lib/browser.js';
import { auditAndSave } from './run-queue.js';
import { score } from './lib/score.js';

const TOP = Number(process.env.RECHECK_TOP || 5);
const today = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || jstDate();
const range = weekRange(today);

const all = fs.readdirSync(RESULTS).filter((f) => f.endsWith('.json')).map((f) => readJSON(path.join(RESULTS, f), null)).filter(Boolean);
const pool = all
  .filter((r) => r.ok && !r.manual && r.date >= range.from && r.date <= range.to)
  .map((r) => ({ ...r, ...score(r), axeSevere: (r.axeMerged || []).filter((v) => v.impact === 'critical' || v.impact === 'serious').length }));
const top = rankSites(pool).slice(0, TOP);

if (!top.length) { console.log('[recheck] 今週の計測結果がありません'); process.exit(0); }
const browser = await launch();
for (const r of top) {
  const before = r.score;
  const after = await auditAndSave(browser, { url: r.url, sources: r.sources, manual: false, addedAt: r.discoveredAt, keepDate: r.date });
  // 測り直しに失敗した（サイトが一時的に落ちていた等）場合は、前の結果に戻す
  if (!after.ok) {
    fs.writeFileSync(path.join(RESULTS, `${r.id}.json`), JSON.stringify(all.find((x) => x.id === r.id), null, 1) + '\n');
    console.log(`[recheck] 失敗したため前回の結果を維持：${r.url}`);
  } else console.log(`[recheck] ${r.url}：${before}点 → ${after.score}点`);
}
await browser.close();
