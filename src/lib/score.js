// 計測結果を100点満点のスコアと日本語の指摘にまとめる
// 配点：axe 25% / コントラスト 25% / キーボード 20% / 構造 15% / 動き 15%

const IMPACT = { critical: 25, serious: 15, moderate: 7, minor: 3 };
const IMPACT_JA = { critical: '致命的', serious: '重大', moderate: '中', minor: '軽微' };

function mergeAxe(pc = [], sp = []) {
  const map = new Map();
  for (const [where, list] of [['PC', pc], ['スマホ', sp]]) {
    for (const v of list) {
      const cur = map.get(v.id);
      if (cur) { cur.where.push(where); cur.count = Math.max(cur.count, v.count); }
      else map.set(v.id, { ...v, where: [where] });
    }
  }
  return [...map.values()].sort((a, b) => (IMPACT[b.impact] || 0) - (IMPACT[a.impact] || 0));
}

const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));

export function score(r) {
  const findings = []; // { level: 'bad'|'warn'|'good', area, text }
  const add = (level, area, text) => findings.push({ level, area, text });

  // --- axe ---
  const axe = mergeAxe(r.axePC, r.axeSP);
  let axeScore = 100;
  for (const v of axe) {
    axeScore -= (IMPACT[v.impact] || 3) + Math.min(v.count, 10) * 0.5;
    add(v.impact === 'critical' || v.impact === 'serious' ? 'bad' : 'warn', 'axe',
      `[${IMPACT_JA[v.impact] || v.impact}] ${v.help}（${v.id}・${v.count}か所・${v.where.join('/')}）`);
  }
  if (!axe.length) add('good', 'axe', 'axe-core（WCAG 2.2 A/AA＋ベストプラクティス）の違反ゼロ');

  // --- コントラスト ---
  const c = r.contrast || {};
  let contrastScore = 100;
  if (c.measured > 0 && c.measured < 5) {
    contrastScore = 50;
    add('warn', 'コントラスト', `測定できたテキストが ${c.measured} 個だけでした（canvas・画像中心のサイトの可能性）。目視での確認を推奨`);
  } else if (c.measured > 0) {
    const passRate = c.passAA / c.measured;
    contrastScore = passRate * 100;
    if (c.fails?.length) {
      const sample = c.fails.slice(0, 3).map((f) => `「${f.text.slice(0, 14)}」${f.ratio}:1`).join('、');
      add(passRate < 0.85 ? 'bad' : 'warn', 'コントラスト', `実画面で ${c.measured - c.passAA}/${c.measured} 個のテキストがAA未満（例：${sample}）`);
    } else add('good', 'コントラスト', `実画面で測った ${c.measured} 個のテキストがすべてAA合格（AAA合格 ${c.passAAA}個）`);
  } else { contrastScore = 50; add('warn', 'コントラスト', 'テキストを測定できませんでした（ローディング画面や重なった要素で文字が隠れている可能性）。目視での確認を推奨'); }

  // --- キーボード ---
  const k = r.keyboard || {};
  let kbScore = 0;
  if (k.error) { kbScore = 50; add('warn', 'キーボード', `キーボード計測でエラー：${k.error.slice(0, 60)}`); }
  else {
    kbScore += (k.indicatorRatio ?? 1) * 45;
    kbScore += k.skipLinkFirst || (r.static?.skipLink) ? 10 : 0;
    kbScore += k.hiddenFocusCount ? Math.max(0, 10 - k.hiddenFocusCount * 2) : 10;
    kbScore += k.weakOutlineCount ? Math.max(0, 10 - k.weakOutlineCount) : 10;
    kbScore += k.trapped ? 0 : 5;
    kbScore = (kbScore / 80) * 100; // 上の5項目（最大80点）を100点満点に換算
    if (k.noIndicator?.length) add(k.indicatorRatio < 0.9 ? 'bad' : 'warn', 'キーボード', `フォーカスしても見た目が変わらない要素 ${Math.round((1 - k.indicatorRatio) * 100)}%（例：${k.noIndicator.slice(0, 3).join('、')}）`);
    else if (k.stops) add('good', 'キーボード', `Tabで止まる ${k.stops} か所すべてでフォーカスが見える`);
    if (k.weakOutlineCount) add('warn', 'キーボード', `フォーカス枠と背景のコントラストが3:1未満 ${k.weakOutlineCount}か所（例：${k.weakOutline.slice(0, 2).join('、')}）`);
    if (k.hiddenFocusCount) add('bad', 'キーボード', `見えない要素にフォーカスが当たる ${k.hiddenFocusCount}か所（例：${k.hiddenFocus.slice(0, 2).join('、')}）`);
    if (k.trapped) add('bad', 'キーボード', 'フォーカスが同じ要素から抜け出せない（キーボードトラップ）');
    if (!(k.skipLinkFirst || r.static?.skipLink)) add('warn', 'キーボード', 'スキップリンクがない');
  }
  // スマホメニュー
  const m = r.menu;
  if (m?.found) {
    let ms = 0;
    if (m.name) ms += 7; else add('bad', 'スマホメニュー', 'メニューボタンに名前がない');
    if (m.opened) ms += 3; else add('bad', 'スマホメニュー', 'Enterキーでメニューが開かない');
    if (m.hasExpanded) ms += 3; else if (m.opened) add('warn', 'スマホメニュー', 'メニューボタンに aria-expanded がない');
    if (m.focusStays) ms += 4; else if (m.opened) add('warn', 'スマホメニュー', 'メニューを開いたままTabを押すと、背後のページにフォーカスが移る');
    if (m.escCloses) ms += 4; else if (m.opened) add('warn', 'スマホメニュー', 'Escキーでメニューが閉じない');
    if (m.focusReturns) ms += 4; else if (m.opened && m.escCloses) add('warn', 'スマホメニュー', 'Escで閉じた後、フォーカスがメニューボタンに戻らない');
    kbScore = kbScore * 0.75 + ms; // メニューは最大25点
    if (m.name && m.opened && m.focusStays && m.escCloses && m.focusReturns) add('good', 'スマホメニュー', `メニューボタン「${m.name}」は開閉・フォーカス管理・Escまで正しく動く`);
  } else {
    kbScore = kbScore * 0.75 + 25;
  }

  // --- 構造 ---
  const s = r.static || {};
  let st = 0;
  if (s.lang) st += 15; else add('bad', '構造', 'html要素に lang 属性がない');
  if (s.title) st += 10; else add('bad', '構造', 'title がない');
  if (s.h1Count === 1 && s.h1Text?.[0]) st += 15;
  else if (s.h1Count === 0) add('warn', '構造', 'h1 がない');
  else if (s.h1Count > 1) { st += 8; add('warn', '構造', `h1 が ${s.h1Count} 個ある`); }
  else add('warn', '構造', 'h1 の中身が空（読み上げられる名前がない）');
  if (s.hasMain) st += 10; else add('warn', '構造', 'main ランドマークがない');
  if (!s.zoomBlocked) st += 10; else add('bad', '構造', 'viewport の指定で拡大が禁止されている');
  if (s.imgTotal === 0 || s.imgNoAlt === 0) st += 10; else { st += Math.max(0, 10 - s.imgNoAlt); add('warn', '構造', `alt 属性がない画像 ${s.imgNoAlt}個`); }
  const of = r.reflow?.overflow ?? 0;
  if (of <= 2) st += 15; else { st += of < 40 ? 8 : 0; add(of < 40 ? 'warn' : 'bad', '構造', `幅320pxで横スクロールが発生（${of}pxはみ出し）`); }
  st = (st / 85) * 100; // 動きは独立した項目に移したので、構造は85点満点を100点に換算

  // --- 動き（2.2.2 / 2.3.1 / 1.4.2 / 1.2.2 / 「動きを減らす」） ---
  const md = r.media;
  let motionScore = null;
  if (md && !md.error) {
    motionScore = 100;
    if (md.flashFail) { motionScore -= 60; add('bad', '動き', `1秒に3回を超える点滅を検出（最大${md.flash.flashes}回/秒）。光過敏性発作の危険があります`); }
    if (md.autoAudio) { motionScore -= 35; add('bad', '動き', '自動再生で音が鳴る（止める・音量を下げる手段の確認が必要）'); }
    if (md.movingAfter5s) {
      const big = md.moving.maxArea >= 2;
      const videoOnly = (md.movingViews || []).length > 0 && (md.movingViews || []).every((v) => v === 'スクロール先の動画');
      // 動画だけが動く場合は、「動きを減らす」設定で動画を確かめた結果があるときだけ「止まる」とみなす
      const reducedOk = md.reduced && !md.reduced.error && !md.reducedStillMoving && (!videoOnly || Array.isArray(md.reduced.videos));
      const onlyVideos = (md.movingViews || []).every((v) => v === 'スクロール先の動画');
      const videoControls = onlyVideos && (md.scrollVideos || []).filter((v) => v.stillPlaying).every((v) => v.controls);
      if (md.pauseControl || videoControls) add('good', '動き', md.pauseControl ? `動き続ける要素があり、止めるボタン「${md.pauseControl.slice(0, 20)}」がある` : '動き続ける動画に再生コントロールがある');
      else {
        // 2.2.2（レベルA）は「止める手段」を求める。OSの「動きを減らす」設定は知らない人も多いので軽減は一部だけ
        let pen = big ? 40 : 15;
        if (reducedOk) pen = big ? 25 : 8;
        motionScore -= pen;
        add(big ? 'bad' : 'warn', '動き', `${(md.movingViews || []).join('・') || '画面'}で5秒を過ぎても動き続ける領域（画面の約${md.moving.maxArea}%）があり、止めるボタンが見つからない${reducedOk ? '（「動きを減らす」設定では止まる）' : ''}`);
      }
      if (md.reducedStillMoving) { motionScore -= 15; add('warn', '動き', '「動きを減らす」設定でも動き続ける'); }
      else if (reducedOk && md.pauseControl) add('good', '動き', '「動きを減らす」設定では動きが止まる');
    } else {
      add('good', '動き', '読み込み5秒後に動き続ける要素なし');
    }
    const anim = md.animatedImages || [];
    if (anim.length && !md.pauseControl) { motionScore -= 10; add('warn', '動き', `ループするアニメーション画像 ${anim.length}個（${anim[0].type}・止める手段なし）`); }
    const content = (md.videos || []).filter((v) => v.controls || v.audioBytes > 0 || (!v.muted && !v.autoplay));
    const noCap = content.filter((v) => !v.captions);
    if (noCap.length) { motionScore -= 10; add('warn', '動き', `音声付きの可能性がある動画 ${noCap.length}本に字幕トラックがない（内容により必要）`); }
    if (md.embeds?.length) add('warn', '動き', `埋め込み動画 ${md.embeds.length}本（${[...new Set(md.embeds.map((e) => e.host))].join('・')}）：字幕の有無は目視で確認`);
    if (md.flash && !md.flashFail && md.movingAfter5s) add('good', '動き', '危険な点滅は検出されなかった');
    motionScore = clamp(motionScore);
  }
  const breakdown = { axe: clamp(axeScore), contrast: clamp(contrastScore), keyboard: clamp(kbScore), structure: clamp(st), motion: motionScore };
  // 配点：axe 25 / コントラスト 25 / キーボード 20 / 構造 15 / 動き 15
  // 動きを計測していない古い結果は、残り4項目で按分する
  const W = { axe: 25, contrast: 25, keyboard: 20, structure: 15, motion: 15 };
  let sum = 0, wsum = 0;
  for (const [k, w] of Object.entries(W)) if (breakdown[k] != null) { sum += breakdown[k] * w; wsum += w; }
  const total = Math.round(sum / wsum);
  const order = { bad: 0, warn: 1, good: 2 };
  findings.sort((a, b) => order[a.level] - order[b.level]);
  return { score: total, breakdown, findings, axeMerged: axe.map(({ id, impact, help, helpUrl, count, where, samples, wcag }) => ({ id, impact, help, helpUrl, count, where, samples, wcag })) };
}
