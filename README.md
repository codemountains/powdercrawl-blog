# Powdercrawl Blog

[Powdercrawl Blog](https://blog.powdercrawl.com/) は [Powdercrawl](https://powdercrawl.com/) の日英ブログです。Astro が microCMS の公開記事から HTML、Markdown、Pagefind の検索インデックス、RSS とサイトマップを生成します。本体リポジトリは起動にもビルドにも必要ありません。

## ローカルで確認する

Node.js 24 以上と npm を使います。

```sh
npm ci
npm run dev
```

[http://localhost:4321/](http://localhost:4321/) を開いてください。サーバーの状態確認は `npm run dev -- status`、停止は `npm run dev -- stop` です。

サービス ID と API キーが両方とも空なら、[サンプル7セット（日本語7記事、英語3記事）](fixtures/blog-sets.json) と [挿絵](src/assets/) を使います。[トップページのサンプル設定](fixtures/homepage.json) の `featuredPost.id` でおすすめのセットを指定できます。日付と記事は表示確認用です。サンプルのビルドには `noindex` とクロール拒否を設定しています。公開用には以下の接続設定を行ってください。

## ブログ専用の microCMS に接続する

1. 新しいサービスでは [blogs](microcms/blogs.json)（リスト）、[blog-sets](microcms/blog-sets.json)（リスト）、[homepage](microcms/homepage.json)（オブジェクト）の順にスキーマを[インポート](https://document.microcms.io/manual/export-and-import-api-schema)します。API 名を変える場合は参照元の `referencedApiEndpoint` も合わせます。
2. 3つの API の公開コンテンツを GET できるキーを用意します。書き込みや下書き全取得の権限は不要です。
3. `.env.example` を `.env` にコピーし、以下を入力して開発サーバーを再起動します。API キーはサーバー専用です。リポジトリやブラウザー用の環境変数に含めないでください。

| 環境変数 | 値 |
| --- | --- |
| `MICROCMS_SERVICE_DOMAIN` | `xxxxx.microcms.io` の `xxxxx` 部分 |
| `MICROCMS_API_KEY` | ブログ用の読み取りキー |
| `MICROCMS_SET_PREVIEW_API_KEY` | ステージングのセットプレビュー専用キー。未設定時は `MICROCMS_API_KEY` を使用 |
| `MICROCMS_BLOGS_ENDPOINT` | プレビューで取得する記事のエンドポイント名。初期値は `blogs` |
| `MICROCMS_BLOG_SETS_ENDPOINT` | セットのエンドポイント名。初期値は `blog-sets` |
| `MICROCMS_HOMEPAGE_ENDPOINT` | トップページ設定のエンドポイント名。初期値は `homepage` |

以前の `MICROCMS_ENDPOINT` は使用しません。標準の API 名なら、ローカルでも GitHub Actions でもエンドポイント名の設定は省略できます。

公式 SDK `microcms-js-sdk` の `getList()` で公開セットを50件ずつ取得します。`depth: 1` で記事本体を展開し、Zod で検証してから各言語の記事の公開日時順に並べます。タイムアウトは1リクエストあたり15秒です。

接続後に公開記事が0件なら、準備中の案内を表示します。トップページ設定の [HTTP 404](https://document.microcms.io/content-api/api-error-response) は未設定として扱います。接続情報が片方だけの場合、その他の API エラー時、データの形式がスキーマと合わない場合、総件数に達する前に空のページが返った場合は処理を止めます。

## ステージングで下書きを確認する

### セットと記事のプレビュー

microCMS の各 API で **API設定 → [画面プレビュー](https://document.microcms.io/manual/screen-preview)** に次の遷移先 URL を登録します。`<subdomain>` はステージングの `workers.dev` サブドメインに置き換えます。

| API | 遷移先 URL |
| --- | --- |
| `blog-sets` | `https://powdercrawl-blog-staging.<subdomain>.workers.dev/preview/blog-sets/?id={CONTENT_ID}&draftKey={DRAFT_KEY}` |
| `blogs` | `https://powdercrawl-blog-staging.<subdomain>.workers.dev/preview/?id={CONTENT_ID}&draftKey={DRAFT_KEY}` |

- **セットで確認**　`blog-sets` に日英の記事を紐付け、セットを下書き保存して「画面プレビュー」を開きます。最初は日本語を優先し、両方の記事を取得できた場合はヘッダーの **EN / JA** で切り替えられます。URL に `&lang=en` または `&lang=ja` を追加して初期言語を指定できます。「BC ログ」に `routeId` を設定すると、両言語で同じ3D地図と統計を確認できます。
- **記事だけを確認**　`blogs` で下書き保存して「画面プレビュー」を開きます。セットへの登録は不要で、カテゴリーと地図は表示されません。`locale` が `en_US` なら英語、それ以外は日本語で表示します。

プレビューは再ビルド不要です。URL を知っている人は下書きや軌跡を閲覧できるため、実際の URL は公開しないでください。Worker はキャッシュを禁止し、検索エンジンにインデックスしないよう指示します。本番の静的サイトにはプレビューのルートを生成しません。

### ステージングの接続設定

1. GitHub の **Settings → Secrets and variables → Actions** で、Repository secrets に `STAGING_CLOUDFLARE_ACCOUNT_ID` と `STAGING_CLOUDFLARE_API_TOKEN`（Workers のデプロイ用）を登録します。既存の `MICROCMS_SERVICE_DOMAIN`、`MICROCMS_API_KEY` と[本番用の R2 読み取り設定](#初回の設定)も使います。API 名を変えた場合は Repository variables に `MICROCMS_BLOGS_ENDPOINT`、`MICROCMS_BLOG_SETS_ENDPOINT` を設定します。
2. セット用の Repository secret `MICROCMS_SET_PREVIEW_API_KEY` に、[マネジメント API の「コンテンツの取得（一覧・詳細）」](https://document.microcms.io/management-api/get-content) と `blog-sets`・`blogs` の GET を許可したキーを登録します。Worker は管理 API でセットの ID と `draftKey` を照合してから、`depth: 1` で日英の記事を取得し、セットが参照するルートだけを R2 から読みます。
3. [参照先の下書き](https://document.microcms.io/manual/relation)も表示するには、専用キーの [`blogs` の個別権限](https://document.microcms.io/content-api/x-microcms-api-key) で「GET」と「下書きコンテンツの全取得」を有効にします。通常の GET では未公開記事は取得できず、公開済みの記事は公開版が表示されます。専用キーを省略すると `MICROCMS_API_KEY` が使われ、管理 API の権限がなければセットプレビューは HTTP 503 を返します。**本番と単記事プレビューに使う `MICROCMS_API_KEY` では下書き全取得を無効にしてください。**
4. [Deploy staging preview](.github/workflows/staging.yml) が `main` への push または `main` での手動実行で `powdercrawl-blog-staging` をデプロイし、接続情報を [Worker の Secret](https://developers.cloudflare.com/cf/projects/#deploy) として渡します。プルリクエストでは Secrets を使わず、ビルド、モックテスト、dry-run まで実行します。

ローカルでは `.env` を設定して `npm run dev:staging` を実行し、同じパスとクエリを `http://localhost:4321` に付けて開きます。接続情報がない場合も `npm run build:staging` の直後に `npm run test:staging` を実行すると、Miniflare でビルド済み Worker を検証できます。

## 記事の編集と反映

1. `blogs` で日本語版と英語版を別々の記事として作成します。
2. `blog-sets` で日英共通の `category` を1つ選び、`blog_ja`（必須）に日本語記事、`blog_en`（任意）に英語記事を指定します。日本語版を先に公開し、後から英語版を追加できます。
3. 記事とセットの両方を公開します。公開セットから参照されている公開記事だけがサイトに掲載されます。同じ記事の二重参照はビルドエラーになります。

記事 URL は日本語版が `/posts/{セットID}/`、英語版が `/en/posts/{セットID}/` です。公開後はセット ID を維持してください。以前の `/posts/{日本語記事ID}/` からの 301 転送ルールを Cloudflare 用の `dist/_redirects` に生成します。

英語版が1件以上あれば `/en/` を生成します。日英の両方が公開されている記事に言語切り替えリンクと `hreflang` を付けます。カテゴリーや関連記事は表示言語内で絞り込みます。

### blog-sets のカテゴリー

| `category` の選択肢 | 英語版の表示 |
| --- | --- |
| アップデート情報 | Updates |
| 活用方法 | Guides |
| 開発ノート | Dev notes |
| BC ログ | Backcountry logs |

一覧の絞り込みには、その言語の公開記事があるカテゴリーを上の順で表示します。選択肢を変更したときは、[インポート用スキーマ](microcms/blog-sets.json) と [英訳・入力検証](src/lib/microcms.ts) も更新してください。

「スキーレポート」から移行する際は、公開中・下書きの各セットで「BC ログ」を選び直し、公開版にも変更を反映してから旧選択肢を削除してください。インポート用スキーマは移行後の構成です。

移行中も「スキーレポート」の記事は「BC ログ」と同じ一覧に表示され、ルートマップも維持されます。旧カテゴリーの URL は日英ともに新しい一覧へ 301 転送します。記事の URL は変わりません。

### BC ログにルートマップを載せる

GPX の原本は YAMAP に残し、ブログでは **1ルートにつき1個の GeoJSON** を管理します。記事ごとのコミットは不要です。初めて使うときは、まず認証情報なしで架空の軌跡を確認できます。

```sh
npm run route -- preview fixtures/routes/sample.gpx
```

ブラウザーが開かない場合は、ターミナルに表示された一時 URL を同じ端末で開きます。プレビューは 127.0.0.1 に限定し、終了するとサーバーも停止します。ブラウザーだけを閉じた場合は Ctrl+C で停止します。背景と標高の取得にはネットワークが必要です。タイルの配信元には閲覧範囲のタイル番号が送信されます。

#### 地図の操作（記事・CLI プレビュー共通）

- 見出し右の「レイヤー」で地形図と航空写真を切り替え、3D 表示をオン・オフできます。視点を変えた後は「初期位置に戻る」でルート全体を表示できます。
- PC では地図にポインターを重ねるか、Tab キーで地図にフォーカスを移すと拡大・縮小ボタンが現れます。画面が狭い場合やタッチ端末では「レイヤー」内にあります。
- 通常はページのスクロールを優先します。全画面表示にすると操作ボタンが地図内の右上に移り、ホイールで拡大・縮小、指1本で地図を移動できます。

#### 初回の設定

1. microCMS の `blog-sets` に任意のテキストフィールド「ルートマップID」(`routeId`) を追加します。[インポート用スキーマ](microcms/blog-sets.json) に含まれています。既存のセットは変更不要です。
2. Cloudflare R2 の Standard バケット `powdercrawl-blog-routes` を非公開で使用します。r2.dev とカスタムドメインは無効のままにします。[R2 の S3 互換キー](https://developers.cloudflare.com/r2/api/tokens/) はこのバケットに限定し、ローカルと GitHub Actions で分けます。
3. ローカルは Object Read & Write の **Access Key ID** と **Secret Access Key** を使用します。Git 管理外の `.env` に [設定例](.env.example) の `R2_ACCOUNT_ID`、`R2_BUCKET_NAME`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` を設定し、ファイルは所有者のみ読み書き可能にします。削除時はブログ用の microCMS 読み取り設定も必要です。
4. GitHub Actions の Repository secrets に Object Read only の `R2_ACCESS_KEY_ID` と `R2_SECRET_ACCESS_KEY` を登録します。[公開ビルド](.github/workflows/deploy.yml)とステージングの Worker はこの読み取りキーを共用し、どちらも本番の `CLOUDFLARE_ACCOUNT_ID` を `R2_ACCOUNT_ID` として使います。

#### 投稿するとき

```sh
npm run route -- import ~/Downloads/activity.gpx --name hakuba
```

1. 移動距離・標高と、地図に残る区間を確認します。自宅や宿泊先が含まれるときはキャンセルし、例えば `--trim-start 300 --trim-end 200` を追加して先頭300m、末尾200mを除外します。境界内に残る記録点だけを保存します。途中に非公開にしたい場所がある場合は事前に GPX を編集してください。
2. ドラッグで見たい方向と傾斜を調整し、地形の強調倍率を選択します。中心とズームは記事の幅に合わせて計算します。「この設定で続ける」を選び、ターミナルで `y` を入力すると非公開 R2 に保存します。記録日時のない GPX は `--date 2027-01-15` のように活動日を指定します。通常は日本時間で判定します。
3. 出力された ID を microCMS の **ブログセット → BC ログ → ルートマップID** に貼り付けて下書き保存します。ルートがない場合は ID を空欄にします。`--name` は半角英小文字・数字・区切りのハイフンで48文字以内です。日付と識別名は公開 URL に含まれるため個人情報を使わないでください。
4. [セットの画面プレビュー](#セットと記事のプレビュー)で記事、3D地図、統計を確認します。両言語がある場合は **EN / JA** で切り替えて確認し、記事とセットを公開します。

```sh
npm run route -- list
npm run route -- info 20270115-hakuba-a8f32c
npm run route -- download 20270115-hakuba-a8f32c
npm run route -- preview output/routes/20270115-hakuba-a8f32c.geojson
```

保存済み ID は上書きしません。修正時は再度 import して ID を差し替えます。取り下げるときは、最後の参照を外して公開し、デプロイの成功を確認します。未使用の保存データを破棄するときだけ `npm run route -- delete <ID>` を実行し、同じ ID を入力します。公開中の microCMS 記事と本番配信のどちらかに残っている場合や照合に失敗した場合は削除を中止します。下書きの参照は照合できません。

#### データの処理と配信

- GPX の trkseg ごとに軌跡を分けます。移動距離はリフトを含む区間内の水平距離の合計です。累積標高は5m未満の小さな折り返しを抑えた概算です。標高が欠けた場合など、計算できない指標は「—」と表示します。
- R2 の `v1/<ID>.geojson` にトリミング後の座標・標高・経過秒・統計・カメラ設定を保存します。GPX 本体、心拍数、端末情報、ウェイポイントは保存しません。ダウンロード先の `output/routes/` は非公開データとして扱ってください。
- 本番ビルドでは Astro が公開記事の参照する ID だけを取得します。公開する `/routes/<ID>.geojson` は経緯度を小数5桁に丸め、約2mを目安に間引き、時刻・標高を除外します。ステージングでは同じ処理を施した軌跡をプレビュー内に埋め込みます。**公開記事の軌跡は誰でも取得できます。** 記事の公開終了や ID の変更は次回デプロイ成功時に反映されます。ビルド失敗時は直前の配信が継続します。
- [MapLibre GL JS](https://maplibre.org/maplibre-gl-js/docs/) を地図の表示直前に読み込みます。[地理院タイル](https://maps.gsi.go.jp/development/ichiran.html)の淡色地図・写真を背景に、[産総研のシームレス標高タイル v2](https://tiles.gsj.jp/tiles/elev2/index.html)（国土地理院 DEM10B）をブラウザーで Terrain-RGB に変換します。標高の取得に失敗したら2Dに戻ります。WebGL 2 が使えなくても統計と本文は読めます。

### blogs のフィールド

| フィールド | 用途 |
| --- | --- |
| `locale` | セット編集時の識別と記事単体プレビューの言語指定用（任意）。セットプレビューと公開時の言語は `blog_ja` / `blog_en` で決まります |
| `title` | 記事のタイトル |
| `description` | おすすめ記事と共有時の説明文 |
| `eyecatch` | 一覧と本文で使う画像。横長の 3:2 を推奨 |
| `alt` | 画像の代替テキスト。装飾用なら空欄 |
| `content` | リッチエディタの本文。見出し2が2つ以上あると目次を生成 |

### 画像の配信

[`images.microcms-assets.io` の画像 API](https://document.microcms.io/image-api/introduction) を使い、[配信用の URL](src/lib/images.ts) を生成します。microCMS 上の原本はそのままです。アイキャッチは AVIF と WebP、本文は WebP で配信し、ブラウザーが表示幅と画面の解像度に合わせて画像を選びます。SNS 共有用は縦横比を保った幅 1200px 以下の JPEG です。

リッチエディタで指定した幅は配信サイズの上限になります。高さや切り抜きの指定がある画像は形式と品質だけを変換します。SVG、GIF、外部ドメインの画像は元の URL を使用します。

### トップページのおすすめ記事

microCMS の「トップページ」から「おすすめ記事」(`featuredPost`) を開き、公開済みのブログセットを1件選んで設定を公開します。[コンテンツ参照](https://document.microcms.io/manual/relation)で選んだセットの ID を `getObject()` で取得し、各言語の公開記事と照合します。

各言語のトップ（`/` と `/en/`）の上部におすすめ記事を大きく表示し、その下の一覧にはおすすめ記事も含めて新着順に最大12件並べます。続きは `/page/2/` から12件ずつ表示します。設定が未公開の場合や選んだセットにその言語の公開記事がない場合は、おすすめ枠を隠して全記事を新着順に並べます。

カテゴリー別の一覧、検索、RSS にはおすすめ記事も含めます。カテゴリー別の一覧は `/category/活用方法/`、`/category/活用方法/page/2/` のように12件ずつ生成します。日付は日本時間です。

記事、ブログセット、おすすめ設定の変更を microCMS の Webhook で通知すると、[GitHub Actions](.github/workflows/deploy.yml) が公開データを再取得し、Astro が生成した `dist/` を [Cloudflare Workers Static Assets](cloudflare.config.ts) で配信します。`main` への push と手動実行でも同じ処理が走ります。プルリクエストではサンプル記事でビルドと配信設定を検証し、公開は行いません。

## RSS とサイトマップ

- `@astrojs/rss` で各言語の新着30件のタイトルと概要を `/rss.xml` と `/en/rss.xml` に配信します。
- `@astrojs/sitemap` がビルド時に `/sitemap-index.xml` と分割ファイルを生成します。公開用の `/robots.txt` にはインデックスの URL を記載します。ローカルでサイトマップを確認する場合は `npm run build` の後に `npm run preview` を実行してください。

## AI エージェントからの利用

公開用の `robots.txt` は Powdercrawl 本体と同じく、検索、AI の回答への利用、モデルの学習を許可します（`Content-Signal: search=yes, ai-input=yes, ai-train=yes`）。サンプルと下書きプレビューでは引き続きクロールを拒否します。

日英のトップ、カテゴリー、ページ送り、記事の各 URL に `Accept: text/markdown` を付けてリクエストすると、[Worker](worker.js) が同じディレクトリの `index.md` を返します。通常は HTML を返し、どちらにも `Vary: Accept` と、Markdown・RSS・カタログを案内する `Link` を付けます。引用先は HTML の正規 URL です。画像や Pagefind などの静的ファイルは Worker を経由せずに配信します。

- WebMCP 対応ブラウザーでは `search_articles({ "query": "降雪量" })` が現在の表示言語で Pagefind を検索し、総件数と新着順の最大10件を返します。
- [Agent Skills 一覧](https://blog.powdercrawl.com/.well-known/agent-skills/index.json) は記事の探し方と引用方法を説明する `SKILL.md` と、その SHA-256 ダイジェストを案内します。
- [AI カタログ](https://blog.powdercrawl.com/.well-known/ai-catalog.json) はブログの利用ガイドと、最新の雪・気象データを取得できる本体の MCP Server Card を紹介します。[API カタログ](https://blog.powdercrawl.com/.well-known/api-catalog) は本体のカタログを参照します。ブログ独自の MCP サーバーや A2A エージェントは運用していません。

## 記事検索

[Pagefind の Node.js API](https://pagefind.app/docs/node-api/) で、記事ごとにタイトル、カテゴリー、概要、本文を言語別の検索インデックスに登録します。検索結果と新着記事は表示中の言語に限定します。開発時は Astro が `/pagefind/` 配下で配信し、ビルド時は `dist/pagefind/` に出力します。追加のコマンドは不要です。

[検索ダイアログ](src/components/Search.astro) を開くと新着7件を表示し、入力時に [Pagefind の検索 API](https://pagefind.app/docs/api/) を読み込みます。検索はブラウザー内で実行し、キーワードは microCMS に送信しません。検索結果は新着順に10件ずつ表示します。日本語は [Pagefind の語分割](https://pagefind.app/docs/multilingual/) を使うため、単語の途中だけを入力すると一致しない場合があります。

## 検証

```sh
npm test
npm run check
npm run build
npm run preview
```

テストではローカルのデータで API のページ分割、エラー時の処理、本文の HTML 制限と目次を確認します。また、一時ディレクトリでテスト用のブログセットをビルドし、日英の切り替え、未翻訳記事の扱い、ページ分割、検索インデックス、RSS を検証します。

Astro のプレビューでは `/index.md` などを直接開けます。HTTP ヘッダーによる形式の切り替えと [静的ファイルのヘッダー](public/_headers) は、`npm run build` の後に次のコマンドで検証します。ステージングと本番は同じ `.cloudflare/output` を使うため、検証する環境のビルドを直前に実行します。

```sh
npm run build:worker
npm run test:worker
npx cf deploy --prebuilt --dry-run
```

本番用の [ビルド処理](scripts/build-worker.mjs) が Worker と `dist/` をまとめ、Miniflare が配信時のレスポンスを検証します。公開後は [Content Site](https://isitagentready.com/blog.powdercrawl.com?profile=content) と [All Checks](https://isitagentready.com/blog.powdercrawl.com) で再測定できます。

## 素材

- 本体のロゴ、アイコン、配色と書体を引き継ぎました。本体の [NOTICE](public/licenses/Powdercrawl-NOTICE.txt) と [Apache License 2.0](public/licenses/Powdercrawl-LICENSE.txt) を同梱しています。名称とロゴの権利は [本体のライセンス案内](https://github.com/codemountains/powdercrawl#license) を参照してください。
- 検索やテーマ切り替えなどの操作アイコンには `@lucide/astro` を使用しています。[Lucide と Feather のライセンス](public/licenses/Lucide-LICENSE.txt)を同梱しています。
- Geist のライセンスは [SIL Open Font License 1.1](public/fonts/Geist-OFL.txt) です。
- サンプルの挿絵は OpenAI ImageGen で生成したイメージです。
