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
  <img alt="version" src="https://img.shields.io/badge/version-0.2.5-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%2F%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-76%20passed%20%2F%201%20skipped-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.5">ダウンロード</a> ·
  <a href="docs/technical.ja.md">技術ドキュメント</a> ·
  <a href="CHANGELOG.md">変更履歴</a> ·
  <a href="TEST-REPORT.md">テストレポート</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issue</a>
</p>

---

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
| スマート | できるだけバックグラウンド。アイドル時は前面も可 |
| フォアグラウンド | 画面が必要ならそのまま実行。余計に聞かない |
| バックグラウンド優先 | 基本は背面。前面が必要なら先に確認 |
| 強制バックグラウンド | 前面を取らない。できない部分は飛ばして報告 |

ゲーム中のダウンロード、会議中のファイル整理、夜間のテスト実行に向いています。勝手にウィンドウを前面に出したりしません。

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

1. [Release](https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.5) から `dsh-execution-mode-0.2.5.tgz` をダウンロードして展開。
2. 設定 → プラグイン → プラグインを追加 で展開先を選択。
3. 新しいセッションを作成すると、入力欄の左に 3 つのボタンが表示されます。

DSH の再起動は不要：プラグイン行を一度オフにしてからオンに戻すだけ。クライアント JS が更新されていない場合はページを再読み込みしてください。

## 境界（ここ大事）

- **サンドボックスではありません**：識別できる管理対象ツールと、明確な証拠のある GUI スクリプトだけを対象にします。任意のプログラムが直接デスクトップを操作することは防げません。
- **強制バックグラウンド**は識別できる前面/GUI 操作を拒否しますが、すべてのサードパーティ製ツールが従う保証はありません。
- **自律モード**（オートパイロットを含む）は安全承認を回避せず、あなたの許可を偽装しません。
- スクリーンショット、キー入力、ウィンドウタイトルは取得しません。診断ログはメタデータのみ。
- ユーザー確認には DSH の質問 UI が必要です。UI がない場合は保守的に拒否します。
- DSH `0.2.2-rc.5`〜`0.2.3` に対応。`0.3` は未検証。

## もっと詳しく

- **技術詳細**（3 軸、modeRevision、Guard、RPC、リスク分類、アクティビティ検出）：[docs/technical.ja.md](docs/technical.ja.md)
- **変更履歴**：[CHANGELOG.md](CHANGELOG.md)
- **テストレポート**：[TEST-REPORT.md](TEST-REPORT.md)
- **Issue**：[GitHub Issues](https://github.com/Namiyau/dsh-execution-mode/issues)
- **ライセンス**：MIT

<p align="center"><sub>続けて、続けて〜 (￣▽￣)~*</sub></p>
