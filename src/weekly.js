// 木曜日：直近1週間（金〜木）に計測したギャラリー掲載サイトからベスト候補を確定する
import path from 'node:path';
import fs from 'node:fs';
import { readJSON, writeJSON, files, RESULTS, jstDate } from './lib/store.js';
import { rankSites, weekRange } from './lib/rank.js';

const today = process.argv.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) || jstDate();
const range = weekRange(today);
const all = fs.readdirSync(RESULTS).filter((f) => f.endsWith('.json')).map((f) => readJSON(path.join(RESULTS, f), null)).filter(Boolean);
const pool = all
  .filter((r) => r.ok && !r.manual && r.date >= range.from && r.date <= range.to)
  .map((r) => ({ ...r, axeSevere: (r.axeMerged || []).filter((v) => v.impact === 'critical' || v.impact === 'serious').length }));
const ranked = rankSites(pool);
const slim = (r) => r && { id: r.id, url: r.url, title: r.static?.title || r.domain, score: r.score, breakdown: r.breakdown, sources: r.sources };

const weekly = readJSON(files.weekly, []).filter((w) => w.week !== today);
weekly.unshift({ week: today, range, measured: pool.length, pick: slim(ranked[0]) || null, runnersUp: ranked.slice(1, 5).map(slim) });
writeJSON(files.weekly, weekly);
console.log(`[weekly] ${today}：${pool.length}件から選出 → ${ranked[0] ? `${ranked[0].static?.title || ranked[0].url}（${ranked[0].score}点）` : '候補なし'}`);
