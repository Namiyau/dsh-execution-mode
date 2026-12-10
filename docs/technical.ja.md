# dsh-execution-mode 技術ノート

> v0.3.0 を実装し、自動テストを完了しました。後続の番号付き各節は履歴です。ユーザー向けの紹介は [README](../README.ja.md) を参照してください。

## v0.3.0：統一実行ポリシー

- モジュール：`lib/registry.js`（Tool Registry）、`lib/guidance.js`（Tool Guidance）、`lib/adapters.js`（Tool Adapters）、`lib/broker.js`（Foreground Broker）。Host は引き続き `tools/pre-execute` / `tools/execute` / `tools/result`、Lease、Mutex、modeRevision、Prompt Section を管理します。
- 能力カタログは会話で実際に見えるツールから生成し、利用可・インストール済み無効・有効だが未接続・Lazy・CLI/ライブラリ・不明を区別します。Playwright Core と Puppeteer は DSH ツールではありません。
- ガイダンスは `native` / `unified`（既定） / `concise`。公式 section と assemble waterfall を使い、WCU 0.6.x の `Browser-first policy` 一文だけを限定します。ネイティブ段落は保持され、設定変更やアンロードで復元します。
- アダプタはツール名ではなく WCU の quiet/fast/hyperv/ブラウザ/隠しデスクトップと Copylee の collab/efficient/quiet/background から実ルートを判定します。
- Broker は単回と有界タスク許可を扱います。タスク許可は revision・ツール・期限に束ねられ、実デスクトップのリソースロックとは分離し、タスク終了・取消・モード切替で失効します。
- 自動テストは 103 件中 97 成功・6 スキップ・失敗 0。実クライアントの UIA とプラグイン間 end-to-end 動作は未検証です。詳細は[互換性レポート](COMPATIBILITY.md)。

## v0.2.8：リスク、承認、結果

| リスク | 意味 | ゲート |
| --- | --- | --- |
| `background` | 厳密な背面。実際の前面へフォールバックしない | 背面呼び出しとして扱う |
| `conditional` | ツール/動作モードの仕様で前面に回帰する可能性がある（例：quiet のフォールバック） | 許可ポップアップなしで拒否 |
| `foreground` | 明確な前面への影響 | 既存の実行方式・許可ルールを適用 |
| `unknown` | 対象または経路を確実に特定できない | fail closed：許可ポップアップなしで拒否 |

- MCP 対象はツール/Schema の識別情報で分類し、不明な対象は fail closed とします。リスク推定のために任意の引数文字列を走査してはいけません。
- `app_call` は対象 MCP/CLI ツールの識別情報で分類し、自由形式の `arguments` は対象判定に使いません。
- WCU は各チェックで現在のプロセス PID/profile の経路設定を読み取ります。厳密な背面と quiet モードで前面に回帰する可能性がある操作を、それぞれ `background` / `conditional` に分類します。PowerShell の入れ子起動を検査し、ウィンドウ/ダイアログを開く可能性がある `browser_evaluate` は `conditional` に分類します。
- 明示的なユーザー許可は具体的なツール呼び出し 1 件のみを対象とし、他の呼び出しには引き継ぎません。ディスパッチ前のキャンセルは Host の規定経路を使い、下流の実行本体には入りません。`execution_mode` は `status` のみ残し、`request_foreground` を削除します。
- `tools/result` は正規化済みの最終結果を記録します。メタデータフィールドが明示的に値を提供した場合だけ `actualChannel` を設定し、それ以外は `unreported` とします。診断にウィンドウタイトルや衝突しやすい ID は含めません。
- app/page のネイティブ承認は各ツール側に残します。既存のモード名、UI ボタン/スタイル、シーン保護、自律/報告モードは変更していません。
- 自動テストは全 96 件中 90 件成功、6 件スキップ、失敗 0 件です。実クライアントでの WCU UIA/前面操作は未検証で、この作業では DSH/Host の再読込・再起動も行っていません。

## 1. アーキテクチャ

独立した DSH バンドルで、実行時依存はありません：

```text
index.js       Host：3 つのプロンプトセクション、ゲート、ガード、許可/排他、RPC、アクティビティ
client.js      クライアント：入力欄の 3 ボタン + 設定セクション
lib/policy.js  純粋なポリシー：モード、プロンプト、アクティビティ、ツールリスク、シーン
lib/activity.js PowerShell プローブ、10 秒履歴、エージェント入力マスク
lib/store.js   設定・セッション 3 軸・診断ログの原子的永続化
scripts/activity.ps1  Windows ネイティブのアクティビティサンプリング
```

Host は `@deepseek-ai/*` を import しないため、ローカルリンクでも読み込めます。

## 2. 3 つの独立軸

| 軸 | セッションフィールド | プロンプトセクション | order |
| --- | --- | --- | --- |
| 実行方式 | `mode` | `dsh-execution-mode` | 2990 |
| 自律モード | `autonomy` | `dsh-execution-mode-autonomy` | 2991 |
| 報告モード | `reporting` | `dsh-execution-mode-reporting` | 2992 |

- 各セクションは自分の軸だけを読みます。1 つを切り替えても他の 2 つのプロンプトは変わりません。
- `casual` 実行と `native` 自律は空セクション。報告モードはどちらも短いセクションを返します（既定 `quiet`）。
- したがって「カジュアル + ネイティブ」は 2 軸が無注入という意味で、プラグイン全体が無干渉という意味ではありません。

## 2.1 シーン優先のスマートモード（v0.2.6）

スマートモードは「今は邪魔してよい状況か」を先に判断します：

| 条件 | 判断 |
| --- | --- |
| 保護シーン（ゲーム/動画/会議/発表/画面共有/カスタム） | 既定は静かに前面を拒否し背面を提案。設定が ask のときだけ確認。オートパイロットは常に静か |
| 不明なツールリスク | 経路確認または背面代替を促して拒否。ポップアップしない |
| 検出失敗 | 非重要作業のスキップを促して拒否。ポップアップしない |
| アイドル | 自動許可で実行 |
| 通常の事務・開発・閲覧・チャット | 許可。継続入力でもポップアップしない |
| 通常活動 + smartNormalPolicy=protect | 静かに保護（または ask） |
| 他セッションが前面を使用中 | 少し待ってから拒否し背面を提案 |

- 拒否はルートタスク単位で taskDenials に保存され、別ツール・別引数・サブエージェントでも回避できません。turn/end または実行方式の切替で消えます。
- 派発前にタスク拒否・モード・占有・シーンを再確認します。
- シーンの証拠：前面ウィンドウ/プロセス/クラス/全画面/カバー率、メディア再生、カメラ/マイク使用、会議/共有タイトル、カスタム保護アプリ。プロセス名だけでは保護シーンにしません。

## 3. セッション状態と継承

- セッション項目：`{ mode, source, autonomy, autonomySource, reporting, reportingSource }`。
- source：`user`（明示）、`inherit`（親に追従）、`migrate`（旧版移行）。
- サブエージェント（`delegationDepth > 0`）は親チェーンをリアルタイム解決し、自身の古い上書きを無視。Fork（depth 0）は作成時にスナップショットし、その後は独立。
- 移行：
  - v0.1.2 文字列 → `mode + user`；
  - v0.1.6 → 旧実行モードから自律を導出（casual→native、smart/background-first→your-call、foreground→collaborative、force-background→autopilot）；
  - v0.2.0 → `reporting: quiet` を補完（`migrate`）。
- 新規インストール既定：`casual + your-call + quiet`、`settingsVersion` 4。

## 4. modeRevision

- セッションごとに revision トークン。サブエージェントは親チェーンを合成。
- **実行方式**の実変更は revision を進め、開いている確認、キュー内操作、一時許可、許可済み未ディスパッチを無効化。実行中の前面呼び出しには協調的 `AbortSignal`。
- **自律 / 報告**の切替は revision を進めず、許可を失効させず、ツールをキャンセルしません。次のプロンプト組み立てで反映。
- 実行方式の切替はタスク拒否と未派発の予約も消します。
- 現在モードの再選択は進めません。既定変更は影響するセッションだけ無効化。

## 5. 前面許可、排他、ガード

- 許可種別：`auto`（スマート）と `explicit`（ユーザー明示）。
- `auto` は `active/high` で失効。`explicit` はユーザーが操作中でも繰り返し失効しません。
- 許可はセッション・タスク・modeRevision に紐づき、`turn/end`、`agent/error`、破棄、実行方式切替、TTL で失効。
- 許可と占有は分離：foregroundOccupancy は tools/execute から結果までのみ保持。foregroundReservations は派発前 15 秒の予約で、未派発なら allowed-not-dispatched を記録して解放。
- ユーザー回答待ちの間はグローバル決定ミューテックスを保持しません。実行中の許可切れは中止ではなく延長します。
- セッション間の意思決定排他 + セッション許可 + 同一セッション直列化。
- `ctx.tools.guard` は強制バックグラウンドで前面/不明リスクを同期拒否し、異常時はフェイルクローズ。
- `tools/pre-execute` が判断と確認、`tools/execute` が協調キャンセルと stale チェック。
- **サンドボックスではありません**：識別可能な管理対象ツールと明確な証拠のある GUI スクリプトのみ対象。

## 6. ツールリスク分類

名前ではなく実際の引数と対象意味で分類：

- Copylee：キャプチャ/待機は背面、クリック/入力/キー/スクロールは前面。`app_type` は UIA 要素なら背面、`mode:keys`/座標は前面。
- `app_call`：読み取り/`--help` は背面、GUI 対象は前面、不明は不明。
- wincu：
  - `browserTab` + ページ座標/要素 = ブラウザ経路、背面；
  - `browserTab` なし（または `"desktop"`）の `x/y` = 実デスクトップ、前面；
  - `launch_app` `desktop:"background"` 背面、`current`/省略は前面；
  - `invoke` 既定 `fallbackClick:true` は不明、`false` は背面；
  - `set_value` デスクトップ対象は不明（focus-and-type フォールバック）、ページ要素は背面；
  - `type_text` `background` 背面、`sendinput` 前面、`auto`/`clipboard` デスクトップは不明；
  - `click` `dispatch:'background'` デスクトップは不明（前面再試行あり）；
  - `double_click` elementId のみは不明。
- Playwright：ページ操作は背面、`browser_run_code_unsafe` は headed/launch/focus の証拠で判断、読めないコードは不明。
- 未知 MCP：デスクトップ引数も browser/page/tab 意味もなければ背面。デスクトップ引数、デスクトップ動詞（window/activate/focus/desktop/mouse/…）、browser/page/tab 名は不明。読み取り接頭辞（list/get/…）は背面。
- スクリプト：`git/npm/node/tsc/python` は背面、明示 headed/可視 GUI は前面、Playwright/Puppeteer は既定 headless。

## 6.1 Yu-tao-Li コンピューター操作との互換性（v0.2.7）

ローカル実測：`dsh-computer-use-win 0.6.6`、`settings.json` は `desktopTarget: quiet`、`browserFirst: true`。レビュー版 0.6.7（`7a7ea4c`）との差はブラウザ library targets と data path のみで、実行意味は同じです。

| 経路 | 根拠 | リスク |
| --- | --- | --- |
| 厳密な背面 | click/double_click + dispatch:background、keypress + background、type_text + method:background、set_value + fallbackType:false、invoke + fallbackClick:false または action=expand/collapse/scroll_into_view、close_window/move_window、launch_app + desktop:background | background |
| ページ経路 | browserTab（desktop 以外）、t...:数字、t...:address、new-tab、b...:new-tab、b...:connect、b...:library-* | background |
| 隠しデスクトップ/VM | launch_app desktop:background；desktopTarget=hyperv | background |
| 前面回帰の可能性 | 既定の要素 click、要素 scroll、type_text auto、既定 invoke、既定 set_value、desktop 未指定の launch_app | foreground（fallback possible） |
| 明確な前面 | 座標 click、既定 double_click、既定 keypress、type_text clipboard/sendinput、focus/move/drag/activate_window、activate:true、focusMode:main、fast モードの入力 | foreground |

- `wincu.js` は一時 control の `settings.json`（15 秒キャッシュ）と profile の package.json（60 秒キャッシュ）を読み、バージョン・desktopTarget・workMode・browserFirst を取得。失敗時は `available:false` で引数意味に戻ります。
- `fast`：Yu-tao-Li が入力動作に activate:true を付けるため、厳密な背面引数も前面扱い。`hyperv`：ゲスト内の作業なので背面。
- batch はトップレベル target と各 steps[].arguments をマージして分類。デスクトップ batch 内のページ要素は unknown。すべて背面のときだけ通します。
- ウィンドウ所属キャッシュや古いハンドルは信用しません。隠しデスクトップの UIA/ウィンドウメッセージは厳密な背面として動作し、実入力へ自動昇格しません。
- 診断に channel（browser/desktop/hidden/vm/workflow）、fallback（none/possible/unknown）、wincu の work mode を記録。確認ダイアログに経路・回帰リスク・確認元を表示。

### 6.2 ツールエコシステム互換マトリクス（v0.2.7）

| 道具 | リスク分類（コード） | プロンプト上の経路提案 | ソース / 模擬テスト | Windows 実機検証 |
| --- | --- | --- | --- | --- |
| DeepSeek Harness | 基盤自体。分類対象外 | 基盤 | 稼働中 | 現在の Host が稼働中 |
| Playwright MCP | 実装済み：ページ経路は背面。evaluate の focus/fullscreen、run_code_unsafe のコードをリスク分類 | 対応済み | 対応済み（policy ケース） | 今回は未実行 |
| Playwright | 実装済み：既定 headless は背面、明示 headed は前面 | 対応済み | 対応済み（スクリプトケース） | 今回は未実行 |
| Puppeteer | 実装済み：同上 | 対応済み | 対応済み（スクリプトケース） | 今回は未実行 |
| DoYourWeb | 実装済み：browser_* は背面、browser_act は GUI 検出、app_* は安全網 | 対応済み | 対応済み（browser_* ケース） | 今回は未実行 |
| Yu-tao-Li Computer Use | 実装済み：v0.2.7 経路単位（厳密背面 / 前面回帰の可能性 / 明確な前面） | 対応済み | 対応済み（0.6.6/0.6.7 ケース + 実 catalog） | バージョン/Schema の読み取り確認のみ。UIA/PostMessage は未実行 |
| Copylee Computer Use | 実装済み：computer / computer_batch は引数、app_* は意味で分類 | 対応済み | 対応済み（Copylee ケース） | 今回は未実行 |
| Native Shared Browser | 実装済み：browser-lane のページは背面 | 対応済み | 対応済み（browser-lane ケース） | 今回は未実行 |

- リスク分類はコード上の制約です。プロンプトは道具選択の提案であり、使用を保証しません。
- どの道具も任意で依存ではありません。何も入れなくてもプラグインは動作します。
- 実機検証列は「Schema を読み取り確認」と「実操作を実行」を区別します。今回は UIA/PostMessage/ブラウザの実機連携を実行していません。
- 各道具の原生承認を迂回しません。ブラウザ接続、ファイル送信、ページログイン、丸囲み確認、ページ/ファイル承認は各道具の責務です。公式提携やネイティブ統合は主張しません。
## 7. アクティビティモデル

- 5 段階：`idle / light / active / high / unknown`。
- 既定アイドル閾値 15 秒、直近 10 秒の入力回数も併用。
- たまの 1 回は `light` でスマートは前面許可。継続入力は `active`。
- シーンは証拠が必要：全画面 + ゲームプロセス、会議タイトル、プレイヤーなど。プロセス名だけでは高リスクにしない。
- エージェント自身の模擬入力はアイドル基準とマスクで分離。不明時は `unknown` で保守的。
- スマートセッションがある間だけ 2〜2.5 秒間隔でメタデータをサンプリング。スクリーンショット、キー、タイトルは取得しません。
- メディアセッションの再生状態、カメラ/マイク使用、ウィンドウのカバー率、モニター数も取得。メディア/デバイス照会は短時間キャッシュし、失敗時は mediaSupported:false。
- 入力追跡はセッション単位：現在セッションの模擬入力、他セッションの模擬入力、実ユーザー入力を区別し、tools/execute のライフサイクルで開始/終了。

## 8. ローカル RPC

- ルート：`/dsh-execution-mode/<endpoint>`、POST + `application/json`。
- loopback のみ（127.0.0.1 / ::1 / ::ffff:127.0.0.1）。
- ブラウザ要求は `Origin` が `Host` と一致する必要あり。クロスサイトは 403。Origin なしの非ブラウザは loopback で許可。
- `set-mode` / `set-autonomy` / `set-reporting` は存続中のセッションのみ（なければ `unknown-session`）。sessionId は 200 文字上限。
- エンドポイント：`state`、`set-mode`、`set-autonomy`、`set-reporting`、`settings`、`save-settings`、`diagnostics`、`clear-log`。
- 匿名ルートはローカル UI 専用で機密データなし。公開 API ではありません。

## 9. クライアント

- `conversation.input.left` に 3 つ登録：`execution-mode`(40)、`execution-autonomy`(41)、`execution-reporting`(42)。
- 実行/自律はドロップダウン、報告はアイコンボタンで 1 クリック切替。
- `state` 要求はシーケンス番号付き。最新の応答だけが UI を更新。
- 設定書き込み失敗時は Host 確認値へ戻し、エラーコードを表示。
- スタイルは `--dsw-alias-*` / `--dsw-static-*` のみで明暗テーマ対応。

## 10. リソースと永続化

- 状態ファイル：`DSH_HOME/plugin-data/dsh-execution-mode/state.json`、800ms デバウンス + 原子的書き込み。
- 診断は新しい順、`logSize` で上限。セッション短縮 ID、ツール、証拠、アクティビティ/シーン、判断のみ。
- 履歴サンプラーはスマートセッションがある間だけ。アンロードでプローブ、サンプラー、許可、リスナーを解放。
- 定期的な LLM 要求、追加エージェント、メッセージ生成システムはありません。

## 11. テスト

- `node --test --test-force-exit test/`：91 項目（90 成功 + 1 件 semver 範囲チェックをローカルでスキップ）。
- 40 通り、独立切替、サブエージェント継承、移行、ツールリスク、RPC 境界、3 ボタン UI、タスク拒否、シーン判断、予約/占有、診断相関、Windows プローブ項目と並行サンプリングをカバー。さらに Yu-tao-Li 0.6.6/0.6.7 互換（厳密背面、自動昇格、ブラウザ ID、fast/hyperv、batch、実インストール catalog 照合）。
- 行動検証：同じ多段タスクで寡黙 1 件、おしゃべり 5 件の進捗メッセージ。詳細は [TEST-REPORT](../TEST-REPORT.md)。

## 12. 既知の制限

- `AbortSignal` を無視するツールは強制終了できません。以降の前面ディスパッチを止め、許可を解放するのみ。
- 任意のスクリプト/プロセスが直接デスクトップを操作することは完全には制限できません。
- おしゃべりの「可視メッセージ」は、モデルがツール呼び出しの間にアシスタントメッセージを出すことに依存。プラグインはメッセージを偽装せず、ツールログも隠しません。
- 既存セッションは古いプロンプト文が残る場合があります。新しいセクションは次の組み立てで適用。
