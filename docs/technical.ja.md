# dsh-execution-mode v0.5.3 技術ノート

> 中核：ツール選択は各ツールに委ね、フォアグラウンドは各电脑操作プラグインの担当。本プラグインは自律・レポート・判断・納品だけを扱います。[README](../README.ja.md) 参照。

## モジュール

| ファイル | 担当 |
| --- | --- |
| `index.js` | Host ライフサイクル、二つの Prompt Section、`decision_ledger` ツール、RPC、無進歩観察 |
| `lib/policy.js` | 自律/レポート定義、設定、プロンプト、安全境界 |
| `lib/store.js` | 設定・セッション上書き・帳簿・ログの永続化と v0.3.0 移行 |
| `lib/decision.js` | 問題/エラー分類、推奨選択、無進歩カウント（決定的、LLM 不使用） |
| `lib/ledger.js` | Host 管理の判断帳簿とブロッカ |
| `lib/delivery.js` | 帳簿事実による納品報告 |
| `client.js` | 二つの入力欄ボタンと設定/帳簿表示 |

削除済み：Windows 活動プローブ、PowerShell 補助、WCU/Copylee アダプタ、フォアグラウンド Broker/Registry/Guidance、ツールリスク分類、関連タイマー・Guard・設定・テスト。

## プロンプト

- `dsh-execution-mode` は空テキストと replacement/retirement で旧実行モード案内を撤回し、履歴は書き換えません。
- 自律/レポート段落は公式 `systemPrompt.section()` を使用。ネイティブ自律は空文字で DSH の質問方針をそのまま維持します。
- 子 Agent は自律/レポートをリアルタイム継承。`revision` で古い判断を失効させますが、普通のツール呼び出しは中止しません。

## 判断境界（実装 DSH 0.3.0-rc.2 で検証）

- `ask_user_question` は legacy ブロッキングツール。schema は id/question/header/options/multi_select のみで、timeout・recommended・default・来源フィールドはありません。回答は `{answers:[{id,selected,custom?}]}`。
- `askTimed` / `answer` / pending / 迟到返信は opt-in `mode:'timed'` で現在は無効。pending はユーザー選択ではありません。
- `user-questions/request` は waterfall。代替回答は人間答案と区別できず、計画レビューや承認監査に影響します。
- v0.5.0 は原生 waterfall の実際の回答のみを観察し、代答・偽造はしません。モデルの記録は常に `agent` 来源。timed/pending はユーザー設定で有効化が必要で、現環境では未使用です。

## 帳簿

状態：decided / implemented / verified / unverified / superseded / revoked。来源：agent / user / native-tool。上限付きで `plugin-data/dsh-execution-mode/state.json` に永続化。`decision_ledger` は record/update/list/report/blocker/resolve-blocker を提供し、権限を与えません。

## 回復と納品

`tools/result` はエラー署名を観察するだけ。同じ失敗が上限に達するとブロッカを記録し、ツールを中止したりプロンプトを出したりしません。納品報告は実際・模擬・未検証を分けて記述します。

## 検証

自動テスト 31 件成功。実クライアントは DSH 公式プラグイン再読み込みでホットリロードし、再起動・終了なしで公式 RPC チャネル復旧を確認。実クライアントの質問フロー、timed/pending、クライアント間並行は未検証。
