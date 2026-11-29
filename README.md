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

Node.js 22以降、npm、curl、Python 3、FontTools を使用します。初回の依存関係とフォント取得にはネット接続が必要です。以降はローカルで生成できます。

```sh
npm ci
python3 -m pip install fonttools
npm run fonts
npm run dev
```

[http://localhost:3000/prototype](http://localhost:3000/prototype) を開き、テーマ・ページ数・色・出力形式を設定して「PDFを生成」を押します。既定値は8ページ、Mono Simple、モノクロ、A4横の印刷用です。表紙にJPEG・PNG・WebPの写真を1枚指定できます。写真は生成処理中にメモリーで扱います。生成したPDFを画面内に表示し、同じファイルをダウンロードできます。低解像度の警告が出た場合は、プレビューと警告を確認してからダウンロードしてください。

フォントは `.fonts/` に取得・生成し、Gitに含めません。Noto Sans JP / Noto Serif JP のウエイト400を静的TrueTypeに変換し、試験文・マーカーとASCIIをサブセット化して埋め込みます。試験文の定義である `sample-assets/print-test.json` を変更したら `npm run fonts` を再実行してください。

## PDFをコマンドで生成

```sh
npm run pdf
npm run pdf -- 8 booklet color magazine
npm run pdf -- 8 digital mono mono-simple
npm run pdf -- 12 booklet mono mono-simple
```

引数は順にページ数、形式（`digital` / `booklet`）、色（`mono` / `color`）、テーマID、出力ディレクトリです。出力先の既定値は `out/` です。8ページの印刷用PDFはA4横4面、両面用紙2枚。閲覧用PDFは148.5×210 mmの8ページです。

## 印刷検証

A4横、通常の両面、短辺とじを第一候補に、可能なら倍率100%で試します。プリンター側の小冊子、2 in 1はオフにします。モノクロ版のテストではプリンターの白黒指定も選びます。外側の用紙から重ねて中央で折り、左開きで以下を確認してください。

- 表紙から裏表紙までの順序と、全ページの上下矢印
- 5ページの50 mm定規、外周・折り目の余白、欠け
- 5ページの11段階グレー、日英の文字、縦横の写真、カラー版の色

店舗、機種、印刷方法、倍率、両面方向、料金と製本結果は [TEST_PLAN.md](TEST_PLAN.md) の項目に沿って記録します。

## 開発チェック

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

依存関係のライセンスは [THIRD_PARTY.md](THIRD_PARTY.md) を参照してください。
