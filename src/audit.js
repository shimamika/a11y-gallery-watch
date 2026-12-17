// 1サイト分のアクセシビリティ計測
// 1) HTML構造の静的チェック  2) axe-core（PC・スマホ）  3) 実画面ピクセルでのコントラスト
// 4) キーボード操作（Tab移動・フォーカスの見え方・スマホメニュー）  5) リフロー・動きの抑制
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PNG } from 'pngjs';
import { limits } from '../config/sources.js';
import { score } from './lib/score.js';
import { motionAudit, reducedMotionSample, scrollTriggeredVideos } from './motion.js';

const require = createRequire(import.meta.url);
const AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function open(page, url) {
  const res = await page.goto(url, { waitUntil: 'load', timeout: limits.pageTimeoutMs });
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await sleep(1500);
  return res;
}

async function scrollThrough(page) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  const max = Math.min(h, limits.maxScreenshotHeight);
  for (let y = 0; y < max; y += 700) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), y);
    await sleep(120);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await sleep(600);
}

async function runAxe(page) {
  await page.addScriptTag({ content: AXE_SOURCE });
  return page.evaluate(async (tags) => {
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
    return r.violations.map((v) => ({
      id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl,
      wcag: v.tags.filter((t) => /^wcag\d/.test(t)),
      count: v.nodes.length,
      samples: v.nodes.slice(0, 3).map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 160) })),
    }));
  }, AXE_TAGS);
}

// ---------- 1) 静的チェック ----------
async function staticChecks(page) {
  return page.evaluate(() => {
    const txt = (e) => (e?.textContent || '').replace(/\s+/g, ' ').trim();
    const h1s = [...document.querySelectorAll('h1')].filter((h) => !h.closest('[hidden],template'));
    const vp = document.querySelector('meta[name=viewport]')?.content || '';
    const maxScale = parseFloat((vp.match(/maximum-scale\s*=\s*([\d.]+)/) || [])[1] || '10');
    const imgs = [...document.images];
    const firstLinks = [...document.querySelectorAll('a[href^="#"]')].slice(0, 5);
    const skip = firstLinks.find((a) => /skip|本文|メイン|コンテンツ|content|main/i.test(txt(a) + (a.getAttribute('aria-label') || '')));
    const h1Name = h1s.map((h) => {
      const parts = [];
      h.querySelectorAll('[aria-label]').forEach((x) => parts.push(x.getAttribute('aria-label')));
      return (h.getAttribute('aria-label') || txt(h) || parts.join(' ') || h.querySelector('img[alt]')?.alt || '').slice(0, 80);
    });
    return {
      title: document.title.trim(),
      lang: document.documentElement.getAttribute('lang') || '',
      h1Count: h1s.length,
      h1Text: h1Name,
      hasMain: !!document.querySelector('main,[role=main]'),
      skipLink: skip ? txt(skip) || skip.getAttribute('aria-label') : null,
      zoomBlocked: /user-scalable\s*=\s*(no|0)/i.test(vp) || maxScale < 2,
      imgTotal: imgs.length,
      imgNoAlt: imgs.filter((i) => !i.hasAttribute('alt') && !i.closest('[aria-hidden=true]') && i.getAttribute('role') !== 'presentation').length,
      ogImage: document.querySelector('meta[property="og:image"]')?.content || '',
      description: (document.querySelector('meta[name=description]')?.content || document.querySelector('meta[property="og:description"]')?.content || '').slice(0, 160),
    };
  });
}

// ---------- 3) 実画面のコントラスト ----------
function lum([r, g, b]) {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export async function contrastCheck(page) {
  await scrollThrough(page);
  const items = await page.evaluate((maxH) => {
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const a = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [a[0], a[1], a[2], a.length > 3 ? a[3] : 1]; };
    const out = []; const seen = new Set();
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode()) && out.length < 500) {
      const t = n.textContent.trim();
      if (!t || t.length < 1) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[aria-hidden="true"],template,script,style,noscript,svg,dialog:not([open]),[hidden]')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.position === 'fixed' || cs.position === 'sticky') continue;
      let op = 1; for (let x = el; x; x = x.parentElement) op *= +getComputedStyle(x).opacity; if (op < 0.1) continue;
      const fg = parse(cs.color); if (!fg || fg[3] === 0) continue;
      if (cs.webkitTextFillColor && /rgba\(.*,\s*0\)/.test(cs.webkitTextFillColor)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const r = rg.getBoundingClientRect();
      const y = r.top + scrollY;
      if (r.width < 4 || r.height < 4 || y + r.height > maxH || r.left < 0 || r.right > innerWidth) continue;
      // 背景と色を混ぜる表現（mix-blend-mode）は実画面の色が計算できないので対象外
      let blend = false; for (let x = el; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).mixBlendMode !== 'normal') { blend = true; break; }
      if (blend) continue;
      const fs = parseFloat(cs.fontSize), fw = +cs.fontWeight;
      out.push({ el, text: t.slice(0, 40), x: r.left + scrollX, y, w: r.width, h: r.height, fg, alpha: fg[3] * op, fs, large: fs >= 24 || (fs >= 18.66 && fw >= 700) });
    }
    // 文字の上に別の要素（ローディング画面・固定ヘッダー・モーダル等）が重なっていないか、画面を送りながら確認
    const vh = innerHeight; const total = Math.min(document.documentElement.scrollHeight, maxH);
    const visible = [];
    for (let top = 0; top < total; top += vh) {
      window.scrollTo({ top, behavior: 'instant' });
      for (const it of out) {
        if (it.y < top || it.y >= top + vh) continue;
        const cx = it.x - scrollX + it.w / 2, cy = it.y - scrollY + it.h / 2;
        if (cy < 0 || cy >= vh) continue;
        const hit = document.elementFromPoint(cx, cy);
        if (hit && (hit === it.el || it.el.contains(hit) || hit.contains(it.el))) visible.push(it);
      }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    return visible.map(({ el, ...rest }) => rest);
  }, limits.maxScreenshotHeight);
  if (!items.length) return { measured: 0, items: [] };

  await page.addStyleTag({ content: '*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important;caret-color:transparent!important}' });
  await sleep(400);
  const fullH = await page.evaluate(() => document.documentElement.scrollHeight);
  const vw = page.viewportSize().width;
  const buf = await page.screenshot({ fullPage: true, clip: fullH > limits.maxScreenshotHeight ? { x: 0, y: 0, width: vw, height: limits.maxScreenshotHeight } : undefined, animations: 'disabled' });
  const png = PNG.sync.read(buf);
  const results = [];
  for (const it of items) {
    const x0 = Math.max(0, Math.floor(it.x)), y0 = Math.max(0, Math.floor(it.y));
    const x1 = Math.min(png.width, Math.ceil(it.x + it.w)), y1 = Math.min(png.height, Math.ceil(it.y + it.h));
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    const ratios = [];
    const stepX = Math.max(1, Math.floor((x1 - x0) / 40)), stepY = Math.max(1, Math.floor((y1 - y0) / 8));
    for (let y = y0; y < y1; y += stepY) for (let x = x0; x < x1; x += stepX) {
      const i = (y * png.width + x) * 4;
      const bg = [png.data[i], png.data[i + 1], png.data[i + 2]];
      const a = Math.min(1, it.alpha);
      const fg = it.fg.slice(0, 3).map((c, k) => c * a + bg[k] * (1 - a));
      ratios.push(ratio(fg, bg));
    }
    ratios.sort((p, q) => p - q);
    const med = ratios[Math.floor(ratios.length / 2)];
    if (med < 1.1) continue; // 背景と同色＝実質見えない文字（重なり・特殊表現の可能性）は計測不能として除外
    results.push({ text: it.text, ratio: Math.round(med * 100) / 100, fs: Math.round(it.fs), large: it.large, color: `rgb(${it.fg.slice(0, 3).join(',')})` });
  }
  const need = (r) => (r.large ? 3 : 4.5);
  const needAAA = (r) => (r.large ? 4.5 : 7);
  const fails = results.filter((r) => r.ratio < need(r));
  return {
    measured: results.length,
    passAA: results.length - fails.length,
    passAAA: results.filter((r) => r.ratio >= needAAA(r)).length,
    min: results.length ? Math.min(...results.map((r) => r.ratio)) : null,
    fails: fails.sort((a, b) => a.ratio - b.ratio).slice(0, 15),
  };
}

// ---------- 4) キーボード操作（PC） ----------
async function keyboardCheck(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur?.(); });
  await page.mouse.click(1, 1).catch(() => {});
  await page.evaluate(() => document.activeElement?.blur?.());
  const stops = [];
  let bodyHits = 0;
  for (let i = 0; i < limits.maxTabStops; i++) {
    await page.keyboard.press('Tab');
    await sleep(120);
    const info = await page.evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body || el === document.documentElement) return { body: true };
      const props = ['outlineStyle', 'outlineWidth', 'outlineColor', 'boxShadow', 'backgroundColor', 'color', 'borderTopColor', 'borderBottomColor', 'borderBottomWidth', 'textDecorationLine', 'filter', 'transform', 'opacity'];
      const snap = () => {
        const s = {};
        const cs = getComputedStyle(el);
        props.forEach((p) => (s[p] = cs[p]));
        for (const pe of ['::before', '::after']) { const c = getComputedStyle(el, pe); s[pe] = [c.content, c.backgroundColor, c.borderTopColor, c.opacity, c.transform, c.width, c.boxShadow, c.outlineStyle].join('|'); }
        [...el.querySelectorAll('*')].slice(0, 4).forEach((c, k) => { const cc = getComputedStyle(c); s['c' + k] = [cc.color, cc.backgroundColor, cc.textDecorationLine, cc.transform, cc.boxShadow].join('|'); });
        [...(el.labels || [])].slice(0, 2).forEach((l, k) => { const lc = getComputedStyle(l); s['l' + k] = [lc.outlineStyle, lc.outlineWidth, lc.boxShadow, lc.backgroundColor, lc.color, lc.textDecorationLine].join('|'); });
        return s;
      };
      const r = el.getBoundingClientRect();
      let hiddenBy = null, op = 1;
      for (let x = el; x && x.nodeType === 1; x = x.parentElement) {
        const c = getComputedStyle(x);
        op *= +c.opacity;
        if (c.visibility === 'hidden' || c.display === 'none') hiddenBy = 'hidden';
        if (x.getAttribute('aria-hidden') === 'true') hiddenBy = 'aria-hidden';
      }
      // 見た目を隠したラジオ・チェックボックスは、表示されているラベルを実体として扱う（よくある正しい作り）
      const proxyLabel = el.matches('input[type=radio],input[type=checkbox]') && op < 0.05
        ? [...(el.labels || [])].find((l) => { const lr = l.getBoundingClientRect(); return lr.width > 0 && lr.height > 0 && getComputedStyle(l).visibility !== 'hidden'; })
        : null;
      if (proxyLabel) op = 1;
      const offscreen = r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth;
      const focused = snap();
      el.blur();
      const blurred = snap();
      el.focus({ preventScroll: true });
      const changed = Object.keys(focused).filter((k) => focused[k] !== blurred[k]);
      const outline = focused.outlineStyle !== 'none' && parseFloat(focused.outlineWidth) > 0;
      const outlineAuto = focused.outlineStyle === 'auto'; // ブラウザ標準の2色リング
      // アウトラインの色と、周囲の背景色のコントラスト（ざっくり）
      let bg = null;
      for (let x = el.parentElement; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; const m = c.match(/rgba?\(([^)]+)\)/); if (m) { const a = m[1].split(/[\s,/]+/).map(Number); if ((a[3] ?? 1) > 0.9) { bg = a.slice(0, 3); break; } } }
      const oc = (focused.outlineColor.match(/rgba?\(([^)]+)\)/) || [])[1]?.split(/[\s,/]+/).map(Number).slice(0, 3);
      const name = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('title') || el.querySelector('img')?.alt || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      return { tag: el.tagName.toLowerCase(), name, visible: changed.length > 0, outline, outlineAuto, outlineRGB: oc, bgRGB: bg, hiddenBy, invisible: op < 0.05, offscreen, sig: el.tagName + name + Math.round(r.x) + Math.round(r.y + scrollY), href: el.getAttribute('href') || '' };
    });
    if (info.body) { bodyHits++; if (bodyHits >= 2 || stops.length > 3) break; continue; }
    if (stops.length && stops[0].sig === info.sig) break; // 一周した
    if (stops.length >= 3 && stops.slice(-3).every((s) => s.sig === info.sig)) { stops.push({ ...info, trap: true }); break; }
    if (info.outline && info.outlineRGB && info.bgRGB) info.outlineContrast = Math.round(ratio(info.outlineRGB, info.bgRGB) * 100) / 100;
    stops.push(info);
  }
  const real = stops.filter((s) => !s.trap);
  const shown = real.filter((s) => !s.hiddenBy && !s.invisible);
  const noIndicator = shown.filter((s) => !s.visible);
  const weakOutline = shown.filter((s) => s.visible && s.outline && !s.outlineAuto && s.outlineContrast != null && s.outlineContrast < 3 && s.outlineRGB);
  const hidden = real.filter((s) => s.hiddenBy || s.invisible);
  return {
    stops: real.length,
    trapped: stops.some((s) => s.trap),
    indicatorRatio: shown.length ? (shown.length - noIndicator.length) / shown.length : 1,
    noIndicator: noIndicator.slice(0, 10).map((s) => `${s.tag}「${s.name}」`),
    weakOutline: weakOutline.slice(0, 10).map((s) => `${s.tag}「${s.name}」(${s.outlineContrast}:1)`),
    weakOutlineCount: weakOutline.length,
    hiddenFocus: hidden.slice(0, 10).map((s) => `${s.tag}「${s.name}」`),
    hiddenFocusCount: hidden.length,
    skipLinkFirst: !!real.slice(0, 3).find((s) => s.tag === 'a' && /^#/.test(s.href) && /skip|本文|メイン|コンテンツ|content|main/i.test(s.name)),
  };
}

// ---------- 動き ----------
async function motionCheck(page) {
  const count = () => page.evaluate(() => {
    const anims = document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getComputedTiming?.().iterations === Infinity));
    const vids = [...document.querySelectorAll('video')].filter((v) => !v.paused && v.autoplay);
    return { infinite: anims.length, autoplayVideos: vids.length };
  });
  const reduced = await count();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await sleep(1000);
  const normal = await count();
  const pauseControl = await page.evaluate(() => !![...document.querySelectorAll('button,[role=button],a')].find((b) => /pause|stop|停止|一時停止|motion|アニメーション|動き/i.test((b.getAttribute('aria-label') || '') + ' ' + b.textContent)));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  return { infiniteReduced: reduced.infinite, infiniteNormal: normal.infinite, autoplayVideosReduced: reduced.autoplayVideos, pauseControl };
}

// ---------- スマホ：メニュー・リフロー ----------
export async function mobileCheck(context, url) {
  const page = await context.newPage();
  const out = { axe: [], menu: null, reflow: null };
  try {
    await open(page, url);
    // メニューボタンを探す（画面上部のボタン）。ヘッダーが遅れて表示されるサイトがあるので数回試す
    let foundMenu = false;
    for (let t = 0; t < 10 && !foundMenu; t++) {
      foundMenu = await page.evaluate(() => {
        const cands = [...document.querySelectorAll('button,[role=button],a[aria-expanded],[aria-controls]')].filter((b) => {
          const r = b.getBoundingClientRect(); const cs = getComputedStyle(b);
          return r.top < 140 && r.bottom > 0 && r.width > 10 && r.height > 10 && cs.visibility !== 'hidden' && cs.display !== 'none' && !b.closest('[aria-hidden=true]');
        });
        const rank = (b) => (b.hasAttribute('aria-expanded') ? 3 : 0) + (/menu|nav|メニュー|hamburger|toggle|drawer|burger/i.test(String(b.className) + ' ' + (b.getAttribute('aria-label') || '') + b.textContent + (b.id || '')) ? 2 : 0);
        const best = cands.sort((a, b) => rank(b) - rank(a))[0];
        if (best && rank(best) > 0) { best.setAttribute('data-a11yw-menu', ''); return true; }
        return false;
      });
      if (!foundMenu) await sleep(800);
    }
    const el = foundMenu ? page.locator('[data-a11yw-menu]').first() : null;
    out.axe = await runAxe(page); // ヘッダー等が表示されてから実行
    if (el) {
      const snap = await el.ariaSnapshot().catch(() => '');
      const name = (snap.match(/^- \w+ "(.+?)"/m) || [])[1] || '';
      const before = await el.evaluate((b) => ({ expanded: b.getAttribute('aria-expanded'), controls: b.getAttribute('aria-controls') }));
      const visibleLinks = () => page.evaluate(() => [...document.querySelectorAll('a[href]')].filter((a) => { const r = a.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(a).visibility !== 'hidden'; }).length);
      const linksBefore = await visibleLinks();
      await el.focus();
      await page.keyboard.press('Enter');
      await sleep(900);
      const after = await el.evaluate((b) => b.getAttribute('aria-expanded'));
      const linksAfter = await visibleLinks();
      const opened = after === 'true' || linksAfter > linksBefore;
      let focusStays = null, escCloses = null, focusReturns = null;
      if (opened) {
        // 開いた後、Tabで10回進んでもメニュー（ボタン・controls先・ヘッダー/ダイアログ）内に留まるか
        let outside = 0;
        for (let i = 0; i < 10; i++) {
          await page.keyboard.press('Tab');
          await sleep(80);
          const inside = await page.evaluate(({ controls }) => {
            let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
            if (!a || a === document.body) return true;
            const target = controls && document.getElementById(controls);
            if (target && target.contains(a)) return true;
            if (a.closest('header,[role=dialog],dialog,nav,[aria-modal=true]')) return true;
            const r = a.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && !a.closest('main');
          }, before);
          if (!inside) outside++;
        }
        focusStays = outside === 0;
        await page.keyboard.press('Escape');
        await sleep(700);
        const st = await el.evaluate((b) => {
          let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
          return { expanded: b.getAttribute('aria-expanded'), returned: a === b || b.contains(a) };
        });
        escCloses = st.expanded === 'false' || (st.expanded == null && (await visibleLinks()) <= linksBefore);
        focusReturns = st.returned;
      }
      out.menu = { found: true, name, hasExpanded: before.expanded != null, expandedToggles: before.expanded === 'false' && after === 'true', opened, focusStays, escCloses, focusReturns };
    } else {
      out.menu = { found: false };
    }
    await page.setViewportSize({ width: 320, height: 640 });
    await sleep(800);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    out.reflow = { width320: sw, overflow: Math.max(0, sw - 320) };
  } catch (e) {
    out.error = String(e.message || e);
  } finally {
    await page.close();
  }
  return out;
}

export async function auditSite(browser, url) {
  const started = Date.now();
  const result = { url, auditedAt: new Date().toISOString(), ok: false };
  const pc = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'ja-JP', ignoreHTTPSErrors: true });
  const sp = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'ja-JP', ignoreHTTPSErrors: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  try {
    const page = await pc.newPage();
    const loadedAt = Date.now();
    const res = await open(page, url);
    result.status = res?.status();
    result.finalUrl = page.url();
    if (result.status >= 400) throw new Error(`HTTP ${result.status}`);
    result.static = await staticChecks(page);
    result.axePC = await runAxe(page);
    // 「動きを減らす」設定で、読み込み5秒後にまだ動いているか
    const since = Date.now() - loadedAt;
    if (since < 5500) await sleep(5500 - since);
    result.motionReduced = await reducedMotionSample(page);
    // 「動きを減らす」設定でも、スクロール先の動画が再生され続けるか
    if (result.motionReduced && !result.motionReduced.error) result.motionReduced.videos = await scrollTriggeredVideos(page).catch(() => []);
    result.motion = await motionCheck(page).catch((e) => ({ error: String(e.message) }));
    result.keyboard = await keyboardCheck(page).catch((e) => ({ error: String(e.message) }));
    // キーボード操作でページ状態が変わるので読み込み直してからコントラスト
    await open(page, url);
    result.contrast = await contrastCheck(page).catch((e) => ({ error: String(e.message), measured: 0 }));
    await page.close();
    const m = await mobileCheck(sp, url);
    result.axeSP = m.axe;
    result.menu = m.menu;
    result.reflow = m.reflow;
    if (m.error) result.mobileError = m.error;
    // 通常設定での動き・点滅・動画/音声・アニメーション画像
    result.media = await motionAudit(browser, url, open, result.motionReduced).catch((e) => ({ error: String(e.message) }));
    result.ok = true;
  } catch (e) {
    result.error = String(e.message || e).slice(0, 300);
  } finally {
    await pc.close().catch(() => {});
    await sp.close().catch(() => {});
  }
  result.durationSec = Math.round((Date.now() - started) / 1000);
  if (result.ok) Object.assign(result, score(result));
  return result;
}
