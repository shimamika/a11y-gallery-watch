// キューに溜まったサイトを計測して結果を保存する
import path from 'node:path';
import { limits } from '../config/sources.js';
import { readJSON, writeJSON, files, RESULTS, idFor, jstDate, domainOf } from './lib/store.js';
import { launch } from './lib/browser.js';
import { auditSite } from './audit.js';

export async function auditAndSave(browser, item) {
  const r = await auditSite(browser, item.url);
  const id = idFor(item.url);
  const record = {
    id, url: item.url, domain: domainOf(item.url), sources: item.sources || [], manual: !!item.manual,
    discoveredAt: item.addedAt || jstDate(), date: item.keepDate || jstDate(), ...r,
  };
  writeJSON(path.join(RESULTS, `${id}.json`), record);
  console.log(`[audit] ${record.ok ? record.score + '点' : '失敗'} ${item.url} (${r.durationSec}s)${record.error ? ' ' + record.error : ''}`);
  return record;
}

async function main() {
  const max = Number(process.argv.find((a) => a.startsWith('--max='))?.split('=')[1] || limits.maxAuditsPerRun);
  let queue = readJSON(files.queue, []);
  // 14日以上残っている古いものは捨てる（新着を優先するため）
  const cutoff = jstDate(new Date(Date.now() - 14 * 86400e3));
  queue = queue.filter((q) => q.manual || q.addedAt >= cutoff);
  // 新しく見つかったものから順に
  queue.sort((a, b) => (b.manual - a.manual) || b.addedAt.localeCompare(a.addedAt));
  const batch = queue.slice(0, max);
  if (!batch.length) { console.log('[audit] キューは空です'); writeJSON(files.queue, queue); return; }

  const browser = await launch();
  const done = new Set();
  let i = 0;
  const worker = async () => {
    while (i < batch.length) {
      const item = batch[i++];
      try { await auditAndSave(browser, item); } catch (e) { console.warn('[audit] 例外', item.url, e.message); }
      done.add(item.url);
      // 途中で止まっても進捗が残るよう、その都度キューを書き戻す
      writeJSON(files.queue, queue.filter((q) => !done.has(q.url)));
    }
  };
  await Promise.all(Array.from({ length: limits.concurrency }, worker));
  await browser.close();
  console.log(`[audit] ${done.size}件計測 / 残り ${queue.length - done.size}件`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
