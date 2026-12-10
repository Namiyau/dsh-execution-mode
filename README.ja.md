<p align="center">
  <img src="docs/banner.ja.png" alt="dsh-execution-mode：続けて、続けて〜分かんないから、いい感じにやって！" width="100%">
</p>

<h1 align="center">dsh-execution-mode</h1>

<p align="center"><b>続けて、続けて〜分かんないから、いい感じにやって！</b><br>
仕事はエージェントに、時間は自分に。</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md">English</a> ·
  <b>日本語</b>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.3.0-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%2F%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-97%20passed%20%2F%206%20skipped-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.8">ダウンロード</a> ·
  <a href="docs/technical.ja.md">技術ドキュメント</a> ·
  <a href="CHANGELOG.md">変更履歴</a> ·
  <a href="TEST-REPORT.md">テストレポート</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issue</a>
</p>

---

## v0.3.0

> 中核：**ツール選択の自由、フォアグラウンド権限の統一。** 各ツールは具体操作を担当し、Execution Mode は全体のガイド・前後台判定・許可・プラグイン間調整を担当します。

- 実行ポリシーを Tool Registry / Tool Guidance / Tool Adapters / Foreground Broker の四モジュールに分割し、既存の policy/store/activity/Gate/Guard/Lease/modeRevision/Prompt Section を再利用。
- 設定に「ツールガイダンス戦略」（ネイティブ／統一（既定）／簡潔）を追加。他プラグインのソース・グローバル設定・私有メモリは変更しません。
- 会話中に実際に利用可能なツールから能力カタログを生成し、Playwright Core / Puppeteer を存在しない DSH ツールとして記載しません。
- WCU の quiet/fast/hyperv/ブラウザ/隠しデスクトップと Copylee の collab/efficient/quiet/background をバージョン対応アダプタで判定します。
- フォアグラウンド許可は単回またはモードrevision・ツール・有効期限に束ねたタスク許可を選択でき、実デスクトップのリソースロックとは分離します。
- 自動検証は 103 件中 97 成功・6 スキップ・失敗 0。実クライアントの WCU/Copylee UIA とプラグイン間_end-to-end_動作は未検証で、DSH/Host の再読み込み・再起動は行っていません。

## v0.2.8

> 2026-12-07：実装を完了し、自動テストは 96 件中 90 件成功、6 件スキップ、失敗 0 件です。実クライアントでの WCU UIA/前面操作は未検証です。DSH/Host の再読込・再起動は行っていません。

- リスクを `background` / `conditional` / `foreground` / `unknown` に分類します。不明な MCP 対象はツール/Schema の識別情報で fail closed とし、任意の引数文字列は走査しません。`app_call` は対象ツールの識別情報で分類します。
- WCU は各チェックで現在のプロセス PID/profile の経路設定を読み取ります。PowerShell の入れ子起動も検査し、ウィンドウやダイアログを開く可能性がある `browser_evaluate` は conditional に分類します。
- `conditional` / `unknown` は許可ポップアップなしで拒否します。明示的な許可は具体的なツール呼び出し 1 件だけに適用し、ディスパッチ前のキャンセルでは下流の実行本体を呼びません。`execution_mode` は `status` のみとし、`request_foreground` を削除します。
- `tools/result` は正規化済みの最終結果を記録します。`actualChannel` はメタデータフィールドで明示された場合だけ報告し、それ以外は `unreported` です。診断からウィンドウタイトルと衝突しやすい ID を除外し、app/page のネイティブ承認は独立させます。
- 既存のモード名、UI ボタン/スタイル、シーン保護、自律/報告モードは変更していません。[テストレポート](TEST-REPORT.md)を参照してください。実クライアントでの WCU UIA/前面操作は未検証で、DSH/Host の再読込・再起動も行っていません。

## 正直な話

こんな経験、ありませんか：

- 🖱️ ゲーム中に突然マウスを奪われ、ブラウザをクリックし始める。
- 🧠 1 行直してほしいだけなのに、要件を 3 往復して設計書を書き始める。
- 😴 寝て起きたら「次の段階に進んでよいですか？」とまだ聞いている。
- 📦 「ZIP を作って」と言ったら、ビルドシステムを作り始める。

`dsh-execution-mode` は DeepSeek Harness に 3 つのつまみを付けるプラグインです：**どこで働くか、どれだけ聞くか、どれだけ喋るか。**

## 3 つのボタン、それぞれの仕事

### 🖱️ 実行方式——こっちは自分のこと、あっちは仕事

エージェントがどこで作業するかを決め、なるべく邪魔をさせません。

| モード | ひとことで |
| --- | --- |
| カジュアル | DSH 本来の動作。追加ルールなし |
| スマート | シーン優先：通常業務は必要な前面操作を許可。ゲーム/動画/会議/発表/画面共有は静かに背面へ |
| フォアグラウンド | 画面が必要ならそのまま実行。余計に聞かない |
| バックグラウンド優先 | 基本は背面。前面が必要なら先に確認 |
| 強制バックグラウンド | 前面を取らない。できない部分は飛ばして報告 |

ゲーム中のダウンロード、会議中のファイル整理、夜間のテスト実行に向いています。勝手にウィンドウを前面に出したりしません。

### スマートモードの判断

「最後にクリックしてから何秒か」ではなく、「今は邪魔してよい状況か」を先に見ます：

| 状況 | 動作 |
| --- | --- |
| アイドル / 無人 | 必要なら前面をそのまま使う |
| 通常の事務・開発・閲覧・チャット | 必要な前面操作を許可。ポップアップしない |
| ゲーム（ウィンドウ含む）・動画・会議・発表・画面共有・カスタムアプリ | 静かに背面へ。邪魔しない |
| 他の管理セッションが前面を使用中 | 少し待ってから背面または後で再試行 |
| 検出失敗 / 不明なリスク | 経路を確認し、背面代替を優先。繰り返し聞かない |

- 「背面で続ける」「スキップ」を一度選ぶと、そのタスクでは再確認しません。別ツール・別引数・サブエージェントでも回避できません。タスク終了または実行方式の切替でリセットされます。
- 設定で、通常時の保護、保護シーンの静か/確認、各シーンのスイッチ、カスタム保護アプリ、入力頻度ウィンドウを変更できます。

### 🧠 自律モード——分かんないから、任せた

どれだけ聞くか、どれだけ自分で決めるか。

| モード | ひとことで |
| --- | --- |
| ネイティブ | DSH の質問方針に干渉しない |
| 相談しながら | 重要な設計は相談。でもプロセス承認はしない |
| 任せる | 普通の技術判断は自分で。本当に詰まったら聞く |
| オートパイロット | 無人実行。計画・実装・修正・非重要ブロックのスキップまで自分で |

「AI を野放しにする」わけではありません。安全承認、本人の操作が必要なもの、重大で不可逆なリスクでは、ちゃんと止まって聞きます。

### 💬 報告モード——作業しながら報告、それとも終わってから

| モード | ひとことで |
| --- | --- |
| 寡黙 | 黙々と作業。リスクと最終結果だけ報告 |
| おしゃべり | 区切りごとに短く報告し、そのまま続行。返信は待たない |

コーヒー片手に進捗を見たい → **おしゃべり**。寝る → **寡黙**。

## 3 つの軸はケンカしない

- **自律モード**や**報告モード**を切り替えても、前面許可は失効せず、実行中のツールも止まらず、実行方式も変わりません。
- **実行方式**の切り替えは設計上、古い前面許可を失効させます（古い許可で前面操作が続くのを防ぐため）。
- サブエージェントは 3 軸すべてをリアルタイム継承し、勝手に緩められません。
- 実行方式「カジュアル」＋自律モード「ネイティブ」では、この 2 軸はプロンプトを注入しません。**報告モードは短い段落を注入します**（既定は寡黙）。

## 🧩 いい道具は、一緒に使う。

> 専門の仕事は専門の道具に。私は邪魔しないことだけを担当します。

`dsh-execution-mode` は新しいブラウザエンジンでも、コンピューター操作ツールでもありません。DSH 上の**軽量な実行ポリシー層**です。実行は道具に任せ、このプラグインは「前面を使ってよいか」「先に聞くか」「途中でどれだけ話すか」だけを決めます。

<p align="center">
  <a href="docs/ecosystem-light.png"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/ecosystem-dark.png">
    <img src="docs/ecosystem-light.png" alt="ツールエコシステム：DeepSeek Harness、Execution Mode の 3 軸、ブラウザ・コンピューター操作・テスト・共同デバッグの道具" width="100%">
  </picture></a><br>
  <sub>タップで拡大 · 明暗テーマに自動追従 · 下の表が同じ内容のテキスト版です</sub>
</p>

### それぞれの仕事

| 道具 | 得意なこと | Execution Mode との関係 |
| --- | --- | --- |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | プラグイン型エージェントホスト。Everything is a Plugin | 実行基盤。3 軸のポリシーをプロンプトとツールライフサイクルに渡す |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | 構造化されたアクセシビリティツリーでページを操作 | ページ経路は背面。`evaluate` の focus/fullscreen と `run_code_unsafe` のコードはリスク分類 |
| [Playwright](https://github.com/microsoft/playwright) | Chromium / Firefox / WebKit のテストと自動化 | スクリプトのリスク分類：既定 headless は背面、明示 headed は前面 |
| [Puppeteer](https://github.com/puppeteer/puppeteer) | Chrome / Firefox の自動化とスクリーンショット | 同じく、実際の起動引数で判断 |
| [DoYourWeb](https://github.com/SheepofSheep/dsh-doyourweb) | ログイン済みの Chrome / Edge タブを参照・操作。注釈も | `browser_*` は背面。`app_*` は帰属させず引数で判断 |
| [Yu-tao-Li Computer Use](https://github.com/Yu-tao-Li/dsh-computer-use-win) | Windows UIA、隠しデスクトップ、ブラウザ経路、VM | v0.2.7 の経路単位分類：厳密な背面 / 前面回帰の可能性 / 明確な前面 |
| [Copylee Computer Use](https://github.com/copylee711/dsh-computer-use) | 背面デスクトップ、4 段階モード、画面への丸囲み共同作業 | `computer` / `computer_batch` は引数で分類。`app_*` は意味で判断 |
| [Native Shared Browser](https://github.com/Ruak/dsh-native-shared-browser) | 右サイドバーの同じライブページをユーザーと Agent が共同操作 | ページ内操作は背面。共有セッションの承認はそのまま |

### 互換性は、はっきりと

| 層 | 状態 |
| --- | --- |
| ツールのリスク分類 | 上記すべて実装済み。Yu-tao-Li は実 v0.6.6 / v0.6.7 の経路で細分 |
| プロンプト上のツール選択 | 実行プロンプトに記載（タスク適性・接続状態・実際の権限） |
| ソース / 模擬テスト | 91 項（90 成功 + 1 スキップ）。Yu-tao-Li は 0.6.6 / 0.6.7 互換ケースも |
| Windows 実機検証 | DSH 自体は稼働中。Yu-tao-Li はバージョン/Schema を読み取り確認。今回 UIA / PostMessage の実機実行はなし |

- どの道具も**任意**で、依存ではありません。何も入れなくてもプラグインは動きます。
- Execution Mode は各道具の承認を迂回しません。ブラウザ接続、ファイル送信、ページのログイン、Copylee の丸囲み確認、Yu-tao-Li のページ/ファイル承認は、それぞれの道具が持ちます。
- 公式提携やネイティブ統合ではなく、コミュニティツール間のポリシー協調です。

### ありがとう

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)、[Playwright](https://github.com/microsoft/playwright)、[Puppeteer](https://github.com/puppeteer/puppeteer)、[Playwright MCP](https://github.com/microsoft/playwright-mcp)、[DoYourWeb](https://github.com/SheepofSheep/dsh-doyourweb)、[Yu-tao-Li](https://github.com/Yu-tao-Li/dsh-computer-use-win)、[Copylee](https://github.com/copylee711/dsh-computer-use)、[Native Shared Browser](https://github.com/Ruak/dsh-native-shared-browser) の作者と貢献者に感謝します。あなたたちがいなければ、このプラグインは空気を管理するだけでした。 (｡･ω･｡)ﾉ

## 使い方

<p align="center">
  <img src="docs/screenshot.png" alt="入力欄左の 3 つのボタンと実行方式メニュー" width="820">
</p>

<p align="center"><sub>UI プレビュー：プラグインの実際のスタイルでローカル描画したもので、実機スクリーンショットではありません。</sub></p>

1. 入力欄左の 3 つのボタンで組み合わせを選ぶ。
2. そのまま仕事を渡す。設計・計画・実装の承認は不要。
3. いつでも変更可：自律/報告は次のプロンプト組み立て、実行方式は次のツール呼び出しから反映。

## インストール

必要環境：**DeepSeek Harness Desktop 0.2.2-rc.5 以上**（0.2.3 開発版も可）、**Windows 10/11**。

1. [Release](https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.7) から `dsh-execution-mode-0.2.7.tgz` をダウンロードして展開。
2. 設定 → プラグイン → プラグインを追加 で展開先を選択。
3. 新しいセッションを作成すると、入力欄の左に 3 つのボタンが表示されます。

DSH の再起動は不要：プラグイン行を一度オフにしてからオンに戻すだけ。クライアント JS が更新されていない場合はページを再読み込みしてください。

## 境界（ここ大事）

- **サンドボックスではありません**：識別できる管理対象ツールと、明確な証拠のある GUI スクリプトだけを対象にします。任意のプログラムが直接デスクトップを操作することは防げません。
- **強制バックグラウンド**は識別できる前面/GUI 操作を拒否しますが、すべてのサードパーティ製ツールが従う保証はありません。
- **自律モード**（オートパイロットを含む）は安全承認を回避せず、あなたの許可を偽装しません。
- スクリーンショット、キー入力、ウィンドウタイトルは取得しません。診断ログはメタデータのみ。
- ユーザー確認には DSH の質問 UI が必要です。UI がない場合は保守的に拒否します。
- スマートモードのシーン判定は前面ウィンドウ、メディアセッション、カメラ/マイク使用に基づきます。すべてのゲームや共有方法を識別できるわけではなく、不明時は保守的に扱います。
- DSH `0.2.2-rc.5`〜`0.2.3` に対応。`0.3` は未検証。

## もっと詳しく

- **技術詳細**（3 軸、modeRevision、Guard、RPC、リスク分類、アクティビティ検出）：[docs/technical.ja.md](docs/technical.ja.md)
- **変更履歴**：[CHANGELOG.md](CHANGELOG.md)
- **テストレポート**：[TEST-REPORT.md](TEST-REPORT.md)
- **Issue**：[GitHub Issues](https://github.com/Namiyau/dsh-execution-mode/issues)
- **ライセンス**：MIT

<p align="center"><sub>続けて、続けて〜 (￣▽￣)~*</sub></p>
