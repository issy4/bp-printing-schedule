# ローカル限定：片面印刷・刷り込み・受注番号の追加テスト

本番および bp-erp-pro-test への接続・書き込みは禁止。既存のローカル検証データも削除せず、新規専用プロジェクト manual-print-side-local-20261211 を作る。既存の手動印刷検証サーバーは Ctrl+C で終了し、旧専用 Supabase をそのフォルダで通常の stop で停止する（--all、--no-backup、reset、link、db push は使用しない）。

Windows PowerShell（既存の検証アプリ・ツールを再利用）:

```powershell
Set-Location "$HOME\manual-print-app-20261211"
git fetch origin feature/manual-print-order-side-20261211:refs/remotes/origin/feature/manual-print-order-side-20261211
git switch --track origin/feature/manual-print-order-side-20261211
node .\node_modules\typescript\bin\tsc --noEmit
if ($LASTEXITCODE -ne 0) { throw "型検査失敗" }
node --experimental-strip-types .\scripts\manual-print-local\test-unassigned-order.mjs
if ($LASTEXITCODE -ne 0) { throw "並び順検査失敗" }
node --check .\scripts\manual-print-local\run-local.mjs
if ($LASTEXITCODE -ne 0) { throw "構文検査失敗" }
$cli = "$HOME\manual-print-tools-20261211\node_modules\.bin\supabase.cmd"
Set-Location "$HOME\manual-print-local-20261211"
& $cli stop
$localDir = "$HOME\manual-print-side-local-20261211"
if (Test-Path $localDir) { throw "専用フォルダが既に存在。中止" }
New-Item -ItemType Directory -Path $localDir | Out-Null
Set-Location $localDir
& $cli init
Select-String .\supabase\config.jsonc -Pattern '"project_id": "manual-print-side-local-20261211"'
# 上記の project_id が完全一致したことを確認してから:
& $cli start
& $cli status -o json | node "$HOME\manual-print-app-20261211\scripts\manual-print-local\run-local.mjs" LOCAL_ONLY_MANUAL_PRINT_SIDE
```

APIキーや接続文字列を表示・共有しない。結果は PASS / STOP / LOCAL_ORDER_SIDE_HTTP_VERIFIED の行のみ共有。失敗時は再実行・DB削除をせず原因を調査する。

## 追加試験
- 実際のローカル Auth と HTTP：未認証の受注検索拒否、完全一致検索、複数候補、存在しない番号・不正形式
- 片面印刷（表・裏）と刷り込み：同一受注番号、独立した予定行、未割当の新規登録順、10号機割当
- MQ二重計上・不正な印刷面・不明な受注番号の拒否
- 既存機能の回帰試験：旧6作業区分の代表例、割当・編集・取消、MQ、実績、ログアウト

ブラウザ試験用URLは http://127.0.0.1:3312/ を直接入力。架空の受注番号 99999999999901（単一候補）または 99999999999902（複数候補）を使用する。7号機・10号機に表/裏を割当、刷り込み追加、受注番号表示、検索、MQ対象外、未割当順を確認する。

SQLリハーサルはクラウドのテストDBでトランザクション内のみ実行済み。実認証・ブラウザ試験は未実施。本番反映は別途承認後。
