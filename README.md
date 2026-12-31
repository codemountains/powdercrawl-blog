# Powdercrawl Blog

[Powdercrawl](https://powdercrawl.com/) の日本語ブログ。公開予定の URL は [https://blog.powdercrawl.com](https://blog.powdercrawl.com) です。Astro が microCMS の公開記事から HTML、Pagefind の検索インデックス、RSS とサイトマップを生成します。本体リポジトリは起動にもビルドにも必要ありません。

## ローカルで確認する

Node.js 24 以上と npm を使います。

```sh
npm ci
npm run dev
```

[http://localhost:4321/](http://localhost:4321/) を開いてください。サーバーの状態確認は `npm run dev -- status`、停止は `npm run dev -- stop` です。

サービス ID と API キーが両方とも空なら、[サンプル7記事](fixtures/posts.json) と [挿絵](src/assets/) を使います。日付と記事は表示確認用です。サンプルのビルドには `noindex` とクロール拒否を設定しています。公開用には以下の接続設定を行ってください。

## ブログ専用の microCMS に接続する

1. ブログ用サービスでリスト形式の API を作成し、エンドポイントを `blogs` にします。スキーマの定義画面で [microcms/blogs.json](microcms/blogs.json) をインポートしてください。[microCMS のインポート手順](https://document.microcms.io/manual/export-and-import-api-schema)も参照できます。
2. [Get API](https://document.microcms.io/content-api/get-list-contents) でブログの公開済み記事だけを取得できるキーを用意します。書き込みや下書き全取得の権限は不要です。
3. `.env.example` を `.env` にコピーし、以下を入力して開発サーバーを再起動します。API キーはサーバー専用です。リポジトリやブラウザー用の環境変数に含めないでください。

| 環境変数 | 値 |
| --- | --- |
| `MICROCMS_SERVICE_DOMAIN` | `xxxxx.microcms.io` の `xxxxx` 部分 |
| `MICROCMS_API_KEY` | ブログ用の読み取りキー |
| `MICROCMS_ENDPOINT` | エンドポイント名。初期値は `blogs` |

公式 SDK `microcms-js-sdk` の `getList()` で公開記事を新しい順に50件ずつ取得し、Zod で記事の形式を検証します。タイムアウトは1リクエストあたり15秒です。

接続後に公開記事が0件なら、準備中の案内を表示します。接続情報が片方だけの場合、API エラー時、記事の形式がスキーマと合わない場合、総件数に達する前に空のページが返った場合は処理を止めます。

## 記事の編集と反映

記事の作成・修正・公開は microCMS で行います。コンテンツ ID が記事 URL の `/posts/{id}/` に入るので、公開後は同じ ID を使い続けてください。

| フィールド | 用途 |
| --- | --- |
| `title` | 記事のタイトル |
| `description` | 一覧の最新記事と共有時の説明文 |
| `category` | 使い方、雪の知識、開発ノートから1つ選択 |
| `eyecatch` | 一覧と本文で使う画像。横長の 3:2 を推奨 |
| `alt` | 画像の代替テキスト。装飾用なら空欄 |
| `content` | リッチエディタの本文。見出し2が2つ以上あると目次を生成 |

公開日時の新しい順に並べ、先頭の1件をトップに大きく表示します。日付は日本時間です。静的サイトなので、公開・修正・非公開の変更を配信先に反映するには、同じ環境変数で再ビルドし、生成された `dist/` を再配信します。公開環境の自動更新は未設定です。

## RSS とサイトマップ

- `@astrojs/rss` で新着30件のタイトルと概要を `/rss.xml` に配信します。
- `@astrojs/sitemap` がビルド時に `/sitemap-index.xml` と分割ファイルを生成します。公開用の `/robots.txt` にはインデックスの URL を記載します。ローカルでサイトマップを確認する場合は `npm run build` の後に `npm run preview` を実行してください。

## 記事検索

[Pagefind の Node.js API](https://pagefind.app/docs/node-api/) で、記事ごとにタイトル、カテゴリー、概要、本文を日本語の検索インデックスに登録します。開発時は Astro が `/pagefind/` 配下で配信し、ビルド時は `dist/pagefind/` に出力します。追加のコマンドは不要です。

[検索ダイアログ](src/components/Search.astro) を開くと新着7件を表示し、入力時に [Pagefind の検索 API](https://pagefind.app/docs/api/) を読み込みます。検索はブラウザー内で実行し、キーワードは microCMS に送信しません。検索結果は新着順に10件ずつ表示します。日本語は [Pagefind の語分割](https://pagefind.app/docs/multilingual/) を使うため、単語の途中だけを入力すると一致しない場合があります。

## 検証

```sh
npm test
npm run check
npm run build
npm run preview
```

テストではローカルのデータで API のページ分割、エラー時の処理、本文の HTML 制限と目次を確認します。

## 素材

- 本体のロゴ、アイコン、配色と書体を引き継ぎました。本体の [NOTICE](public/licenses/Powdercrawl-NOTICE.txt) と [Apache License 2.0](public/licenses/Powdercrawl-LICENSE.txt) を同梱しています。名称とロゴの権利は [本体のライセンス案内](https://github.com/codemountains/powdercrawl#license) を参照してください。
- 検索やテーマ切り替えなどの操作アイコンには `@lucide/astro` を使用しています。[Lucide と Feather のライセンス](public/licenses/Lucide-LICENSE.txt)を同梱しています。
- Geist のライセンスは [SIL Open Font License 1.1](public/fonts/Geist-OFL.txt) です。
- サンプルの挿絵は OpenAI ImageGen で生成したイメージです。
