---
name: powdercrawl-eyecatch
description: Powdercrawl Blog の microCMS コンテンツIDから、雪山の固定背景と下部中央の公式アイコン付き Powdercrawl ロゴを使ったアイキャッチ画像を作成する。記事タイトルの自動取得、指定文言への差し替え、短縮、タイトルの省略に対応する。
---

# Powdercrawl Blog のアイキャッチ画像

毎回 [雪山の固定背景](assets/background.svg) を使う。白地にごく淡い水色の雪山を重ね、中央に濃い青緑のタイトルを置く。タイトル上のカテゴリーラベルと下部中央の [公式ロゴ](assets/powdercrawl-og.png) の雪の結晶に、Powdercrawl の青緑を差し色として使う。画像生成モデルは使わない。

## 記事を取得する

コンテンツIDは日英各記事の `blogs.id`。公開URLの `/posts/{id}/` には `blog-sets` のセットIDが使われる。対象の記事IDが分からなければ確認する。

1. microCMS MCP の `microcms_get_api_list` と `microcms_get_api_info` で記事（`blogs`）とブログセット（`blog-sets`）の両方のAPIとフィールドを確認する。
2. `microcms_get_content` で対象を1件取得する。

   ```json
   {"endpoint":"blogs","contentId":"<コンテンツID>","fields":"id,title","depth":0}
   ```

   下書き用の `draftKey` が提供されていれば取得時だけ追加し、出力や回答には含めない。取得に失敗した場合や返却IDが異なる場合は、記事を推測せず、IDや閲覧権限を確認する。

3. カテゴリーを載せる場合は、`microcms_get_list` で記事IDを参照する公開セットを検索する。記事の `draftKey` は渡さない。

   ```json
   {"endpoint":"blog-sets","fields":"id,category,blog_ja,blog_en","filters":"blog_ja[equals]<コンテンツID>[or]blog_en[equals]<コンテンツID>","depth":0,"limit":2}
   ```

   対象のセットが1件で、`blog_ja.id` が記事IDと一致すれば日本語版、`blog_en.id` が一致すれば英語版とする。参照先や言語を特定できない場合はカテゴリーを省く。

## タイトルを決める

| 依頼 | 描画用の JSON |
| --- | --- |
| 指定なし | `title` に取得した記事タイトルの全文を入れる。 |
| 「タイトルは『明日の雪』で」 | `"title":"明日の雪"`。元タイトルは併記しない。 |
| 「短くして」「副題を省いて」 | 指示された範囲で短縮した文言を `title` に入れる。 |
| 「タイトルなし」「タイトルを省略」 | `"title":null`。固定背景とアイコン付きロゴを残す。 |
| 「文字を一切入れない」「背景だけ」 | `"title":null,"brand":false`。ロゴまで省く明示的な指示がある場合に限る。 |

記事タイトルが空でも、指定文言や省略の指示があれば進める。必要な文言が決まらない場合のみ確認する。タイトルの言語、記号、空白、英字の大小を守る。長い場合は意味の切れ目で `\n` を入れ、固有名詞や数値と単位を分断しない。

描画用の `category` にはブログセットの `category[0]` を文字列で渡す。英語版ではブログの表記に合わせ、アップデート情報は `Updates`、活用方法は `Guides`、開発ノートは `Dev notes`、スキーレポートは `Ski reports` とする。未設定の場合や「カテゴリーなし」「タイトルだけ」という指示がある場合は `category` を省く。`title` が `null` ならカテゴリーも表示しない。

## 画像を作成する

`SKILL` はこのファイルがあるディレクトリ。[描画スクリプト](scripts/render.mjs) に対象のIDと文言を JSON で渡す。Node.js 24 以上とブログの `npm ci` で入る `sharp` を使う。日本語の書体は macOS ではヒラギノ角ゴシック、他の環境では Noto Sans CJK JP を想定する。

```sh
node "$SKILL/scripts/render.mjs" <<'JSON'
{"id":"find-powder-ja","title":"明日、どこで滑る？\nパウダーを探す3ステップ","category":"活用方法"}
JSON
```

- 出力は作業ディレクトリの `output/eyecatch/<記事ID>.png`（1536×1024）。同名があれば自動で `-v2` などが付く。保存先の指定があれば指定に従う。
- 出力を目視し、文言、改行、文字化け、ロゴの位置を確認する。一覧の中央切り抜き（350×200）とおすすめ枠の上寄せ（604×366）でも読めるようにする。収まらないときは文言を変えず、改行位置を調整して再実行する。
- 画像プレビューと保存先、採用したタイトルまたは「タイトルなし」を返す。microCMS へのアップロードや記事の更新・公開は別途依頼がある場合に限る。
