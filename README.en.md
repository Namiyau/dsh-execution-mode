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
  <img alt="version" src="https://img.shields.io/badge/version-0.2.7-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%2F%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-90%20passed%20%2F%201%20skipped-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.7">Download</a> ·
  <a href="docs/technical.en.md">Technical docs</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="TEST-REPORT.md">Test report</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issues</a>
</p>

---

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

## Working with Yu-tao-Li's computer-use plugin

Yu-tao-Li's `dsh-computer-use-win` does the actual operating; Execution Mode only decides whether it may interrupt you. v0.2.7 classifies its real channels:

- `dispatch:"background"` click/double-click, single-character keypress, `method:"background"` typing, `fallbackType:false`, `fallbackClick:false`, and `invoke` expand/collapse/scroll-into-view: strict background, no popup.
- Browser pages (`t...:57`, `t...:address`, `new-tab`, `b...:library-*`): in-page work, no desktop pointer or keyboard.
- Hidden desktop (`desktop:"background"`) and isolated Hyper-V-style VMs: treated as background, away from this desktop.
- Default element clicks, element scroll, `type_text auto`, default `invoke`/`set_value`, and `launch_app` without a desktop: may fall back to the foreground internally and are still checked by the current execution mode. In `fast` work mode Yu-tao-Li activates windows itself, so those calls are foreground too.
- It never changes Yu-tao-Li's settings, browser connections, file uploads or its own approvals.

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
