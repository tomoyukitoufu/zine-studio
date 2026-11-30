# Supabase設計
既存の新規プロジェクトを使用、接続は未確認。Phase 3でSQL migrationを作成。全表はRLSを有効化、auth.uid()とowner_idが一致するユーザーのみCRUD。匿名不可。子表は親の所有者を複合外部キーで保証する。
## 表
zine_projects: id uuid PK, owner_id uuid FK auth.users, title text, author text, issue text, published_on date, language text check ja/en, page_count int check 8/12/16/20/24, theme_id text, theme_version int, print_mode text check color/mono, settings jsonb, created_at/updated_at timestamptz, unique(id,owner_id)。
zine_pages: id uuid PK, project_id uuid, owner_id uuid, position int check 1..24, layout_id text, content jsonb（slotごとにtextまたはassetId/fit/focalX/focalY/zoom）, unique(project_id,position) deferrable, FK(project_id,owner_id)→projects cascade。
zine_assets: id uuid PK, project_id uuid, owner_id uuid, storage_path text unique, mime text, width/height int, bytes bigint, created_at timestamptz, FK(project_id,owner_id)→projects cascade。
テーマはGit管理JSONを初期の唯一の定義元とする。バージョンをプロジェクトに保持し過去版を残す。保存時にページ数・連続番号・先頭末尾レイアウト・assetの所属を検証するトランザクション/RPCを用意。更新競合はupdated_atまたはversionで検出。クライアント入力もサーバーで検証。
Storage: private bucket zine-assets、path ownerId/projectId/assetId.ext。storage.objectsのRLSで先頭フォルダ=auth.uid()かつプロジェクト所有者一致を確認。署名付きURLを短時間使用。削除時にDBとStorageの不整合を再試行可能にし、未使用素材を確認してから削除。PDFは初期ローカル出力のみ。
Auth: 自分用アカウント、一般サインアップ無効化を推奨。環境変数 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY。service_role等をブラウザに渡さない。Vercel環境変数はPhase 4。実際の料金・枠・接続は別途確認。

## Phase 3 の実装

- `save_zine` は冊子の版番号を照合し、冊子・連続したページ・写真の参照をトランザクション内で更新する。保存時はID、先頭末尾のレイアウト、クロップと文字情報、写真の所属・形式・容量を検証する。
- 写真の原本はUUIDのパスに保存し、冊子に登録済みの原本は利用中に消せない。差し替えなどで冊子から外れた写真は、削除待ちをDBに記録してStorage APIで削除する。冊子削除は先に削除中の状態に切り替え、Storageの写真がなくなってからDBの行を消す。
- ログインは既存のメール／パスワードユーザーを使用する。アクセス権はRLSとRPCで検証する。表紙のサムネイルURLは10分で期限切れになる。
