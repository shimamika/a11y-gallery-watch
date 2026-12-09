# Gallery A11y Watch

Webデザインギャラリーに新しく掲載されたサイトを毎朝自動で計測し、毎週木曜日に「その週いちばんアクセシブルなサイト」を選ぶツールです。
計測はすべて GitHub のサーバー（GitHub Actions）で動くので、**自分のPCには一切負荷がかかりません**。PCの電源が切れていても動きます。

## できること

- **毎日 4:17（日本時間）**：11のギャラリーとPR TIMESを巡回 → 新着サイトを最大40件計測 → ダッシュボード更新
- **毎週木曜 7:43**：直近1週間（金〜木）の計測結果からベスト候補と次点4件を確定
- **URLを指定して確認**：ダッシュボードの入力欄にURLを貼って「計測を依頼する」→ 数分後に結果が届く

### 計測内容（100点満点）

| 項目 | 配点 | 内容 |
|---|---|---|
| axe-core | 30% | WCAG 2.2 A/AA＋ベストプラクティス。PC幅とスマホ幅の両方 |
| 実画面のコントラスト | 25% | 文字を消したスクリーンショットで、各テキストの背後のピクセルを実測。グラデーション・写真の上の文字も判定できる |
| キーボード操作 | 25% | Tabで最大80か所を移動。フォーカスの見え方、枠と背景のコントラスト、見えない要素へのフォーカス、トラップ、スキップリンク。スマホ幅ではメニューボタンの名前・開閉・フォーカス管理・Esc |
| 構造 | 20% | lang、title、h1、main、拡大禁止、alt、幅320pxでの横スクロール、「動きを減らす」設定での無限アニメーション |

### 巡回するギャラリー

Good Web Design / minimal.gallery / I/O 3000 / Web Design Garden / 1guu / SANKOU! / Brilliant Design / S5-Style / MUUUUU.ORG / Design Decode. 901 / PR TIMES（タイトルに「サイト」と「公開・リニューアル」などを含むリリースのみ）

Awwwards はボット対策で取得できないため対象外です。

---

## セットアップ（初回だけ・15分ほど）

### 1. GitHub にリポジトリを作る
1. GitHub にログインして、右上の「＋」→「New repository」
2. Repository name：`a11y-gallery-watch`（好きな名前でOK）
3. **Public** を選ぶ（Public なら Actions も Pages も無料で使えます。計測結果は公開されますが、対象は公開サイトだけです）
4. 「Create repository」

### 2. ファイルをアップロードする
いちばん簡単なのは **GitHub Desktop** を使う方法です。
1. GitHub Desktop で作ったリポジトリを Clone
2. このZIPの中身（`.github` フォルダも含めて全部）を、Cloneしたフォルダにコピー
3. 「Commit to main」→「Push origin」

> ⚠️ Mac の Finder では `.github` フォルダが隠れて見えません。`Command + Shift + .`（ピリオド）で表示できます。`.github` が無いと自動実行されません。

### 3. Actions に書き込み権限を与える
リポジトリの **Settings → Actions → General** を開き、一番下の **Workflow permissions** で
「**Read and write permissions**」を選んで Save。

### 4. ダッシュボードを公開する
**Settings → Pages** を開き、
- Source：**Deploy from a branch**
- Branch：**main** / フォルダ：**/docs**

を選んで Save。数分後に `https://<ユーザー名>.github.io/a11y-gallery-watch/` で見られるようになります。

### 5. 最初の巡回を手動で動かす
**Actions** タブ →「毎日の巡回と計測」→「Run workflow」。
15分ほどで終わり、ダッシュボードに結果が出ます。以降は毎朝自動で動きます。

初回は各ギャラリーのトップに過去の掲載分まで並んでいるので、各ギャラリーの新しい5件だけを計測します（残りは「計測済み」扱いにして、2回目以降は本当の新着だけを計測します）。

---

## URL を指定して確認する

ダッシュボードの「URLを指定して確認する」にURLを貼って「計測を依頼する」を押すと、GitHub の Issue 作成画面が開きます。そのまま「Submit new issue」を押すと計測が始まり、数分後に

- Issue に結果のコメントが付いて自動で閉じる
- ダッシュボードの「最近の手動チェック」に追加される

という流れです。**リポジトリの持ち主のアカウントで立てた Issue だけが実行されます**（他人が Issue を立てても計測は動きません）。

Actions タブ →「URLを指定して計測」→「Run workflow」にURLを入れて実行しても同じです。

---

## 調整したいとき

`config/sources.js` を編集します。

- `limits.maxAuditsPerRun`：1日に計測する最大数（初期値40。増やすと実行時間が延びます）
- `limits.concurrency`：同時に計測する数（初期値2）
- `sources`：巡回するギャラリーの追加・削除。ギャラリーのデザインが変わって取得が0件になると、自動でページ内の外部リンク全体から拾うモードに切り替わり、`data/collect-log.json` に警告が残ります
- `blockedDomains`：掲載サイトとして扱わないドメイン（SNS・広告など）

実行時刻は `.github/workflows/daily.yml` と `weekly.yml` の `cron`（UTC表記）で変えられます。

## 注意点

- 自動計測には限界があります。読み上げの自然さ、代替テキストの内容の適切さ、分かりやすさなどは測れません。木曜のベスト候補は、最終的に人の目で確かめてください
- ボット対策をしているサイト（HTTP 403/429）や、オープニング演出で文字が隠れているサイトは、計測失敗または「目視推奨」になります
- 計測結果は120日で自動削除されます（木曜ピックに選ばれたサイトは残ります）
- GitHub Actions の定期実行は、リポジトリに60日間動きがないと止まることがあります。このツールは毎日結果をコミットするので通常は止まりませんが、止まっていたら Actions タブから再開してください

## 手元のPCで試す場合（任意）

```bash
npm install
npx playwright install chromium
npm run check -- https://example.com/
```
