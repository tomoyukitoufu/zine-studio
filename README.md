# ZINE Studio by Camera Lens Talk — 開発仕様 v1
写真と文章から15分以内に写真ZINEを制作し、コンビニで印刷・中とじする個人用Webアプリ。
GitHub・Supabaseプロジェクトはユーザー作成済み。接続は未検証。
## 読む順番
AGENTS.md → REQUIREMENTS.md → DESIGN_SYSTEM.md → SCREEN_SPEC.md → PDF_SPEC.md → DATABASE.md → TEST_PLAN.md → IMPLEMENTATION.md。
テンプレートの実データは templates/。最初はネットワーク不要のPDF試作を実装し、実機印刷の承認後に保存機能を進める。
技術候補: Next.js / TypeScript / Tailwind CSS / pdf-lib + @pdf-lib/fontkit / Supabase / Vercel。互換性のある安定版を選びロックファイルをコミットする。
初期範囲: A5相当、左開き、横書き、日本語・英語、8/12/16/20/24ページ、カラー3テーマ＋モノクロ1テーマ、9レイアウト。
このZIPは仕様・定義データであり、完成アプリや実機検証済みPDFではない。

## Phase 1 のローカル起動

Node.js 22以降、npm、curlを使用します。初回の依存関係とフォント取得にはネット接続が必要です。以降はローカルで生成できます。

```sh
npm ci
npm run fonts
npm run dev
```

[http://localhost:3000/prototype](http://localhost:3000/prototype) を開き、テーマ・ページ数・色・出力形式を設定して「PDFを生成」を押します。既定値は8ページ、Mono Simple、モノクロ、A4横の印刷用です。表紙にJPEG・PNG・WebPの写真を1枚指定できます。写真は生成処理中にメモリーで扱います。生成したPDFを画面内に表示し、同じファイルをダウンロードできます。低解像度の警告が出た場合は、プレビューと警告を確認してからダウンロードしてください。

フォントは `.fonts/` に取得・生成し、Gitに含めません。Noto Sans JP / Noto Serif JP のウエイト400を静的TrueTypeに変換し、試験文・マーカーとASCIIをサブセット化して埋め込みます。試験文の定義である `sample-assets/print-test.json` を変更したら `npm run fonts` を再実行してください。

## PDFをコマンドで生成

```sh
npm run pdf
npm run pdf -- 8 booklet color magazine
npm run pdf -- 8 booklet-a5 mono mono-simple
npm run pdf -- 8 digital mono mono-simple
npm run pdf -- 12 booklet mono mono-simple
```

引数は順にページ数、形式（`digital` / `booklet` / `booklet-a5`）、色（`mono` / `color`）、テーマID、出力ディレクトリです。出力先の既定値は `out/` です。8ページの印刷用PDFはA4横またはA5横の4面で、両面用紙2枚を使います。閲覧用PDFは148.5×210 mmの8ページです。

## 印刷検証

A4横、通常の両面、短辺とじを第一候補に、可能なら倍率100%で試します。プリンター側の小冊子、2 in 1はオフにします。モノクロ版のテストではプリンターの白黒指定も選びます。外側の用紙から重ねて中央で折り、左開きで以下を確認してください。

- 表紙から裏表紙までの順序と、全ページの上下矢印
- 5ページの50 mm定規、外周・折り目の余白、欠け
- 5ページの11段階グレー、日英の文字、縦横の写真、カラー版の色

店舗、機種、印刷方法、倍率、両面方向、料金と製本結果は [TEST_PLAN.md](TEST_PLAN.md) の項目に沿って記録します。

小冊子を作る場合は、編集画面の「書き出し」で「印刷用PDF · A5横（仕上がりA6）」を選びます。プリンターでA5横・倍率100%・両面短辺とじを選び、中央で折ると105×148 mmになります。

## 開発チェック

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

依存関係のライセンスは [THIRD_PARTY.md](THIRD_PARTY.md) を参照してください。

## Phase 2 の編集画面

起動手順は上記と同じです。起動したPCのブラウザーで `http://localhost:3000/projects/local` を開きます。トップページからも編集画面に移動します。

1. 「冊子設定」でテーマとページ数を選び、表紙にタイトルを入力します。撮影機材などは「サブタイトル」に分けて入力でき、文字サイズはそれぞれの欄で設定できます。
2. 「写真を追加」でJPEG・PNG・WebPを登録します。ページの各写真枠で素材を選び、配置・焦点・拡大を調整します。
3. プレビューの表示を単ページ、見開き、印刷用の面付けから選び、「プレビューを更新」を押します。
4. 「書き出し」でPDF形式と出力色を選び、「チェックしてPDFを生成」を押します。必須素材の不足、文字の溢れ・未対応文字は修正が必要です。低解像度などの警告を確認した場合は「警告を了承してPDFを生成」で出力できます。

追加した写真は画面上部の「写真素材」にも並びます。編集中のページで配置先を選び、写真をクリックするとその枠に配置できます。「冊子設定」の「ページ番号を入れる」をオフにすると、プレビューと書き出しで本文のページ番号を省きます。このチェックは編集画面を開いたときにオンになります。

編集中の冊子と素材はブラウザーのタブ内で一時保持します。PDF生成時に使用する画像のみローカルのNext.jsサーバーへ渡し、メモリー内で処理します。編集内容はタブの再読み込みで消えます。出力前にタブを閉じないでください。編集文のPDF生成には `npm run fonts` で準備した通常書体が必要です。

印刷検証用の `/prototype` と `npm run pdf` は引き続き利用できます。ユーザー報告により、Phase 1の8ページテスト冊子は自宅とコンビニで問題なく印刷できたことを確認しています。

## Phase 3 のセットアップ（クラウド保存）

一度だけ、ご自身のSupabaseプロジェクトに初期設定を入れます。すでにローカル編集を起動できている場合、Node.jsの再インストールは不要です。

1. GitHubの最新版をMacの `zine-studio` フォルダーに取得し、依存関係を更新します。

   ```sh
   git pull
   npm ci
   ```

2. Supabaseダッシュボードで対象プロジェクトを選び、「SQL Editor」で次の2ファイルのSQLを上から順に一度ずつ実行します。両方が成功すると、冊子のテーブル、所有者制限、非公開バケット `zine-assets` が作成されます。

   - [20261130000100_zine_projects.sql](supabase/migrations/20261130000100_zine_projects.sql)
   - [20261130000200_zine_operations.sql](supabase/migrations/20261130000200_zine_operations.sql)

3. ダッシュボードの「Authentication」でメール／パスワード認証を有効にし、ご自身のログインユーザーを「Users」から追加します。ユーザー作成時にメール確認済みに設定できます。自分専用なら「Allow new users to sign up」をオフにします。
4. `zine-studio` フォルダー内で `.env.example` を `.env.local` としてコピーし、ダッシュボードの「Connect」またはプロジェクト設定にある Project URL と Publishable key を設定します。秘密キー、`service_role`、DBパスワードは入力する必要がありません。

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
   ```

5. `npm run dev` を起動し直して、同じMacのブラウザーで `http://localhost:3000/projects` を開きます。アカウントにログインし、「冊子を作る」から編集を始めます。編集画面の「保存」を押すと、冊子と写真を次回も一覧から開けます。

冊子一覧では表紙・更新日を確認し、冊子を複製・削除できます。削除中に通信が切れた場合は、一覧の「削除を再試行」で続けられます。2つのタブで同じ冊子を編集した場合は、先に保存された版の上書きを防ぎます。クラウドへの保存は編集画面の「保存」で行い、PDFは端末にダウンロードします。設定前のローカル編集は `/projects/local` で利用できます。

### クラウド保存の開発テスト

Supabase CLIとDockerで分離したローカルスタックを起動します（`supabase start`）。`supabase status` が表示する **ローカル専用の** anonキーとservice_roleキーを、一時的に `SUPABASE_TEST_ANON_KEY`、`SUPABASE_TEST_SERVICE_KEY` としてセットし、`npm run test:cloud` を実行します。既定の接続先は `http://127.0.0.1:54321` です。テストは一時的な2ユーザーを作成し、ログイン、保存・再編集、複製・削除、別アカウントと匿名からのアクセス拒否を確認します。キーをコミットしないでください。

## Instagram Stories・Web雑誌

編集画面の「書き出し」で形式を選び、「チェックして書き出す」を押します。写真のクロップ、文字組み、カラー／モノクロは冊子の設定を使います。

- **Instagram Stories · 縦長PNG** — 1ページずつ1080 × 1920 px（9:16）で作成します。上下に余白を設け、ページ全体を収めます。プレビューでページを選び、「このページのPNGを保存」で取得します。「全ページをZIPで保存」を押すと、連番付きのPNGをまとめてダウンロードできます。
- **Web雑誌 · 見開きHTML** — 表紙 → 2–3、4–5… → 裏表紙の順でめくれます。読者は単ページと見開きを切り替えられます。「Web雑誌（HTML）を保存」で写真入りのHTMLを1ファイル取得し、そのままブラウザーで開けます。URLで配布する場合は、このHTMLを任意の静的ホスティングに配置してください。

公開用HTMLには冊子のページ画像と各ページの文章が含まれます。書き出し操作でサイトに公開されることはありません。

## Phase 4 のVercelデプロイ

1. [Vercel](https://vercel.com/) のプロジェクトでGitHubの `tomoyukitoufu/zine-studio` をインポートします。Framework Presetは **Next.js**、Node.jsは **22.x以降**を選びます。ルートディレクトリはリポジトリの直下です。
2. VercelのEnvironment Variablesに、Phase 3でMacに入れた同じ `NEXT_PUBLIC_SUPABASE_URL` と `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` を登録します。Vercelのシステム環境変数 `VERCEL` を有効にし、公開版での判定に使います。既存のSupabaseにPhase 3のSQLを適用済みであれば、その設定を使用します。
3. デプロイします。`vercel.json` のビルド手順がフォントを取得してからNext.jsをビルドします。Vercelのビルド設定を上書きする場合は、Build Commandに `npm run fonts && npm run build` を指定します。
4. VercelのURLでログインし、写真を入れた冊子の保存、再読込、閲覧用PDF、印刷用PDF、Stories用ZIP、Web雑誌を確認します。公開版では追加した写真を「保存」してからプレビューや書き出しを行います。写真は非公開のSupabase Storageから所有者の権限で取得します。
5. シークレットウィンドウと別のテストアカウントで、ログイン前や別アカウントから保存済みの冊子・写真を取得できないことを確認します。コンビニで、デプロイ先から出力したA4横の印刷PDFのページ順、上下、折り位置、余白、暗部と文字を確認します。

スマホで編集するときは「ページ」「編集」「プレビュー・書き出し」で表示を切り替えます。Vercelのプランは運営目的に合わせて選んでください。Hobbyの利用条件を確認し、商用利用ならProなど対象のプランを選択します。 [Vercelの利用ガイドライン](https://vercel.com/docs/limits/fair-use-guidelines)

写真はSupabaseへ直接保存し、PDFはストリーミングで返します。Vercelには関数の実行時間などの制限があるため、利用するプランで想定する最大の冊子を試してください。 [Vercelのリクエストサイズとストリーミング](https://vercel.com/kb/guide/how-to-bypass-vercel-body-size-limit-serverless-functions)
