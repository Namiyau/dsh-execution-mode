<p align="center">
  <img src="docs/banner.en.png" alt="dsh-execution-mode: keep going... I don't get it, you handle it" width="100%">
</p>

<h1 align="center">dsh-execution-mode</h1>

<p align="center"><b>Keep going, keep going... I don't get it. You handle it.</b><br>
Hand the work to the agent. Take your time back.</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <b>English</b> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.3.0-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%2F%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-97%20passed%20%2F%206%20skipped-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.8">Download</a> ·
  <a href="docs/technical.en.md">Technical docs</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="TEST-REPORT.md">Test report</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issues</a>
</p>

---

## v0.3.0

> Core position: **free tool choice, unified foreground authority.** Tools own concrete operations; Execution Mode owns global guidance, front/background decisions, foreground permission and cross-plugin coordination.

- Policy layer split into Tool Registry, Tool Guidance, Tool Adapters and Foreground Broker, reusing policy/store/activity/Gate/Guard/Lease/modeRevision/Prompt Section.
- New reversible Tool Guidance setting: native / unified (default) / concise. No edits to other plugins, global settings or private memory.
- Capability catalogue is generated from tools actually available in the session; Playwright Core and Puppeteer are never represented as invented DSH tools.
- Version-aware adapters read WCU quiet/fast/hyperv/browser/hidden-desktop and Copylee collab/efficient/quiet/background routes instead of guessing from tool names.
- Foreground permission can be single-call or a bounded task grant bound to mode revision, tools and expiry, separate from the real desktop resource lock.
- Automated checks: 97 passed, 6 skipped, 0 failed of 103. Real-client WCU/Copylee foreground UIA and end-to-end cross-plugin behavior were not verified; DSH/Host was not reloaded or restarted.

## v0.2.8

> 2026-12-07: Implemented and automated checks completed: 90 passed, 6 skipped, 0 failed. Real-client WCU UIA/foreground interaction was not verified; DSH/Host was not reloaded or restarted.

- Risks are `background` / `conditional` / `foreground` / `unknown`. Unknown MCP targets fail closed by tool/schema identity, without scanning arbitrary argument text; `app_call` is classified by target tool identity.
- WCU reads route settings for the current process PID/profile on each check. Nested PowerShell launches are inspected; `browser_evaluate` calls that may open windows or dialogs are classified as conditional.
- `conditional` / `unknown` are denied without a permission popup. Explicit approval applies to one concrete tool call only; pre-dispatch cancellation does not invoke the downstream body. `execution_mode` retains `status` only; `request_foreground` is removed.
- `tools/result` records the normalized final outcome. `actualChannel` is `unreported` unless explicitly supplied by a metadata field. Diagnostics omit window titles and collision-prone IDs; native app/page authorization remains separate.
- Existing mode names, UI buttons/styles, scene protection, autonomy and reporting are unchanged. See the [test report](TEST-REPORT.md); no real-client WCU UIA/foreground validation is claimed, and DSH/Host was not reloaded or restarted.

## Let's be honest

You know the type:

- 🖱️ You're mid-game and it yanks the mouse away to click a browser.
- 🧠 You ask for a one-line fix and get three rounds of requirements plus a design doc.
- 😴 You wake up and it's still asking "shall we proceed to the next phase?"
- 📦 You ask for a ZIP and get a build system.

`dsh-execution-mode` adds three knobs to DeepSeek Harness: **where it works, how much it asks, how much it talks.**

## Three buttons, three jobs

### 🖱️ Execution — you do your thing, it does its thing

Decides where the agent works, so it stops interrupting your computer.

| Mode | In plain English |
| --- | --- |
| Casual | Native DSH behaviour, no extra rules |
| Smart | Scene-first: ordinary work may use the foreground; games/video/meetings/presentations/screen sharing stay in the background |
| Foreground | Go straight to the screen when needed, no extra ask |
| Background first | Background by default; ask before any foreground step |
| Force background | Never take the foreground; skip and report what can't run |

Good for: downloading files while you game, tidying files during a meeting, running tests overnight. It won't suddenly throw a window in your face.

### How Smart decides

It asks "is now a bad time to interrupt?" instead of "how long since the last click?":

| Situation | Behaviour |
| --- | --- |
| Idle / unattended | Use the foreground directly when needed |
| Ordinary office, coding, browsing, chat | Allow necessary foreground work; no popup |
| Games (windowed too), video, meetings, presentations, screen sharing, custom apps | Silently stay in the background |
| Another managed session holds the foreground | Bounded wait, then background or retry later |
| Detection failed / unknown risk | Verify the channel, prefer a background alternative; no repeated popups |

- A "continue in background" or "skip" refusal is remembered for the task: different tools, parameters or subagents cannot bypass it. It resets at task end or when you switch execution mode.
- Settings cover normal-activity protection, silent-vs-ask for protected scenes, per-scene toggles, custom protected apps and the input-frequency window.

### 🧠 Autonomy — I don't get it, you figure it out

Decides how much it asks versus decides.

| Mode | In plain English |
| --- | --- |
| Native | Leaves DSH's question policy alone |
| Collaborative | Discuss real design choices; no process approvals |
| Your Call | Ordinary technical calls are its job; ask only when stuck |
| Autopilot | Unattended: plan, build, fix, skip non-critical blockers |

It is not "let the AI run wild": safety approvals, actions that need you personally, and serious irreversible risks still stop and ask.

### 💬 Reporting — narrate while working, or just deliver

| Mode | In plain English |
| --- | --- |
| Quiet | Heads down; report risks and the final result |
| Talkative | Brief updates at milestones, then keep going without waiting |

Coffee-and-progress → **Talkative**. Going to sleep → **Quiet**.

## The three axes stay out of each other's way

- Switching **autonomy** or **reporting** never revokes a foreground permit, cancels a running tool, or changes the execution mode.
- Switching **execution** does invalidate the old foreground permit by design, so a stale permit cannot keep allowing foreground actions.
- Subagents inherit all three live and cannot loosen them.
- With execution **Casual** and autonomy **Native**, those two axes inject no prompt; **reporting still adds a short section** (Quiet by default).

## 🧩 Good tools deserve good company

> Leave the professional work to professional tools. I just make sure they don't interrupt you.

`dsh-execution-mode` is not a new browser engine or a computer-use tool. It is a **lightweight execution-policy layer** on DSH: the tools do the work; this plugin decides whether a step may take your foreground, whether to ask first, and how much to narrate.

<p align="center">
  <a href="docs/ecosystem-light.png"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/ecosystem-dark.png">
    <img src="docs/ecosystem-light.png" alt="Tool ecosystem: DeepSeek Harness, the three Execution Mode axes, browser, computer-use, testing and shared-debugging tools" width="100%">
  </picture></a><br>
  <sub>Open the full image · light/dark follows your theme · the table below is the same information in text</sub>
</p>

### Everyone does their job

| Tool | What it is good at | Relationship to Execution Mode |
| --- | --- | --- |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | Plugin-based agent host; everything is a plugin | The platform; the three axes feed its prompt and tool lifecycle |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | Drive pages through structured accessibility snapshots | Page channel is background; `evaluate` focus/fullscreen and `run_code_unsafe` code are risk-classified |
| [Playwright](https://github.com/microsoft/playwright) | Testing and automation for Chromium / Firefox / WebKit | Script risk: headless by default is background; explicit headed is foreground |
| [Puppeteer](https://github.com/puppeteer/puppeteer) | Chrome / Firefox automation and screenshots | Same, based on the script's actual launch flags |
| [DoYourWeb](https://github.com/SheepofSheep/dsh-doyourweb) | Reference and control existing logged-in Chrome / Edge tabs, with annotations | `browser_*` page work is background; `app_*` is not attributed and is judged by its arguments |
| [Yu-tao-Li Computer Use](https://github.com/Yu-tao-Li/dsh-computer-use-win) | Windows UIA, hidden desktop, browser lane and VMs | v0.2.7 channel-level classification: strict background / may fall back / clearly foreground |
| [Copylee Computer Use](https://github.com/copylee711/dsh-computer-use) | Background desktop, four work modes, on-screen annotation | `computer` / `computer_batch` are classified by arguments; `app_*` by semantics |
| [Native Shared Browser](https://github.com/Ruak/dsh-native-shared-browser) | One live right-sidebar page shared by the user and the agent | In-page work is background; its shared-session authorization is untouched |

### Compatibility, stated plainly

| Layer | Status |
| --- | --- |
| Tool risk classification | Implemented for all tools above; Yu-tao-Li is split by its real v0.6.6 / v0.6.7 channels |
| Prompt-level tool routing | Written into the execution prompt (task suitability, connection state, actual permissions) |
| Source / simulated tests | 91 tests (90 passed + 1 skipped); Yu-tao-Li also has v0.6.6 / v0.6.7 compatibility cases |
| Windows real-device validation | DSH itself is running; Yu-tao-Li version/schema was read-only verified; no real UIA / PostMessage run this round |

- Every tool is **optional**, not a dependency. The plugin works with none of them installed.
- Execution Mode never bypasses a tool's own approvals: browser connections, file uploads, page sign-in, Copylee's annotation confirmation and Yu-tao-Li's page/file authorization remain theirs.
- This is not an official partnership or a native integration; it is policy collaboration between community tools.

### Thank you

Thanks to the authors and contributors of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), [Playwright](https://github.com/microsoft/playwright), [Puppeteer](https://github.com/puppeteer/puppeteer), [Playwright MCP](https://github.com/microsoft/playwright-mcp), [DoYourWeb](https://github.com/SheepofSheep/dsh-doyourweb), [Yu-tao-Li](https://github.com/Yu-tao-Li/dsh-computer-use-win), [Copylee](https://github.com/copylee711/dsh-computer-use) and [Native Shared Browser](https://github.com/Ruak/dsh-native-shared-browser). Without you, this plugin would only be managing air. (｡･ω･｡)ﾉ

## Using it

<p align="center">
  <img src="docs/screenshot.png" alt="Three buttons left of the composer and the execution menu" width="820">
</p>

<p align="center"><sub>UI preview rendered locally from the plugin's real styles; not a desktop screenshot.</sub></p>

1. Pick a combination with the three buttons left of the composer.
2. Give it the task. No design/plan/implementation approval first.
3. Change your mind anytime: autonomy/reporting apply at the next prompt assembly; execution at the next tool call.

## Install

Requires **DeepSeek Harness Desktop 0.2.2-rc.5 or newer** (0.2.3 dev builds work) and **Windows 10/11**.

1. Download `dsh-execution-mode-0.2.7.tgz` from the [Release](https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.7) and extract it.
2. Settings → Plugins → Add plugin, then pick the extracted folder.
3. Create a session; the three buttons appear left of the composer.

No DSH restart: toggle the plugin row off and on; refresh the page if the client JS hasn't hot-updated.

## Boundaries (the important part)

- **Not a sandbox**: it only intercepts recognizable managed tools and GUI scripts with clear evidence. Any program can still drive the desktop directly.
- **Force background** rejects recognizable foreground/GUI calls, but cannot make every third-party tool behave.
- **Autonomy** (including Autopilot) never bypasses safety approvals or fakes your consent.
- No screenshots, keystrokes or window titles; diagnostics are metadata only.
- User confirmation needs DSH's question UI; without it the plugin fails closed.
- Smart scene detection uses the foreground window, media sessions and camera/microphone use; it cannot recognise every game or sharing method and falls back to unknown/conservative handling.
- Supports DSH `0.2.2-rc.5` through `0.2.3`; `0.3` is untested.

## More

- **Technical details** (three axes, modeRevision, guard, RPC, risk classes, activity): [docs/technical.en.md](docs/technical.en.md)
- **Changelog**: [CHANGELOG.md](CHANGELOG.md)
- **Test report**: [TEST-REPORT.md](TEST-REPORT.md)
- **Issues**: [GitHub Issues](https://github.com/Namiyau/dsh-execution-mode/issues)
- **License**: MIT

<p align="center"><sub>Keep going, keep going... (￣▽￣)~*</sub></p>
