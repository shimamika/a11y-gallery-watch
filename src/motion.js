// 動き・点滅・動画/音声・アニメーション画像の計測
//  - 2.2.2 一時停止・停止・非表示：読み込み5秒後も動き続ける領域があるか、止める手段があるか
//  - 2.3.1 3回の閃光：1秒に3回を超える点滅
//  - 1.4.2 音声の制御：自動再生で音が出るか
//  - 1.2.2 字幕：動画に字幕トラックがあるか
//  - 2.3.3（AAA相当）「動きを減らす」設定で動きが止まるか
import jpeg from 'jpeg-js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GRID_W = 16, GRID_H = 10;            // 動き検出の格子（1マス≒画面の0.6%）
const FLASH_W = 8, FLASH_H = 5;            // 点滅検出の格子（1マス≒画面の2.5%：WCAGの面積しきい値に近い）

const srgb = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LUT = Float32Array.from({ length: 256 }, (_, i) => srgb(i));

// フレームを格子ごとの「平均輝度(0-255)」と「相対輝度(0-1)」に要約
function summarize(buf) {
  const img = jpeg.decode(buf, { useTArray: true, formatAsRGBA: false });
  const { width: w, height: h, data } = img;
  const g8 = new Float32Array(GRID_W * GRID_H), n8 = new Uint32Array(GRID_W * GRID_H);
  const fl = new Float32Array(FLASH_W * FLASH_H), nf = new Uint32Array(FLASH_W * FLASH_H);
  for (let y = 0; y < h; y += 2) {
    const gy = Math.min(GRID_H - 1, Math.floor((y / h) * GRID_H)), fy = Math.min(FLASH_H - 1, Math.floor((y / h) * FLASH_H));
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 3;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const gx = Math.min(GRID_W - 1, Math.floor((x / w) * GRID_W)), fx = Math.min(FLASH_W - 1, Math.floor((x / w) * FLASH_W));
      const k = gy * GRID_W + gx; g8[k] += 0.299 * r + 0.587 * g + 0.114 * b; n8[k]++;
      const f = fy * FLASH_W + fx; fl[f] += 0.2126 * LUT[r] + 0.7152 * LUT[g] + 0.0722 * LUT[b]; nf[f]++;
    }
  }
  for (let k = 0; k < g8.length; k++) g8[k] /= n8[k] || 1;
  for (let k = 0; k < fl.length; k++) fl[k] /= nf[k] || 1;
  return { grid: g8, lum: fl };
}

// 画面配信（screencast）でコマを集める。描画が変わったときだけコマが届く
async function recordFrames(page, ms) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const t0 = Date.now();
  cdp.on('Page.screencastFrame', (f) => {
    frames.push({ t: Date.now() - t0, data: f.data });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 45, maxWidth: 480, maxHeight: 300, everyNthFrame: 1 });
  await sleep(ms);
  await cdp.send('Page.stopScreencast').catch(() => {});
  await cdp.detach().catch(() => {});
  return frames.map((f) => ({ t: f.t, ...summarize(Buffer.from(f.data, 'base64')) }));
}

// 1秒ごとの区間に分け、区間の最初の画面から変化したマスがあるかを数える（区間内のすべてのコマを比較）
// 面積は「観測中に一度でも変化したマス」の合計（ゆっくり動く要素が多いページも取りこぼさない）
// fromMs を指定すると、その時刻以降の区間だけを数える（スクロールして表示されてから5秒後以降など）
function movingFrom(frames, ms, fromMs = 0) {
  const intervalsTotal = Math.floor((ms - fromMs) / 1000);
  if (frames.length < 2) return { changedIntervals: 0, maxArea: 0, intervals: intervalsTotal };
  const at = (t) => { let f = frames[0]; for (const x of frames) { if (x.t <= t) f = x; else break; } return f; };
  const union = new Uint8Array(GRID_W * GRID_H);
  let changedIntervals = 0, intervals = 0;
  for (let t = fromMs + 1000; t <= ms; t += 1000) {
    intervals++;
    const base = at(t - 1000);
    const inside = frames.filter((f) => f.t > t - 1000 && f.t <= t);
    let best = 0;
    for (const f of inside) {
      let cells = 0;
      for (let k = 0; k < base.grid.length; k++) if (Math.abs(base.grid[k] - f.grid[k]) > 6) { cells++; union[k] = 1; }
      best = Math.max(best, cells);
    }
    if (best >= 2) changedIntervals++;
  }
  const area = union.reduce((a, b) => a + b, 0) / union.length;
  return { changedIntervals, intervals, maxArea: changedIntervals ? Math.round(area * 1000) / 10 : 0 };
}

// 点滅：同じマスで「明るくなる→暗くなる」の組が1秒に3回を超えるか
function flashFrom(frames) {
  if (frames.length < 6) return { flashes: 0, cells: 0, fps: 0 };
  const dur = (frames.at(-1).t - frames[0].t) / 1000;
  const fps = Math.round(frames.length / Math.max(dur, 0.1));
  let worst = 0, cellsOver = 0;
  for (let k = 0; k < FLASH_W * FLASH_H; k++) {
    // 輝度の向きが変わる点（極値）を拾い、10%以上かつ暗い側が0.8未満の変化を「遷移」とする
    const trans = [];
    let ref = frames[0].lum[k], dir = 0;
    for (const f of frames) {
      const v = f.lum[k], d = v - ref;
      if (Math.abs(d) >= 0.1 && Math.min(v, ref) < 0.8) {
        const nd = Math.sign(d);
        if (nd !== dir) { trans.push(f.t); dir = nd; }
        ref = v;
      } else if ((dir > 0 && v > ref) || (dir < 0 && v < ref)) ref = v;
    }
    // 2遷移で1回の閃光。任意の1秒間の閃光数の最大値
    let maxPerSec = 0;
    for (let i = 0; i < trans.length; i++) {
      let j = i; while (j < trans.length && trans[j] - trans[i] < 1000) j++;
      maxPerSec = Math.max(maxPerSec, Math.floor((j - i) / 2));
    }
    worst = Math.max(worst, maxPerSec);
    if (maxPerSec > 3) cellsOver++;
  }
  return { flashes: worst, cells: cellsOver, fps };
}

// ページ内の動画・音声・埋め込み・停止ボタン・カルーセル
async function mediaInventory(page) {
  return page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 20 && r.height > 20 && getComputedStyle(e).visibility !== 'hidden'; };
    const name = (e) => ((e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '') + ' ' + (e.textContent || '') + ' ' + (e.querySelector('img[alt]')?.alt || '')).replace(/\s+/g, ' ').trim();
    const videos = [...document.querySelectorAll('video')].filter(vis).map((v) => ({
      autoplay: v.autoplay || (!v.paused && v.currentTime > 0), playing: !v.paused, muted: v.muted, loop: v.loop,
      controls: v.controls, duration: Number.isFinite(v.duration) ? Math.round(v.duration) : null,
      captions: [...v.querySelectorAll('track')].some((t) => /captions|subtitles/.test(t.kind || 'subtitles')),
      audioBytes: v.webkitAudioDecodedByteCount || 0,
      playedSec: Math.round([...Array(v.played.length).keys()].reduce((t, i) => t + v.played.end(i) - v.played.start(i), 0)),
      src: (v.currentSrc || v.src || '').slice(0, 120),
    }));
    const audios = [...document.querySelectorAll('audio')].map((a) => ({ playing: !a.paused, muted: a.muted, controls: a.controls, audioBytes: a.webkitAudioDecodedByteCount || 0,
      playedSec: Math.round([...Array(a.played.length).keys()].reduce((t, i) => t + a.played.end(i) - a.played.start(i), 0)) }));
    const embeds = [...document.querySelectorAll('iframe')].map((f) => f.src || f.dataset.src || '').filter((s) => /youtube|youtu\.be|vimeo|wistia|loom|dailymotion/.test(s))
      .map((s) => ({ host: (s.match(/(youtube|vimeo|wistia|loom|dailymotion)/) || [])[1], autoplay: /[?&](autoplay|autopause)=1/.test(s), muted: /[?&](mute|muted)=1/.test(s), cc: /[?&]cc_load_policy=1|texttrack=/.test(s) }));
    const controls = [...document.querySelectorAll('button,[role=button],a,[role=switch],input[type=checkbox]')].filter(vis);
    const PAUSE = /(\bpause\b|\bstop\b|\bplay\b|\bmotion\b|\banimations?\b|停止|止め|一時停止|モーション|アニメーション|動き)/i;
    const pause = controls.find((b) => { const n = name(b); return n.length <= 40 && PAUSE.test(n); });
    const carousels = document.querySelectorAll('[aria-roledescription*="carousel" i],[aria-roledescription*="カルーセル"],.swiper,.slick-slider,.splide,[class*="carousel" i],[class*="slider" i],[class*="marquee" i],[class*="ticker" i],[class*="loop" i]').length;
    const infinite = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming?.().iterations === Infinity).length;
    const imgs = [...document.images].filter((i) => i.complete && i.naturalWidth > 40 && vis(i)).map((i) => i.currentSrc || i.src).filter((s) => /^https?:/.test(s) && /\.(gif|webp|png|apng)(\?|$)/i.test(s));
    return { videos, audios, embeds, pauseControl: pause ? name(pause).slice(0, 40) : null, carousels, infinite, animCandidates: [...new Set(imgs)].slice(0, 15) };
  });
}

// ---- アニメーション画像（GIF / WebP / APNG）を解析 ----
function parseAnimated(buf) {
  const u = new Uint8Array(buf);
  const s = (o, n) => String.fromCharCode(...u.subarray(o, o + n));
  if (s(0, 4) === 'GIF8') {
    let frames = 0, delay = 0, loop = null;
    for (let i = 0; i < u.length - 8; i++) {
      if (u[i] === 0x21 && u[i + 1] === 0xf9 && u[i + 2] === 0x04) { frames++; delay += (u[i + 4] | (u[i + 5] << 8)) * 10 || 100; }
      if (u[i] === 0x21 && u[i + 1] === 0xff && s(i + 3, 11) === 'NETSCAPE2.0') loop = u[i + 16] | (u[i + 17] << 8);
    }
    return frames > 1 ? { type: 'GIF', frames, ms: delay, infinite: loop === 0 } : null;
  }
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') {
    let i = 12, frames = 0, ms = 0, loop = null;
    while (i + 8 <= u.length) {
      const id = s(i, 4), size = u[i + 4] | (u[i + 5] << 8) | (u[i + 6] << 16) | (u[i + 7] << 24);
      if (id === 'ANIM') loop = u[i + 12] | (u[i + 13] << 8);
      if (id === 'ANMF') { frames++; ms += u[i + 8 + 12] | (u[i + 8 + 13] << 8) | (u[i + 8 + 14] << 16); }
      i += 8 + size + (size & 1);
    }
    return frames > 1 ? { type: 'WebP', frames, ms, infinite: loop === 0 } : null;
  }
  if (u[0] === 0x89 && s(1, 3) === 'PNG') {
    let i = 8, frames = 0, ms = 0, plays = null;
    while (i + 12 <= u.length) {
      const len = (u[i] << 24) | (u[i + 1] << 16) | (u[i + 2] << 8) | u[i + 3];
      const id = s(i + 4, 4);
      if (id === 'acTL') { frames = (u[i + 8] << 24) | (u[i + 9] << 16) | (u[i + 10] << 8) | u[i + 11]; plays = (u[i + 12] << 24) | (u[i + 13] << 16) | (u[i + 14] << 8) | u[i + 15]; }
      if (id === 'fcTL') { const num = (u[i + 28] << 8) | u[i + 29], den = ((u[i + 30] << 8) | u[i + 31]) || 100; ms += (num / den) * 1000; }
      if (id === 'IDAT' && plays === null) break; // 通常のPNG
      i += 12 + len;
    }
    return frames > 1 ? { type: 'APNG', frames, ms: Math.round(ms), infinite: plays === 0 } : null;
  }
  return null;
}

async function animatedImages(urls) {
  const out = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'Mozilla/5.0 a11y-gallery-watch' } });
      if (!res.ok) continue;
      const len = Number(res.headers.get('content-length') || 0);
      if (len > 6e6) continue;
      const a = parseAnimated(await res.arrayBuffer());
      if (a && (a.infinite || a.ms > 5000)) out.push({ url: url.slice(0, 120), ...a });
    } catch {}
  }
  return out;
}

export async function scrollTriggeredVideos(page) {
  const count = await page.evaluate(() => {
    const vids = [...document.querySelectorAll('video')].filter((v) => { const r = v.getBoundingClientRect(); return r.width > 60 && r.height > 60; });
    vids.forEach((v, i) => v.setAttribute('data-a11yw-video', i));
    return vids.length;
  });
  const out = [];
  for (let i = 0; i < Math.min(count, 4); i++) {
    const sel = `[data-a11yw-video="${i}"]`;
    const already = out.some((v) => v.stillPlaying);
    try {
      await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center', behavior: 'instant' }), sel);
      await sleep(1500);
      const s1 = await page.evaluate((sel) => { const v = document.querySelector(sel); const r = v.getBoundingClientRect(); return { t: v.currentTime, paused: v.paused, loop: v.loop, dur: v.duration, controls: v.controls, area: Math.round((r.width * r.height) / (innerWidth * innerHeight) * 1000) / 10 }; }, sel);
      const started = !s1.paused;
      let stillPlaying = false;
      // 1本目で「動き続ける」と確認できたら、残りは再生開始の有無だけ見る（時間短縮）
      if (started && !already) {
        await sleep(4500);
        const s2 = await page.evaluate((sel) => { const v = document.querySelector(sel); return { t: v.currentTime, paused: v.paused }; }, sel);
        stillPlaying = !s2.paused && (s2.t !== s1.t);
      } else if (started) stillPlaying = s1.loop || (s1.dur || 0) > 5;
      out.push({ started, stillPlaying, loop: s1.loop, controls: s1.controls, area: Math.min(100, s1.area) });
    } catch { /* 動画が消えた等は無視 */ }
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  return out;
}

// 「動きを減らす」設定のページ（すでに開いて5秒以上経っているもの）で、短く動きを確認
export async function reducedMotionSample(page) {
  try {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await sleep(300);
    const frames = await recordFrames(page, 3200);
    return movingFrom(frames, 3000);
  } catch (e) { return { error: String(e.message || e) }; }
}

// 通常設定（動きあり）の新しいページで計測
export async function motionAudit(browser, url, open, reduced) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference', locale: 'ja-JP', ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  const out = {};
  try {
    const t0 = Date.now();
    await open(page, url);
    const wait = 5500 - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    const WINDOW = 7000;
    const frames = await recordFrames(page, WINDOW + 200);
    const first = movingFrom(frames, WINDOW);
    out.flash = flashFrom(frames);
    const inv = await mediaInventory(page);
    // セカンドビュー：1画面分スクロールし、表示されてから5秒後以降も動いているか
    let second = null;
    const pageH = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    if (pageH > 300) {
      await page.evaluate(() => window.scrollTo({ top: innerHeight, behavior: 'instant' }));
      const f2 = await recordFrames(page, 7200);
      second = movingFrom(f2, 7000, 5000);
      const fl2 = flashFrom(f2);
      if (fl2.flashes > out.flash.flashes) out.flash = fl2;
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }
    // スクロールして表示されたときに再生が始まる動画（ループ動画が多い）：
    // 1本ずつ画面に入れて、再生が始まるか、表示から5秒を過ぎても再生が続くかを確かめる
    out.scrollVideos = await scrollTriggeredVideos(page);
    out.views = { first, second };
    out.moving = second && second.maxArea > first.maxArea && second.changedIntervals ? second : first;
    Object.assign(out, inv);
    out.animatedImages = await animatedImages(inv.animCandidates);
    delete out.animCandidates;
    out.reduced = reduced || null;
    // 判定
    const hint = inv.infinite > 0 || inv.carousels > 0 || inv.videos.some((v) => v.playing && (v.loop || (v.duration || 0) > 5));
    const firstMoving = first.changedIntervals >= 2 || (first.changedIntervals >= 1 && hint);
    const secondMoving = !!(second && (second.changedIntervals >= 2 || (second.changedIntervals >= 1 && hint)));
    const videoMoving = out.scrollVideos.some((v) => v.stillPlaying);
    out.movingAfter5s = firstMoving || secondMoving || videoMoving;
    out.movingViews = [firstMoving && 'ファーストビュー', secondMoving && 'セカンドビュー', videoMoving && 'スクロール先の動画'].filter(Boolean);
    if (videoMoving && !firstMoving && !secondMoving) {
      // 面積は動画の大きさ（ビューポート比）で代用
      out.moving = { ...out.moving, maxArea: Math.max(...out.scrollVideos.filter((v) => v.stillPlaying).map((v) => v.area)) };
    }
    out.reducedStillMoving = !!(reduced && !reduced.error && (reduced.changedIntervals >= 2 || (videoMoving && (reduced.videos || []).some((v) => v.stillPlaying))));
    // ユーザー操作なしに、音声付き・ミュートなしで3秒以上再生されたもの（1.4.2）
    out.autoAudio = [...inv.videos, ...inv.audios].some((m) => !m.muted && m.playedSec >= 3 && m.audioBytes > 10000);
    out.flashFail = out.flash.flashes > 3;
  } catch (e) {
    out.error = String(e.message || e).slice(0, 200);
  } finally {
    await ctx.close().catch(() => {});
  }
  return out;
}
