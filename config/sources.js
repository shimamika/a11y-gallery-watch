// 巡回するギャラリーの定義
// type:
//   "selector" … 一覧ページのCSSセレクタに合うリンクの href を掲載サイトとみなす
//   "rss"      … RSS の <link> を掲載サイトとみなす
//   "detail"   … 一覧の詳細ページを開き、その中の外部リンク（Visit など）を掲載サイトとみなす
//   "prtimes"  … PR TIMES をキーワード検索し、タイトルが条件に合うリリース本文からサイトURLを取り出す
// セレクタが 0 件になった場合（ギャラリー側のリニューアルなど）は、
// ページ内の外部リンク全体から自動で拾うフォールバックに切り替わり、ログに警告を出します。

export const sources = [
  {
    id: 'good-web-design',
    name: 'Good Web Design',
    url: 'https://good-web-design.com/',
    type: 'selector',
    selector: '.index-kaku h2 a',
  },
  {
    id: 'minimal-gallery',
    name: 'minimal.gallery',
    url: 'https://minimal.gallery/',
    type: 'selector',
    selector: 'a.site-button',
  },
  {
    id: 'io3000',
    name: 'I/O 3000',
    url: 'https://io3000.com/',
    type: 'selector',
    selector: 'a.list-index__target',
  },
  {
    id: 'webdesigngarden',
    name: 'Web Design Garden',
    url: 'https://webdesigngarden.com/feed/',
    type: 'rss',
  },
  {
    id: '1guu',
    name: '1guu',
    url: 'https://1guu.jp/',
    type: 'selector',
    selector: 'main div.item > a',
    excludeText: /^\[運営\]/,
  },
  {
    id: 'sankoudesign',
    name: 'SANKOU!',
    url: 'https://sankoudesign.com/',
    type: 'selector',
    selector: '[class*="site_more"] a',
  },
  {
    id: 'brilliantdesign',
    name: 'Brilliant Design',
    url: 'https://brilliantdesign.work/',
    type: 'selector',
    selector: 'a.posts__head, a.kv__head',
  },
  {
    id: 's5-style',
    name: 'S5-Style',
    url: 'https://www.s5-style.com/',
    type: 'selector',
    // クラス名がビルドごとに変わるため、メイン領域の「画像を含む外部リンク」で拾う
    selector: 'main a:has(img)',
  },
  {
    id: 'muuuuu',
    name: 'MUUUUU.ORG',
    url: 'https://muuuuu.org/',
    type: 'selector',
    selector: 'a.c-post-list__buttons-icon',
  },
  {
    id: '901-design',
    name: 'Design Decode. 901',
    url: 'https://901-design.com/',
    type: 'detail',
    detailLink: 'a[href*="/search/"]',
    visitLink: 'a', // 詳細ページでテキストが Visit の外部リンク
    visitText: /^visit$/i,
    maxDetails: 12,
  },
  {
    id: 'prtimes',
    name: 'PR TIMES',
    type: 'prtimes',
    queries: ['サイトリニューアル', 'サイト公開', 'ウェブサイト リニューアル', 'ホームページ リニューアル', '公式サイト オープン', '採用サイト 公開'],
    // タイトルに「サイト系の語」と「公開系の語」が両方含まれるものだけ採用
    titleMust: [/(サイト|ホームページ|HP|Web|WEB|ウェブ)/, /(公開|リニューアル|開設|オープン|ローンチ|刷新)/],
    maxReleases: 15,
  },
];

// 掲載サイトとして扱わないドメイン（SNS・共有ボタン・広告など）
export const blockedDomains = [
  'x.com', 'twitter.com', 'facebook.com', 'instagram.com', 'pinterest.com', 'jp.pinterest.com',
  'youtube.com', 'youtu.be', 'line.me', 'page.line.me', 'tiktok.com', 'linkedin.com', 'note.com',
  'threads.net', 'bsky.app', 'google.com', 'apple.com', 'amazon.co.jp', 'amazon.com', 'prtimes.jp',
  'wixstudio-agency.com', 'quoitworks.com', 'feedly.com', 'b.hatena.ne.jp', 'hatena.ne.jp',
  'readymag.com', 'framer.com', 'webflow.com', 'studio.design', 'wordpress.org', 'wp.me',
];

// 計測の上限など（GitHub Actions の実行時間を抑えるための値）
export const limits = {
  maxAuditsPerRun: 40,      // 1回の巡回で計測するサイト数の上限（残りは翌日に回る）
  concurrency: 2,           // 同時に計測するサイト数
  pageTimeoutMs: 45000,     // ページ読み込みのタイムアウト
  maxTabStops: 80,          // キーボード操作で辿る最大Tab数
  maxScreenshotHeight: 12000, // コントラスト測定のスクリーンショット高さ上限(px)
  keepDays: 120,            // ダッシュボードに残す日数（週の木曜ピックは無期限）
};
