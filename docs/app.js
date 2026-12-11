(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { index: null, weekly: [], sourceName: {}, rows: [], shown: 0 };
  const PAGE = 24;

  // ---------- テーマ切り替え ----------
  const root = document.documentElement;
  const currentTheme = () => root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const syncTheme = () => $$('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === currentTheme())));
  $$('[data-theme-set]').forEach((b) => b.addEventListener('click', () => {
    root.dataset.theme = b.dataset.themeSet;
    try { localStorage.setItem('a11yw-theme', b.dataset.themeSet); } catch (e) {}
    syncTheme();
  }));
  syncTheme();

  // ---------- ナビの現在地 ----------
  const navLinks = $$('.gnav a');
  const markNav = () => {
    const ids = navLinks.map((a) => a.getAttribute('href').slice(1));
    let cur = ids[0];
    for (const id of ids) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < innerHeight * 0.35) cur = id; }
    navLinks.forEach((a) => {
      const on = a.getAttribute('href') === '#' + cur;
      a.classList.toggle('is-current', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  };
  addEventListener('scroll', () => requestAnimationFrame(markNav), { passive: true });

  // ---------- 共通 ----------
  function repoName() {
    const cfg = (window.A11YW_CONFIG || {}).repo;
    if (cfg) return cfg;
    const m = location.hostname.match(/^([^.]+)\.github\.io$/);
    if (m) { const seg = location.pathname.split('/').filter(Boolean)[0]; return seg ? `${m[1]}/${seg}` : `${m[1]}/${m[1]}.github.io`; }
    return '';
  }
  const fmtDate = (d) => (d ? d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1.$2.$3') : '—');
  const fmtTime = (iso) => iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const grade = (n) => (n >= 90 ? ['good', '良好'] : n >= 70 ? ['warn', '要改善'] : ['bad', '問題あり']);
  const srcLabel = (id) => (id === 'manual' ? '手動チェック' : state.sourceName[id] || id);
  const siteName = (r) => r.title || r.domain;
  const extIcon = '<svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path d="M9 2h5v5M14 2 7.5 8.5M12 9.5V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ext = (url, name) => `<a class="ext" href="${esc(url)}" target="_blank" rel="noopener"><span class="ext-label">サイトを見る</span><span class="ext-icon">${extIcon}</span><span class="visually-hidden">（${esc(name)}・新しいタブで開く）</span></a>`;
  const thumb = (s) => `<div class="thumb">${s.ogImage ? `<img src="${esc(s.ogImage)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</div>`;
  const scoreBadge = (n) => { const [, t] = grade(n); return `<span class="badge-line"><span class="num">${n}</span><small>点</small><span class="visually-hidden">（${t}）</span></span>`; };
  const moreBtn = (id, name) => `<button type="button" class="pill pill-solid pill-sm" data-detail="${esc(id)}">詳細 <span aria-hidden="true">→</span><span class="visually-hidden">：${esc(name)}</span></button>`;

  function card(s, rank, compact = false) {
    const b = s.breakdown || {};
    return `<li class="card">
      <div class="card-media">
        ${thumb(s)}
        ${rank ? `<span class="card-rank"><span class="visually-hidden">順位 </span>${rank}<span class="visually-hidden">位</span></span>` : ''}
        <span class="card-score">${scoreBadge(s.score)}</span>
        <span class="card-more">${moreBtn(s.id, siteName(s))}</span>
      </div>
      <h3 class="card-title">${esc(siteName(s))}</h3>
      <div class="card-meta"><time class="num" datetime="${esc(s.date)}">${fmtDate(s.date)}</time>${ext(s.url, siteName(s))}</div>
      ${compact ? '' : `<ul class="card-break" aria-label="内訳">
        <li>axe <span class="num">${b.axe}</span></li><li>コントラスト <span class="num">${b.contrast}</span></li>
        <li>キーボード <span class="num">${b.keyboard}</span></li><li>構造 <span class="num">${b.structure}</span></li>
        <li>動き <span class="num">${b.motion ?? '—'}</span></li></ul>
      <p class="src-tag">掲載元：${(s.sources || []).map(srcLabel).map(esc).join('、')}</p>`}
    </li>`;
  }

  // ---------- 今週のベスト ----------
  function renderPick() {
    const idx = state.index;
    const latest = state.weekly[0];
    const byId = Object.fromEntries(idx.sites.map((s) => [s.id, s]));
    let pick, runners, label, note;
    // 最新の木曜ピックが「今週」（今日〜6日前）なら確定版、それ以外は暫定
    const weekAgo = new Date(Date.parse(idx.today) - 6 * 86400e3).toISOString().slice(0, 10);
    if (latest && latest.pick && latest.week >= weekAgo && latest.week <= idx.today) {
      pick = byId[latest.pick.id] || { ...latest.pick, date: latest.week };
      runners = latest.runnersUp.map((r) => byId[r.id] || r).filter(Boolean);
      label = 'THURSDAY PICK';
      note = `${fmtDate(latest.range.from)}〜${fmtDate(latest.range.to)} に計測した ${latest.measured} サイトから、${fmtDate(latest.week)}（木）に選出`;
    } else {
      const ids = idx.thisWeek || [];
      pick = byId[ids[0]];
      runners = ids.slice(1).map((id) => byId[id]).filter(Boolean);
      label = 'PROVISIONAL';
      note = `${fmtDate(idx.weekRange.from)}〜${fmtDate(idx.weekRange.to)} の暫定1位。${fmtDate(idx.nextThursday)}（木）の朝に確定します`;
    }
    if (!pick) { $('#pick-body').innerHTML = '<div class="pick-card"><p>今週はまだ計測結果がありません。</p></div>'; return; }
    const [, gt] = grade(pick.score);
    $('#pick-body').innerHTML = `
      <article class="pick-card" aria-labelledby="pick-name">
        <div>
          <ul class="badges">
            <li class="badge-red">${label}<span class="visually-hidden">${label === 'PROVISIONAL' ? '（今週の暫定1位）' : '（今週のベスト）'}</span></li>
            <li class="badge-line"><span class="num">${pick.score}</span><small>点</small><span class="visually-hidden">（100点中・${gt}）</span></li>
          </ul>
          <h3 class="pick-name" id="pick-name">${esc(siteName(pick))}</h3>
          <div class="pick-meta"><time class="num" datetime="${esc(pick.date)}">${fmtDate(pick.date)}</time>${ext(pick.url, siteName(pick))}</div>
          ${moreBtn(pick.id, siteName(pick))}
          <p class="pick-note">${esc(note)}</p>
        </div>
        <div class="pick-media">${pick.ogImage ? `<img src="${esc(pick.ogImage)}" alt="" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</div>
      </article>`;
    $('#runners-sec').hidden = !runners.length;
    $('#pick-note').textContent = runners.length ? '今週のベスト候補に続く4サイト' : '';
    $('#runners').innerHTML = runners.map((r, i) => card(r, i + 2, true)).join('');
  }

  // ---------- ランキング ----------
  function filterRows() {
    const idx = state.index;
    const period = $('input[name=period]:checked').value;
    const src = $('#f-source').value;
    const q = $('#f-q').value.trim().toLowerCase();
    let rows = idx.sites.filter((s) => s.ok && !s.manual);
    if (period === 'week') rows = rows.filter((s) => s.date >= idx.weekRange.from && s.date <= idx.weekRange.to);
    else if (period === '30') { const from = new Date(Date.parse(idx.today) - 29 * 86400e3).toISOString().slice(0, 10); rows = rows.filter((s) => s.date >= from); }
    if (src) rows = rows.filter((s) => (s.sources || []).includes(src));
    if (q) rows = rows.filter((s) => (siteName(s) + ' ' + s.url).toLowerCase().includes(q));
    rows.sort((a, b) => b.score - a.score || a.axeSevere - b.axeSevere || b.breakdown.contrast - a.breakdown.contrast);
    state.rows = rows; state.shown = 0;
    $('#rank-list').innerHTML = rows.length ? '' : '<li class="muted">条件に合うサイトがありません。</li>';
    $('#rank-count').textContent = `${rows.length}サイト`;
    showMore(false);
  }
  function showMore(moveFocus) {
    const start = state.shown;
    const next = state.rows.slice(start, start + PAGE);
    $('#rank-list').insertAdjacentHTML('beforeend', next.map((s, i) => card(s, start + i + 1)).join(''));
    state.shown += next.length;
    const rest = state.rows.length - state.shown;
    const btn = $('#more');
    btn.hidden = rest <= 0;
    btn.textContent = `もっと見る（残り${rest}サイト）`;
    if (moveFocus && next.length) {
      const first = $('#rank-list').children[start]?.querySelector('[data-detail]');
      first?.focus();
    }
  }
  $('#more').addEventListener('click', () => showMore(true));

  function renderManual() {
    const list = state.index.sites.filter((s) => s.manual).slice(0, 12);
    $('#manual-list').innerHTML = list.length
      ? `<ul class="manual">${list.map((s) => `<li><span>${esc(siteName(s))}</span>${s.ok ? scoreBadge(s.score) : '<span class="g-bad">計測失敗</span>'}${moreBtn(s.id, siteName(s))}</li>`).join('')}</ul>`
      : '<p class="muted">まだありません。</p>';
  }

  function renderArchive() {
    const w = state.weekly.filter((x) => x.pick);
    $('#archive-list').innerHTML = w.length
      ? w.map((x) => `<li><time class="num" datetime="${esc(x.week)}">${fmtDate(x.week)}</time><button type="button" class="linkbtn" data-detail="${esc(x.pick.id)}">${esc(x.pick.title)}</button>${scoreBadge(x.pick.score)}<span class="muted small">${x.measured}サイト中</span></li>`).join('')
      : '<li class="muted">まだありません。最初の選出は木曜日の朝です。</li>';
  }

  // ---------- 詳細ダイアログ ----------
  const dlg = $('#detail');
  let opener = null;
  async function openDetail(id, fromHash = false) {
    opener = fromHash ? null : document.activeElement;
    $('#detail-title').textContent = '読み込み中…';
    $('#detail-body').innerHTML = '';
    if (!dlg.open) dlg.showModal();
    $('#detail-close').focus();
    try {
      const r = await fetch(`data/results/${encodeURIComponent(id)}.json`, { cache: 'no-cache' }).then((x) => { if (!x.ok) throw new Error(x.status); return x.json(); });
      $('#detail-title').textContent = r.static?.title || r.domain;
      $('#detail-body').innerHTML = detailHTML(r);
      history.replaceState(null, '', `#site-${id}`);
    } catch (e) {
      $('#detail-title').textContent = '読み込めませんでした';
      $('#detail-body').innerHTML = `<p>結果ファイルが見つかりません（${esc(e.message)}）。古い結果は自動で削除されます。</p>`;
    }
  }
  dlg.addEventListener('close', () => {
    if (location.hash.startsWith('#site-')) history.replaceState(null, '', location.pathname + location.search);
    if (opener && document.contains(opener)) opener.focus();
  });
  $('#detail-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

  function detailHTML(r) {
    const lv = { bad: '問題', warn: '注意', good: '良い点' };
    if (!r.ok) return `<p>${ext(r.url, r.domain)}</p><p>計測できませんでした：${esc(r.error)}</p>`;
    const s = r.static || {}, k = r.keyboard || {}, m = r.menu || {}, c = r.contrast || {}, b = r.breakdown, md = r.media;
    const yes = (v) => (v == null ? '—' : v ? 'はい' : '<strong class="g-bad">いいえ</strong>');
    return `<div class="detail">
      <div class="d-top">${scoreBadge(r.score)}<time class="num" datetime="${esc(r.date)}">${fmtDate(r.date)}</time>${ext(r.url, r.static?.title || r.domain)}<span class="muted small">掲載元：${(r.sources || []).map(srcLabel).map(esc).join('、')}</span></div>
      <dl class="bars">
        <div><dt>axe</dt><dd class="g-${grade(b.axe)[0]}">${b.axe}</dd></div>
        <div><dt>コントラスト</dt><dd class="g-${grade(b.contrast)[0]}">${b.contrast}</dd></div>
        <div><dt>キーボード</dt><dd class="g-${grade(b.keyboard)[0]}">${b.keyboard}</dd></div>
        <div><dt>構造</dt><dd class="g-${grade(b.structure)[0]}">${b.structure}</dd></div>
        <div><dt>動き</dt>${b.motion == null ? '<dd>—<span class="visually-hidden">（未計測）</span></dd>' : `<dd class="g-${grade(b.motion)[0]}">${b.motion}</dd>`}</div>
      </dl>
      <h3 class="sub">指摘</h3>
      <ul class="findings">${r.findings.map((f) => `<li><span class="lv lv-${f.level}">${lv[f.level]}</span><span><strong>${esc(f.area)}</strong>　${esc(f.text)}</span></li>`).join('')}</ul>
      <div class="d-grid">
        <section><h3>構造</h3><dl class="kv">
          <dt>lang</dt><dd>${esc(s.lang) || '<strong class="g-bad">なし</strong>'}</dd>
          <dt>h1</dt><dd>${s.h1Count}個${s.h1Text?.[0] ? `「${esc(s.h1Text[0].slice(0, 30))}」` : ''}</dd>
          <dt>main</dt><dd>${yes(s.hasMain)}</dd>
          <dt>スキップ</dt><dd>${s.skipLink ? esc(s.skipLink) : 'なし'}</dd>
          <dt>320px幅</dt><dd>${r.reflow ? (r.reflow.overflow ? `${r.reflow.overflow}pxはみ出し` : '横スクロールなし') : '—'}</dd>
        </dl></section>
        <section><h3>キーボード（PC）</h3><dl class="kv">
          <dt>Tab停止数</dt><dd>${k.stops ?? '—'}</dd>
          <dt>見える割合</dt><dd>${k.indicatorRatio != null ? Math.round(k.indicatorRatio * 100) + '%' : '—'}</dd>
          <dt>見えない要素へ</dt><dd>${k.hiddenFocusCount ?? 0}か所</dd>
          <dt>枠が3:1未満</dt><dd>${k.weakOutlineCount ?? 0}か所</dd>
        </dl></section>
        <section><h3>スマホメニュー</h3>${m.found ? `<dl class="kv">
          <dt>名前</dt><dd>${m.name ? esc(m.name) : '<strong class="g-bad">なし</strong>'}</dd>
          <dt>Enterで開く</dt><dd>${yes(m.opened)}</dd>
          <dt>aria-expanded</dt><dd>${yes(m.hasExpanded)}</dd>
          <dt>中に留まる</dt><dd>${yes(m.focusStays)}</dd>
          <dt>Escで閉じる</dt><dd>${yes(m.escCloses)}</dd>
          <dt>ボタンに戻る</dt><dd>${yes(m.focusReturns)}</dd></dl>` : '<p class="muted">メニューボタンは見つかりませんでした（ナビが常に表示されている可能性）。</p>'}</section>
        <section><h3>動き・メディア</h3>${md && !md.error ? `<dl class="kv">
          <dt>5秒後も動く</dt><dd>${md.movingAfter5s ? `はい（${esc((md.movingViews || []).join('・'))}・画面の約${md.moving.maxArea}%）` : 'いいえ'}</dd>
          <dt>止めるボタン</dt><dd>${md.pauseControl ? esc(md.pauseControl.slice(0, 24)) : (md.movingAfter5s ? '<strong class="g-bad">見つからない</strong>' : '—')}</dd>
          <dt>動きを減らす設定</dt><dd>${md.movingAfter5s ? (md.reducedStillMoving ? '<strong class="g-bad">動き続ける</strong>' : '止まる') : '—'}</dd>
          <dt>点滅</dt><dd>${md.flashFail ? `<strong class="g-bad">${md.flash.flashes}回/秒</strong>` : `問題なし（最大${md.flash?.flashes ?? 0}回/秒）`}</dd>
          <dt>自動再生の音</dt><dd>${md.autoAudio ? '<strong class="g-bad">鳴る</strong>' : 'なし'}</dd>
          <dt>動画</dt><dd>${(md.videos || []).length}本${(md.videos || []).length ? `（字幕トラック ${md.videos.filter((v) => v.captions).length}本）` : ''}</dd>
          <dt>埋め込み動画</dt><dd>${(md.embeds || []).length}本</dd>
          <dt>アニメ画像</dt><dd>${(md.animatedImages || []).length}個</dd></dl>` : '<p class="muted">このサイトは動きの計測を追加する前に計測されました。次に計測されたときに表示されます。</p>'}</section>
      </div>
      ${c.fails?.length ? `<h3>コントラストがAA未満のテキスト（実画面で測定・低い順）</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="コントラスト不合格の一覧"><table class="mini"><thead><tr><th scope="col">テキスト</th><th scope="col">比</th><th scope="col">サイズ</th><th scope="col">文字色</th></tr></thead><tbody>
        ${c.fails.map((f) => `<tr><td>${esc(f.text)}</td><td class="num">${f.ratio}:1</td><td class="num">${f.fs}px${f.large ? '（大）' : ''}</td><td><span class="swatch" style="background:${esc(f.color)}" aria-hidden="true"></span><code>${esc(f.color)}</code></td></tr>`).join('')}
        </tbody></table></div>` : ''}
      ${r.axeMerged?.length ? `<h3>axe-core の違反</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="axeの違反一覧"><table class="mini"><thead><tr><th scope="col">重要度</th><th scope="col">内容</th><th scope="col">該当</th><th scope="col">例</th></tr></thead><tbody>
        ${r.axeMerged.map((v) => `<tr><td>${esc(v.impact)}</td><td><a href="${esc(v.helpUrl)}" target="_blank" rel="noopener">${esc(v.help)}<span class="visually-hidden">（新しいタブで開く）</span></a><br><code>${esc(v.id)}</code></td><td>${v.count}か所（${esc(v.where.join('/'))}）</td><td>${v.samples.map((x) => `<code>${esc(x.html)}</code>`).join('<br>')}</td></tr>`).join('')}
        </tbody></table></div>` : ''}
    </div>`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-detail]');
    if (b) openDetail(b.dataset.detail);
  });

  // ---------- URL指定チェック ----------
  $('#check-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#check-url');
    const err = $('#check-error');
    let u;
    try { u = new URL(input.value.trim()); if (!/^https?:$/.test(u.protocol)) throw 0; } catch {
      err.textContent = 'https:// から始まるURLを入力してください。';
      input.setAttribute('aria-invalid', 'true'); input.focus(); return;
    }
    input.removeAttribute('aria-invalid');
    const repo = repoName();
    if (!repo) { err.textContent = 'リポジトリ名が分かりません。docs/config.js の repo を設定してください。'; return; }
    err.textContent = '';
    const q = new URLSearchParams({ template: 'a11y-check.yml', title: `[計測] ${u.hostname}`, url: u.toString() });
    window.open(`https://github.com/${repo}/issues/new?${q}`, '_blank', 'noopener');
  });

  $$('input[name=period]').forEach((r) => r.addEventListener('change', filterRows));
  $('#f-source').addEventListener('change', filterRows);
  $('#f-q').addEventListener('input', filterRows);

  // ---------- 読み込み ----------
  Promise.all([
    fetch('data/index.json', { cache: 'no-cache' }).then((r) => r.json()),
    fetch('data/weekly.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => []),
  ]).then(([index, weekly]) => {
    state.index = index; state.weekly = weekly;
    index.sources.forEach((s) => (state.sourceName[s.id] = s.name));
    $('#f-source').insertAdjacentHTML('beforeend', index.sources.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join(''));
    $('#stat-updated').textContent = fmtTime(index.generatedAt);
    $('#stat-count').textContent = index.sites.filter((s) => s.ok).length.toLocaleString('ja-JP');
    $('#stat-queue').textContent = `${index.queueLength}件`;
    $('#stat-next').textContent = `${fmtDate(index.nextThursday)}（木）`;
    // 今週の計測がまだ無い（木曜の選出直後など）ときは「30日」を初期表示にする
    if (!index.sites.some((x) => x.ok && !x.manual && x.date >= index.weekRange.from)) $('#p-30').checked = true;
    renderPick(); filterRows(); renderManual(); renderArchive(); markNav();
    const m = location.hash.match(/^#site-([a-f0-9]+)$/);
    if (m) openDetail(m[1], true);
  }).catch(() => {
    $('#pick-body').innerHTML = '<div class="pick-card"><p>データを読み込めませんでした。最初の巡回が終わるまでお待ちください。</p></div>';
  });
})();
