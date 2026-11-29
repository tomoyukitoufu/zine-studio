# Codex 開発ルール
- 既存リポジトリを確認し、既存ファイルを無断で上書きしない。空なら初期化する。
- TypeScript strict、型付きテンプレート検証、純粋関数の面付け、単体テストを優先。依存関係のライセンスを記録する。
- テンプレートはJSONを唯一の定義元とし、プレビューとPDFで共通の座標・折返し・クロップを使用する。差異はテストする。
- PDF生成エラー、文字欠け、画像不足を黙って無視しない。日本語・英語の文字描画を検証する。
- .env.local はgitignore。秘密鍵、DBパスワード、実写真をコミットしない。公開可能なキーでもRLSを必須とする。
- 実装は IMPLEMENTATION.md の段階ごと。Phase 1 の終了時にテスト結果、PDF生成手順、変更ファイル、未解決事項を報告し、実機印刷の確認を待つ。
- 実機印刷、外部サービスへの接続、デプロイ成功を未実施のまま成功と記載しない。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
