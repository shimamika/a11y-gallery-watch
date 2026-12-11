// ダッシュボード用の docs/data/index.json を作る（古い結果の整理もここで行う）
import fs from 'node:fs';
import path from 'node:path';
import { limits, sources } from '../config/sources.js';
import { readJSON, writeJSON, files, RESULTS, jstDate } from './lib/store.js';
import { rankSites, weekRange, nextThursday } from './lib/rank.js';
import { score } from './lib/score.js';

export function build() {
  const weekly = readJSON(files.weekly, []);
  const keepIds = new Set(weekly.flatMap((w) => [w.pick?.id, ...(w.runnersUp || []).map((r) => r.id)]).filter(Boolean));
  const cutoff = jstDate(new Date(Date.now() - limits.keepDays * 86400e3));

  const list = [];
  for (const f of fs.readdirSync(RESULTS).filter((f) => f.endsWith('.json'))) {
    const p = path.join(RESULTS, f);
    const r = readJSON(p, null);
    if (!r) continue;
    if (r.date < cutoff && !keepIds.has(r.id)) { fs.unlinkSync(p); continue; } // 古い結果は削除
    // 採点方法を変えたときも過去の結果に反映されるよう、保存済みの計測値から毎回採点し直す
    if (r.ok) {
      const before = r.score;
      Object.assign(r, score(r));
      if (r.score !== before) writeJSON(p, r);
    }
    list.push({
      id: r.id, url: r.url, domain: r.domain, title: r.static?.title || '', ogImage: r.static?.ogImage || '',
      sources: r.sources, manual: r.manual, date: r.date, discoveredAt: r.discoveredAt, ok: r.ok,
      error: r.ok ? undefined : r.error, score: r.score ?? null, breakdown: r.breakdown || null,
      axeSevere: (r.axeMerged || []).filter((v) => v.impact === 'critical' || v.impact === 'serious').length,
      bad: (r.findings || []).filter((x) => x.level === 'bad').length,
      warn: (r.findings || []).filter((x) => x.level === 'warn').length,
    });
  }
  list.sort((a, b) => b.date.localeCompare(a.date) || (b.score ?? -1) - (a.score ?? -1));

  // 今週（次の木曜まで）の暫定ランキング
  const today = jstDate();
  const thu = nextThursday(today);
  const range = weekRange(thu);
  const thisWeek = rankSites(list.filter((r) => r.ok && !r.manual && r.date >= range.from && r.date <= range.to)).slice(0, 5).map((r) => r.id);

  const logs = readJSON(files.log, []);
  const queue = readJSON(files.queue, []);
  writeJSON(files.index, {
    generatedAt: new Date().toISOString(),
    today, nextThursday: thu, weekRange: range, thisWeek,
    queueLength: queue.length,
    lastCollect: logs[0] || null,
    sources: sources.map((s) => ({ id: s.id, name: s.name })),
    sites: list,
  });
  if (!fs.existsSync(files.weekly)) writeJSON(files.weekly, []);
  console.log(`[build] ${list.length}件 / 今週の暫定候補 ${thisWeek.length}件`);
}

if (import.meta.url === `file://${process.argv[1]}`) build();
