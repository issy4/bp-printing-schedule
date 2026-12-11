# ローカル限定の手動印刷案件テスト

## 対象・禁止事項
- 本番および bp-erp-pro-test の Data API・Auth・DB は変更しない。
- 本番のデータ・社員情報・APIキーは使用しない。新しいローカル Supabase のみ使用。
- 本番接続のある既存チェックアウトを使わない。新しい空フォルダへ clone。
- Docker Desktop の Linux コンテナ、Node 22 以上、Git、pnpm、Supabase CLI が必要。
- Supabase CLI のローカル起動には Docker イメージの取得が必要。既存のローカル Supabase が標準ポートを利用中なら中止し、既存環境を勝手に停止しない。
- スクリプトは特定のローカル Docker コンテナ、ポート、空の DB を確認する。クラウドへの link、db push、db reset、既存データの削除は禁止。
- テスト用のスキーマは bp-erp-pro-test の必要部分と既存の実装から作った縮小モデル。RLS は印刷工程へのアクセス条件を再現するが、ERP全体のスキーマやアプリではない。

## Windows PowerShell
まず `docker version`、`supabase --version`、`node --version`、`pnpm --version` を確認。
Docker Desktop を起動し、対象ブランチを新しい空フォルダに clone する。

```powershell
Set-Location $HOME
git clone --branch feature/manual-print-jobs-20261211 --single-branch https://github.com/issy4/bp-printing-schedule.git manual-print-app-20261211
Set-Location "$HOME\manual-print-app-20261211"
pnpm install --frozen-lockfile
node --check .\scripts\manual-print-local\run-local.mjs
```

新しいローカル DB の設定用ディレクトリを作る（既存の場合は中止）。
```powershell
Set-Location $HOME
if (Test-Path ".\manual-print-local-20261211") { throw "検証フォルダが既にあります。中止してください。" }
New-Item -ItemType Directory ".\manual-print-local-20261211" | Out-Null
Set-Location ".\manual-print-local-20261211"
supabase init
supabase start
```
CLI の local project_id は manual-print-local-20261211 とする。デフォルトポートを使用。
CLI の出力に含まれるローカルキー・接続情報をチャットへ貼らない。
```powershell
supabase status -o json | node "$HOME\manual-print-app-20261211\scripts\manual-print-local\run-local.mjs" LOCAL_ONLY_MANUAL_PRINT
```
出力は PASS / STOP / LOCAL_REAL_AUTH_HTTP_VERIFIED の結果行のみ共有。
スクリプトは初回の新規空 DB 専用で、再実行時は既存スキーマを上書きしない。

## 自動検証
- 専用ローカル Docker / DB / API の照合、9機種・13勤務枠
- 実際のローカル Auth サインイン、社員セッション確認、アプリの実 HTTP 認証Cookie発行
- 未認証/別オリジンの書き込み拒否
- 直接割当、未割当、再送重複防止、無効勤務区分拒否
- 無償MQ拒否、有償MQ、既存の割当 API、横断検索
- 編集、古い版からの更新拒否、専用取消と汎用取消拒否
- 作業時間実績、完了後の関連付け、MQ二重計上防止
- ログアウト、失効した Auth セッション拒否

## 実画面
自動検証合格後に `http://127.0.0.1:3312/` から「印刷スケジュールを開く」。
ローカル専用の親画面が既存の nonce/送信元確認付き ERP 認証ハンドシェイクを再現する。実際の ERP 本体の画面ではない。
JET の色校を登録、POD の束見本を未割当に登録→ドラッグ、青背景、作業名/依頼者/予定時間、検索、編集、MQ、取消、ログアウトを確認。
作業終了時は Ctrl+C。専用ローカル Supabase の停止は専用フォルダで `supabase stop` のみ。他プロジェクトの停止、--all、--no-backup は行わない。
現時点のリモート検証は SQL リハーサルと Vercel ビルドまで。ローカル実行結果はまだ未取得。
