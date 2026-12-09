// ベスト候補の並べ方：総合点 → 重大なaxe違反の少なさ → コントラスト → キーボード
export function rankSites(list) {
  const severe = (r) => (r.axeSevere ?? 0);
  return [...list].sort((a, b) =>
    b.score - a.score ||
    severe(a) - severe(b) ||
    b.breakdown.contrast - a.breakdown.contrast ||
    b.breakdown.keyboard - a.breakdown.keyboard);
}

// 木曜日を区切りにした「週」：直前の金曜〜木曜（JST）
export function weekRange(thursday) {
  const end = new Date(thursday + 'T00:00:00Z');
  const start = new Date(end.getTime() - 6 * 86400e3);
  return { from: start.toISOString().slice(0, 10), to: thursday };
}

// 指定日以降で最初の木曜日（JST日付文字列）
export function nextThursday(date) {
  const d = new Date(date + 'T00:00:00Z');
  const add = (4 - d.getUTCDay() + 7) % 7;
  return new Date(d.getTime() + add * 86400e3).toISOString().slice(0, 10);
}
