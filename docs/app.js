(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const state = { index: null, weekly: [], sourceName: {} };

  // ---- リポジトリ名（URL指定チェック用）----
  function repoName() {
    const cfg = (window.A11YW_CONFIG || {}).repo;
    if (cfg) return cfg;
    const m = location.hostname.match(/^([^.]+)\.github\.io$/);
    if (m) {
      const seg = location.pathname.split('/').filter(Boolean)[0];
      return seg ? `${m[1]}/${seg}` : `${m[1]}/${m[1]}.github.io`;
    }
    return '';
  }

  const fmtDate = (d) => (d ? d.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1.$2.$3') : '—');
  const fmtTime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    return d.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  const grade = (n) => (n >= 90 ? ['good', '◎ 良好'] : n >= 70 ? ['warn', '△ 要改善'] : ['bad', '✕ 問題あり']);
  const srcLabel = (id) => (id === 'manual' ? '手動' : state.sourceName[id] || id);
  const siteName = (r) => r.title || r.domain;

  function bars(b) {
    const rows = [['axe', b.axe], ['コントラスト', b.contrast], ['キーボード', b.keyboard], ['構造', b.structure]];
    return `<dl class="bars">${rows.map(([k, v]) => `<div class="bar"><dt>${k}</dt><dd><span class="meter" aria-hidden="true"><span style="width:${v}%"></span></span><span class="num">${v}<span class="visually-hidden">点</span></span></dd></div>`).join('')}</dl>`;
  }

  // ---- 今週のベスト ----
  function renderPick() {
    const idx = state.index;
    const latest = state.weekly[0];
    const today = idx.today;
    const byId = Object.fromEntries(idx.sites.map((s) => [s.id, s]));
    let pickSite, runners, label, note;
    if (latest && latest.week === today && latest.pick) {
      pickSite = byId[latest.pick.id] || latest.pick;
      runners = latest.runnersUp.map((r) => byId[r.id] || r);
      label = `${fmtDate(latest.week)} 選出`;
      note = `${fmtDate(latest.range.from)}〜${fmtDate(latest.range.to)} に計測した ${latest.measured} サイトから選出しました。`;
    } else {
      const ids = idx.thisWeek || [];
      pickSite = byId[ids[0]];
      runners = ids.slice(1).map((id) => byId[id]).filter(Boolean);
      label = '暫定1位';
      note = `${fmtDate(idx.weekRange.from)}〜${fmtDate(idx.weekRange.to)} の暫定順位です。${fmtDate(idx.nextThursday)}（木）の朝に確定します。`;
    }
    $('#pick-note').textContent = note;
    if (!pickSite) { $('#pick-body').innerHTML = '<p class="muted">今週はまだ計測結果がありません。</p>'; return; }
    const b = pickSite.breakdown;
    $('#pick-body').innerHTML = `
      <article class="pick" aria-labelledby="pick-name">
        <div class="pick-media">${pickSite.ogImage ? `<img src="${esc(pickSite.ogImage)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}</div>
        <div class="pick-body">
          <span class="pick-label">${esc(label)}</span>
          <h3 class="pick-title" id="pick-name">${esc(siteName(pickSite))}</h3>
          <a class="pick-url" href="${esc(pickSite.url)}" target="_blank" rel="noopener">${esc(pickSite.url)}<span class="visually-hidden">（新しいタブで開く）</span></a>
          <p class="score-big"><strong>${pickSite.score}</strong><span>点 / 100</span></p>
          ${b ? bars(b) : ''}
          <p class="small muted">掲載元：${(pickSite.sources || []).map(srcLabel).join('、')}</p>
          <div><button type="button" class="btn-ghost" data-detail="${esc(pickSite.id)}">詳しい計測結果を見る</button></div>
        </div>
      </article>
      ${runners.length ? `<h3 class="sub">次点</h3><ol class="runners">${runners.map((r, i) => `<li><span class="rk">${i + 2}位</span><button type="button" class="linkbtn" data-detail="${esc(r.id)}">${esc(siteName(r))}</button><br><span class="muted">${r.score}点</span></li>`).join('')}</ol>` : ''}`;
  }

  // ---- ランキング ----
  function renderRanking() {
    const idx = state.index;
    const period = $('#f-period').value;
    const src = $('#f-source').value;
    const q = $('#f-q').value.trim().toLowerCase();
    let rows = idx.sites.filter((s) => s.ok && !s.manual);
    if (period === 'week') rows = rows.filter((s) => s.date >= idx.weekRange.from && s.date <= idx.weekRange.to);
    else if (period === '30') {
      const from = new Date(Date.parse(idx.today) - 29 * 86400e3).toISOString().slice(0, 10);
      rows = rows.filter((s) => s.date >= from);
    }
    if (src) rows = rows.filter((s) => (s.sources || []).includes(src));
    if (q) rows = rows.filter((s) => (siteName(s) + ' ' + s.url).toLowerCase().includes(q));
    rows.sort((a, b) => b.score - a.score || a.axeSevere - b.axeSevere || b.breakdown.contrast - a.breakdown.contrast);
    $('#rank-count').textContent = `${rows.length}件`;
    const cell = (v) => { const [c] = grade(v); return `<td class="num"><span class="g-${c}">${v}</span></td>`; };
    $('#rank-body').innerHTML = rows.length ? rows.map((s, i) => {
      const [c, t] = grade(s.score);
      return `<tr id="row-${esc(s.id)}">
        <td class="num">${i + 1}</td>
        <td class="site-cell"><button type="button" class="linkbtn" data-detail="${esc(s.id)}">${esc(siteName(s))}</button>
          <a class="site-url" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}<span class="visually-hidden">（新しいタブで開く）</span></a></td>
        <td><span class="total g-${c}">${s.score}</span><span class="visually-hidden">点 ${t}</span></td>
        ${cell(s.breakdown.axe)}${cell(s.breakdown.contrast)}${cell(s.breakdown.keyboard)}${cell(s.breakdown.structure)}
        <td>${(s.sources || []).map((x) => `<span class="tag">${esc(srcLabel(x))}</span>`).join('')}</td>
        <td class="num">${fmtDate(s.date)}</td>
      </tr>`;
    }).join('') : '<tr><td colspan="9" class="muted">条件に合うサイトがありません。</td></tr>';
  }

  function renderManual() {
    const list = state.index.sites.filter((s) => s.manual).slice(0, 12);
    $('#manual-list').innerHTML = list.length
      ? `<ol class="runners">${list.map((s) => `<li><button type="button" class="linkbtn" data-detail="${esc(s.id)}">${esc(siteName(s))}</button><br><span class="muted">${s.ok ? `${s.score}点` : '計測失敗'}・${fmtDate(s.date)}</span></li>`).join('')}</ol>`
      : '<p class="muted">まだありません。</p>';
  }

  function renderArchive() {
    const w = state.weekly.filter((x) => x.pick);
    $('#archive-list').innerHTML = w.length
      ? w.map((x) => `<li><span class="wk">${fmtDate(x.week)}</span><button type="button" class="linkbtn" data-detail="${esc(x.pick.id)}">${esc(x.pick.title)}</button><span class="muted">${x.pick.score}点・${x.measured}サイト中</span></li>`).join('')
      : '<li class="muted">まだありません。最初の選出は木曜日の朝です。</li>';
  }

  // ---- 詳細ダイアログ ----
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
    const lv = { bad: ['✕', '問題'], warn: ['△', '注意'], good: ['◎', '良い点'] };
    if (!r.ok) return `<p><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a></p><p>計測できませんでした：${esc(r.error)}</p>`;
    const s = r.static || {}, k = r.keyboard || {}, m = r.menu || {}, c = r.contrast || {};
    const yes = (v) => (v == null ? '—' : v ? 'はい' : '<strong class="g-bad">いいえ</strong>');
    return `
      <div class="detail">
      <p><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}<span class="visually-hidden">（新しいタブで開く）</span></a></p>
      <p class="score-big"><strong>${r.score}</strong><span>点 / 100</span><span class="muted small">（${fmtDate(r.date)} 計測・${(r.sources || []).map(srcLabel).join('、')}）</span></p>
      ${bars(r.breakdown)}
      <h3 class="sub">指摘</h3>
      <ul class="findings">${r.findings.map((f) => `<li class="f-${f.level}"><span class="lv g-${f.level}">${lv[f.level][0]} ${lv[f.level][1]}</span><span><strong>${esc(f.area)}</strong>　${esc(f.text)}</span></li>`).join('')}</ul>
      <div class="detail-grid">
        <section><h3>構造</h3><dl class="kv">
          <dt>lang</dt><dd>${esc(s.lang) || '<strong class="g-bad">なし</strong>'}</dd>
          <dt>h1</dt><dd>${s.h1Count}個 ${s.h1Text?.[0] ? `「${esc(s.h1Text[0].slice(0, 40))}」` : ''}</dd>
          <dt>main</dt><dd>${yes(s.hasMain)}</dd>
          <dt>スキップリンク</dt><dd>${s.skipLink ? esc(s.skipLink) : 'なし'}</dd>
          <dt>320px幅</dt><dd>${r.reflow ? (r.reflow.overflow ? `${r.reflow.overflow}pxはみ出し` : '横スクロールなし') : '—'}</dd>
        </dl></section>
        <section><h3>キーボード（PC）</h3><dl class="kv">
          <dt>Tab停止数</dt><dd>${k.stops ?? '—'}</dd>
          <dt>フォーカスが見える</dt><dd>${k.indicatorRatio != null ? Math.round(k.indicatorRatio * 100) + '%' : '—'}</dd>
          <dt>見えない要素へ</dt><dd>${k.hiddenFocusCount ?? 0}か所</dd>
          <dt>枠の差が3:1未満</dt><dd>${k.weakOutlineCount ?? 0}か所</dd>
        </dl></section>
        <section><h3>スマホメニュー</h3>${m.found ? `<dl class="kv">
          <dt>名前</dt><dd>${m.name ? esc(m.name) : '<strong class="g-bad">なし</strong>'}</dd>
          <dt>Enterで開く</dt><dd>${yes(m.opened)}</dd>
          <dt>aria-expanded</dt><dd>${yes(m.hasExpanded)}</dd>
          <dt>フォーカスが中に留まる</dt><dd>${yes(m.focusStays)}</dd>
          <dt>Escで閉じる</dt><dd>${yes(m.escCloses)}</dd>
          <dt>ボタンに戻る</dt><dd>${yes(m.focusReturns)}</dd></dl>` : '<p class="muted">メニューボタンは見つかりませんでした（ナビが常に表示されている可能性）。</p>'}</section>
      </div>
      ${c.fails?.length ? `<h3>コントラストがAA未満のテキスト（実画面で測定、低い順）</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="コントラスト不合格の一覧"><table class="mini"><thead><tr><th scope="col">テキスト</th><th scope="col">比</th><th scope="col">文字サイズ</th><th scope="col">文字色</th></tr></thead><tbody>
        ${c.fails.map((f) => `<tr><td>${esc(f.text)}</td><td>${f.ratio}:1</td><td>${f.fs}px${f.large ? '（大）' : ''}</td><td><span class="swatch" style="background:${esc(f.color)}" aria-hidden="true"></span><code>${esc(f.color)}</code></td></tr>`).join('')}
        </tbody></table></div>` : ''}
      ${r.axeMerged?.length ? `<h3 class="sub">axe-core の違反</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="axeの違反一覧"><table class="mini"><thead><tr><th scope="col">重要度</th><th scope="col">内容</th><th scope="col">該当</th><th scope="col">例</th></tr></thead><tbody>
        ${r.axeMerged.map((v) => `<tr><td>${esc(v.impact)}</td><td><a href="${esc(v.helpUrl)}" target="_blank" rel="noopener">${esc(v.help)}</a><br><code>${esc(v.id)}</code></td><td>${v.count}か所（${esc(v.where.join('/'))}）</td><td>${v.samples.map((x) => `<code>${esc(x.html)}</code>`).join('<br>')}</td></tr>`).join('')}
        </tbody></table></div>` : ''}
      </div>`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-detail]');
    if (b) openDetail(b.dataset.detail);
  });

  // ---- URL指定チェック ----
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

  ['#f-period', '#f-source'].forEach((s) => $(s).addEventListener('change', renderRanking));
  $('#f-q').addEventListener('input', renderRanking);

  // ---- 読み込み ----
  Promise.all([
    fetch('data/index.json', { cache: 'no-cache' }).then((r) => r.json()),
    fetch('data/weekly.json', { cache: 'no-cache' }).then((r) => r.json()).catch(() => []),
  ]).then(([index, weekly]) => {
    state.index = index; state.weekly = weekly;
    index.sources.forEach((s) => (state.sourceName[s.id] = s.name));
    $('#f-source').insertAdjacentHTML('beforeend', index.sources.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join(''));
    $('#stat-updated').textContent = fmtTime(index.generatedAt);
    $('#stat-count').textContent = `${index.sites.filter((s) => s.ok).length}サイト`;
    $('#stat-queue').textContent = `${index.queueLength}件`;
    $('#stat-next').textContent = `${fmtDate(index.nextThursday)}（木）`;
    renderPick(); renderRanking(); renderManual(); renderArchive();
    const m = location.hash.match(/^#site-([a-f0-9]+)$/);
    if (m) openDetail(m[1], true);
  }).catch(() => {
    $('#pick-body').innerHTML = '<p>データを読み込めませんでした。最初の巡回が終わるまでお待ちください。</p>';
  });
})();
