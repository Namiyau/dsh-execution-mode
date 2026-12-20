<p align="center">
  <img src="docs/banner.ja.png" alt="dsh-execution-mode：続けて！続けて！あなた次第！完成版を渡して~" width="100%">
</p>

<h1 align="center">dsh-execution-mode</h1>

<p align="center"><b>続けて！続けて！あなた次第！完成版を渡して~</b><br>
軽量な自律実行・レポート制御プラグイン。</p>

<p align="center">
  <a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <b>日本語</b>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.5.3-5b7cfa?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-32%20passed-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases">ダウンロード（最新公開版）</a> ·
  <a href="docs/technical.ja.md">技術資料</a> ·
  <a href="docs/COMPATIBILITY-MATRIX.md">互換性マトリクス</a> ·
  <a href="CHANGELOG.md">更新履歴</a> ·
  <a href="TEST-REPORT.md">テスト報告</a>
</p>

---

## 中核

### v0.5.0 互換性監査

- 実測 DSH `0.3.0-rc.2` に基づき、`engines.dsh` を `>=0.3.0-rc.2 <0.4.0-0` に設定（npm semver の prerelease 規則で確認）。未検証の 0.2.x 互換は主張しません。
- RPC は DSH 公式の `ctx.connection.rpc.handle` / `rpc.call` チャネルを使用。DSH が Host/Origin 検証と認証を統一し、匿名 HTTP ルートと raw fetch フォールバックを削除。owner のみアクセス可能。
- 帳簿はタスク/Session/Agent で厳格分離。モデルは `source:'agent'` のみ記録可能。原生回答は外部から確実に観測できないため、ユーザー来源は偽造しません。
- エラー計数はタスク単位。同種失敗 3 回で阻塞を記録し、成功でリセット。
- 設定はプロンプトと回復動作に即時反映。保存時にメモリ成功とディスク永続化を明確に区別。
- 診断は Host/Client/RPC/プロンプト/ツール/イベント/永続化の実測証拠を表示し、未検証は未検証と表示。
- 実装 DSH 0.3.0-rc.2 の `ask_user_question` は legacy（timeout なし）。timed/pending は opt-in が必要で、回答を偽造しない。

**本プラグインはツールの実行方法を管理しません。-Agent がユーザー介入を必要とするか、どう自律的に進めるか、いつ報告するか-を管理します。**

Yu-tao-Li、Copylee、DoYourWeb、Playwright などは各自のフォアグラウンド・入力保護・承認機構を持ちます。v0.4.0 はツール実行管理から撤退し、重複実装とプラグイン間競合を避けます。

> アップグレード注意：旧版の「スマート」「バックグラウンド優先」「強制バックグラウンド」保護は本プラグインでは提供されません。各电脑操作プラグインの設定を使用してください。他プラグイン・Skill・権限・グローバル設定は変更しません。

## 四つの自律モード

- **ネイティブ**：DSH の質問・承認・判断をそのまま維持。レポートモードは独立して効きます。
- **相談する**：重要な要件と体験の取舍は相談し、普通の実装とトラブルシューティングは自律実行。
- **あなた次第（既定）**：技術選択・依存・タスク分割・修復を自律決定し、本当に必要な時だけ尋ねます。
- **我是智障**：無人運転向け。自律判断、合理仮定、意思決定帳、能動的修復、ブロッカ回避、最終納品。

## 二つのレポートモード

- **寡言（既定）**：実行に集中し、判断・仮定・修復は記録し、タスク終了時に集中報告。リスクと阻塞は隠しません。
- **話痨**：開始時に方向を述べ、重要段階・判断・問題・修復・検収で简短に報告し、その後続行。

二軸は独立で 4×2 = 8 通り。入力欄ボタンは二つだけです。

## 判断と安全境界

最高自律モードは普通の技術選択を自律決定します。機械可読の推奨がありタスク範囲内なら採用し、なければ簡単・可逆・再利用・低副作用を優先します。

DSH の安全承認、権限拡大、パスワード/認証コード/ログイン、課金、不可逆変更、範囲外操作、明示的な待機要求、核心成果を変える不明点はユーザー介入を残します。安全な代替がなければ阻塞を記録し、他の独立作業を進めます。

DSH 0.3.0-rc.2 の `ask_user_question` は legacy ブロッキングツールのまま。timed/pending は明示的な opt-in が必要で、タイムアウトは同意ではありません。ユーザー回答を偽造せず、プロンプト階層と `decision_ledger` ツールで記録します。

## 帳簿と納品

`decision_ledger` は判断 ID・時刻・タスク/Session/Agent・問題・選択肢・選択・来源・根拠・仮定・リスク・可逆性・状態・検証を記録し、阻塞は別管理。状態は decided / implemented / verified / unverified / superseded / revoked を区別します。状態はプラグインストアに永続化されます。

同じ無進歩エラーは既定 3 回で阻塞記録と方針切替。設定で 1–10 に変更でき、新証拠でリセットされます。

納品報告は帳簿と実際の結果に基づき、完了・重要判断・修復・仮定・未完了/阻塞・検証に分けます。回数や成功率を捏造しません。

## v0.3.0 からの移行

既存の自律モード・レポートモード・既定設定は保持。旧 session `mode` は明示的な自律設定がない場合のみ従来の変換表で推定します。旧プロンプト段落は replacement/retirement で撤回し、履歴は書き換えません。旧状態ファイルは `state.v0.3.0.json` にバックアップします。パッケージ ID・保存先・RPC 名前空間・プラグイン識別子は不変です。

検証：自動テスト 32 件すべて成功。v0.5.3 は RPC 登録に必要な Host `webServer` 注入を追加し、HTTP 405 の原因だったプラグイン起動失敗を修正。公式ホットリロード後、プラグインは active となり、RPC はクライアント呼び出しを受信。DSH の再起動・終了なし。現在の Session モードは変更していません。実クライアントの質問フロー、timed/pending、クライアント間並行は未検証。
