<p align="center">
  <img src="docs/banner.en.png" alt="dsh-execution-mode: work where it belongs, ask less and ship more" width="100%">
</p>

<h1 align="center">dsh-execution-mode · Execution &amp; Autonomy Control</h1>

<p align="center"><b>Execution &amp; Autonomy Control for DeepSeek Harness</b><br>
Work where it belongs. Ask less. Ship more.</p>

<p align="center"><sub>Five execution modes decide where to work; four autonomy modes decide how proactive to be — two independent buttons.</sub></p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <b>English</b> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.2.5-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%E2%80%93%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-77%2F77-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.5">Download</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/blob/main/TEST-REPORT.md">Test report</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/blob/main/CHANGELOG.md">Changelog</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issues</a>
</p>

---

## Why this exists

Once an agent starts using browser or desktop tools, it tends to fall into one of two traps: **background mode gets stuck**, or **foreground actions steal the mouse and keyboard**. Worse, after switching back to background, old confirmation dialogs, queued operations and temporary grants can still be valid.

`dsh-execution-mode` turns "background / foreground" into a mode selector next to the composer and decides using **the latest user activity, the task's real foreground need and the current mode**:

- **Switch while the agent is still working**: no need to end the task; the next tool call follows the new mode.
- **Stale grants cannot come back**: `modeRevision` invalidates old confirmations, queued decisions and temporary grants together.
- **Subagents cannot loosen the constraint**: they inherit the parent's mode live.
- **An occasional mouse move does not block the foreground**: a 15-second threshold plus the last 10 seconds of input frequency, not one input event.

## Highlights

| | Capability | What it does |
| :---: | --- | --- |
| ⚡ | **Live in-session switching** | Switch while thinking, coding, testing or calling tools; the next tool call uses the latest mode |
| 🔒 | **modeRevision** | Invalidates old confirmations, queued decisions, temporary grants and allowed-but-not-dispatched calls; in-flight foreground calls get a cooperative cancellation signal |
| 🧠 | **Smart mode** | Idle / light activity uses the foreground directly; sustained activity, high distraction or unknown state re-evaluates background first and asks only when necessary |
| 🛡️ | **Five modes** | Casual / Smart / Foreground / Background first / Force background, persisted per session |
| 🧭 | **Task-suitability routing** | New tabs, existing tabs, project tests, Windows background and foreground collaboration each pick the better tool |
| 👥 | **Strict subagent inheritance** | Sessions with depth > 0 follow the parent live; a parent switch revokes child grants; forks stay independent |
| 🪟 | **Windows activity awareness** | Idle / light / active / high / unknown; no screenshots, keystrokes or window titles |
| 🧪 | **Reproducible tests** | 77 regression tests, including React/jsdom interaction tests; real DSH schema and packaged-apply checks |

## Five modes

| Mode | Behavior | Best for |
| :---: | --- | --- |
| ⚪ **Casual** | Native DSH behavior: no prompt section, no tool declaration, no activity sampling, no restrictions | Default; no extra governance needed |
| 🔵 **Smart** | Background when possible; idle / light activity may use the foreground; sustained activity, high distraction or unknown state re-evaluates background first and asks only if needed | Most browser acceptance and desktop work |
| 🟠 **Foreground** | Foreground when genuinely needed, without asking; background when not needed | Tasks that clearly need the screen or a native dialog |
| 🟢 **Background first** | Background as much as possible; ask before any foreground action regardless of activity | Keep interruptions low, but allow necessary confirmations |
| 🔴 **Force background** | No foreground, focus theft or real mouse/keyboard; reject unconfirmable foreground / GUI scripts | Long background jobs, unattended runs |

> Modes are stored per session; a new session snapshots the default mode when the agent is created. Subagents (depth > 0) always follow the parent live; forks are independent.

## Live switching and modeRevision

You do not need to end the current task. After a switch:

1. The Host bumps the session's `modeRevision`; the next `tools/pre-execute` reads the latest mode.
2. The dynamic prompt section updates at its next assembly; an already assembled prompt in the current step does not change mid-step.
3. Open confirmation requests are cancelled and re-checked against the revision after an answer; an old dialog cannot grant permission even if answered.
4. Queued confirmations / decisions check the revision when they get execution time; stale ones are denied and the agent is told to retry under the latest mode.
5. Temporary grants are bound to the revision; allowed-but-not-dispatched calls are re-checked in `tools/execute`; in-flight foreground calls receive a cooperative `AbortSignal`.

```text
mode switch
   │  revision 12 → 13
   ├─ open confirmation     → aborted
   ├─ queued asks/decisions → invalidated
   ├─ temporary grant       → revoked
   ├─ allowed, not dispatched → stale → abort
   └─ in-flight foreground  → cooperative abort
```

The button gives compact feedback: `…` waiting for the current action to finish, `✓` applied, `!` failed and reverted to the Host-confirmed value. Tools that ignore cancellation are not force-killed; the plugin only stops further foreground dispatch and releases the grant.

## Three independent axes (v0.2.5)

Three buttons sit left of the composer and control independent dimensions:

| Button | Decides | Options |
| --- | --- | --- |
| Execution | where to work | Casual / Smart / Foreground / Background first / Force background |
| Autonomy | how proactive | Native / Collaborative / Your Call / Autopilot |
| Reporting | how much narration | Quiet / Talkative |

- The buttons store, switch and inherit independently. Switching any button never revokes a foreground permit, cancels a running tool or changes the other two axes.
- **Casual + Native** is the only fully transparent combination; every other combination injects at least one prompt section.
- New users default to **Casual + Your Call**; existing profiles derive autonomy from their old execution mode to preserve behaviour.

### The four autonomy modes

| Mode | Behaviour |
| --- | --- |
| Native | No autonomy prompt; DSH question policy untouched |
| Collaborative | Valuable requirement discussion and important design preferences; no process approvals |
| Your Call | Ordinary technical decisions made autonomously; ask only when truly necessary |
| Autopilot | Unattended: push forward autonomously; skip non-critical blockers and continue |

### Shared by every non-native autonomy mode

- Simple tasks run directly, without a design, plan or item-by-item review flow.
- Complex tasks are designed, planned and implemented autonomously, without per-item approval.
- Never ask "approve the design / plan / start / next phase", and never wrap those as options.
- Ordinary technical decisions are made independently; errors are diagnosed, fixed and worked around.
- Non-critical uncertainty is resolved with a reasonable assumption; a blocked part is skipped while other work continues.
- Ask only when necessary information is missing, human authorization is required, a major irreversible risk exists, or work truly cannot continue.
- An explicit "discuss first / do not implement yet / wait for me" is always honoured.
- DSH safety approvals are never bypassed and consent is never faked; `ask_user_question` stays available and is simply used less.

### Complexity adaptation and anti-over-engineering

- Simple tasks (ZIP packaging, file organisation, a one-line code change, a single command) are completed directly: no design doc, implementation plan, spec or extra tooling.
- Only complex tasks are decomposed, planned and implemented.
- Reuse existing code, scripts, dependencies and mature tools; never build a framework for a one-off task.
- Do not expand scope or add abstractions, configuration layers, compatibility layers or test matrices the user did not ask for.
- Verification strength matches task risk; actual delivery comes first.
- Higher autonomy means more independent decisions, simplicity, continuity and real results — never lower quality, safety or authorization requirements.

### The two reporting modes

| Mode | Behaviour |
| --- | --- |
| Quiet (default) | Fewer process messages; only important risks, real blockers, required authorization and final delivery |
| Talkative | Brief goal at the start; updates at milestones, findings, fixes, tests and acceptance; continue right after |

- The third button is icon-only, toggles in one click, and shows the current mode plus the switch hint on hover; it does not take permanent text width.
- Reporting only changes narration: tool logs, safety approvals and necessary errors are never hidden, and internal reasoning is not presented as progress.
- Switching reporting never revokes a foreground permit, bumps the execution revision or cancels a running tool; it applies at the next prompt assembly.

> Foreground confirmation is about real screen/keyboard use, **not** design or plan approval.

## How Smart mode decides

Five activity levels. The default idle threshold is **15 seconds**, combined with the input count in the last **10 seconds**:

| Level | Typical situation | Smart mode |
| :---: | --- | --- |
| 🟢 **Idle** | No input in the last 15s | Allow the foreground directly |
| 🔵 **Light** | An occasional mouse move / scroll / viewing output | Allow the foreground directly |
| 🟠 **Active** | Multiple inputs or sustained operation in the last 10s | Re-evaluate background alternatives first |
| 🔴 **High** | Full-screen game / video / meeting / presentation, or a custom protected app | Re-evaluate background; ask when foreground is needed |
| ⚪ **Unknown** | The probe cannot obtain a sample | Conservative handling; ask when necessary |

Scene detection needs corroborating evidence; a process name alone (Steam, Feishu, Teams, `javaw`) is not enough. Automatic grants are revoked when the user becomes sustained-active; **explicit user grants** are not repeatedly revoked just because the user is still active.

## Tool routing

The plugin does not hard-bind one plugin; it routes by task suitability, connection state and actual permission:

| Task | Preferred | Notes |
| --- | --- | --- |
| New tabs, regular pages, front/back acceptance | **Playwright Extension** | Honors existing tokens and Background connection settings |
| Taking over existing tabs | **DoYourWeb** | Preferred for existing tabs; Playwright handles the case when DoYourWeb is unavailable or a new independent page is needed |
| Project tests, Three.js / WebGL, standalone headless | **Puppeteer / Playwright Core / CLI** | Headless by default; explicit headed mode is treated as foreground |
| Windows software in the background, fallback browser | **Yu-tao-Li (wincu)** | Not the first choice for every browser task; `browserTab` + page coordinates are the browser lane, desktop `x/y` is the real pointer |
| Foreground software, visual collaboration | **Copylee** | Foreground click / type / window visualization; `app_*` is not pinned to Copylee |
| Embedded preview and joint debugging | **Native Shared Browser** | Page / embedded channel stays in the background |

> DoYourWeb's app MCP/CLI (`app_*`) is judged by its actual target: read/query calls stay in the background, GUI actions follow the current mode; `app_*` is not pinned to Copylee. For Yu-tao-Li, `browserTab` + page coordinates / page elements are the browser lane; desktop `x/y` without `browserTab` (or with `browserTab:"desktop"`) is the real pointer; `launch_app` with `desktop:"background"` targets the hidden desktop.

The prompt states that when an existing skill or plugin preference (such as `chrome-playwright-preferred` or wincu `browserFirst`) conflicts with task suitability, task suitability and the current mode win. This repository does not modify those plugins or skills.

## Interface

<p align="center">
  <img src="docs/screenshot.png" alt="Execution mode menu: five modes, activity level and switch status" width="820">
</p>

<p align="center"><sub>UI preview rendered from the plugin's actual CSS, icons and copy; it avoids private conversation content. The real appearance follows the DSH theme.</sub></p>

- Left of the composer: mode icon + short label + activity dot + `▾`; each mode has its own color.
- Menu header: live activity (level, last input, 10-second input count, scene) + switch status.
- Settings → Execution mode: default mode, 15-second idle threshold, game / video / meeting / presentation protection, custom protected apps, grant length, single-foreground mutex, routing diagnostics.

## Install

### Requirements

- **DeepSeek Harness Desktop `0.2.2-rc.5` or newer** (both the stable 0.2.2 line and the 0.2.3 development line work; `engines.dsh` = `>=0.2.2-rc.5 <0.3.0`)
- **Windows 10 / 11**
- Windows activity sampling needs PowerShell 5.1+ / .NET; non-Windows systems do not start the probe.

> Since v0.1.5 the plugin supports both the stable DSH 0.2.2 line and the 0.2.3 development line. On `0.2.2-rc.5`, install this version directly; older builds (≤ v0.1.4) declare `^0.2.3-alpha.2` and are refused by the stable runtime.

### From the Release (recommended)

1. Open the [v0.2.5 Release](https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.5), download `dsh-execution-mode-0.2.5.tgz`, and extract it anywhere.
2. In DeepSeek Harness open **Settings → Plugins → Add plugin** and select the extracted directory.
3. Create a new session; the execution-mode button should appear left of the composer, and "Execution mode" should appear in Settings.

> No DSH process / Host restart is needed. If the client JS has not updated through HMR, refresh the page once.

### From source

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
```

Then choose the source directory in **Settings → Plugins → Add plugin**.

## Usage

1. Click the mode button left of the composer and choose a mode; **there is no need to end the current task**.
2. Opening the menu refreshes activity; while switching it shows `…`, then `✓` when applied; on failure it reverts and shows an error code.
3. A subagent session shows "inherits the parent" and its mode items are disabled; a parent switch takes effect immediately.
4. For fine control, open **Settings → Execution mode** to adjust the default mode, idle threshold, protected scenes and diagnostics.

## Compatibility

| Item | Notes |
| --- | --- |
| DSH | `>=0.2.2-rc.5 <0.3.0`; both the stable 0.2.2 line and the 0.2.3 development line work |
| OS | Windows 10 / 11 |
| Runtime dependencies | Zero runtime dependencies; the Host plugin does not import `@deepseek-ai/*` |
| Other plugins | Coexists with Yu-tao-Li, Copylee, DoYourWeb, Playwright and Native Shared Browser; uses its own id / order in the shared input slot |
| Skill preferences | Does not modify existing skills or plugins; the dynamic prompt resolves task-suitability conflicts |

> The compatibility conclusion comes from reading the official DSH `0.2.2-rc.5` package sources and types, a real `semver` evaluation and mock-context tests; it has not been installed on a real `0.2.2` client. No 0.2.2 code reads `dsh.client.immediately`; if unsupported, it only delays client bundle loading.

## Safety and boundaries

- **Not a system sandbox**: it only intercepts recognizable managed tools and GUI scripts with clear evidence; arbitrary processes operating the desktop cannot be fully confined.
- **Cooperative cancellation**: tools already running that ignore `AbortSignal` are not force-killed; the plugin only stops further foreground dispatch and releases the grant.
- **No screenshots, keystrokes or titles**: activity detection reads only foreground window metadata and input time; diagnostics never contain window titles, full commands, typed text or page content.
- **Loopback-only local RPC**: the settings / mode sync endpoint contains no sensitive data and does not rely on Cookie auth.
- **Heuristic classification**: script / GUI text matching can miss or over-match; Force background conservatively rejects unknown risks.
- **User confirmation needs the DSH question UI**: without an available question UI, Smart / Background first conservatively denies instead of silently allowing.

## Development and tests

```powershell
npm test
npm run probe
```

- 77 regression tests: `npm test`; UI cases need React 19 + jsdom via `DEM_RENDER_DIR` pointing at a temporary directory.
- Live activity sampling: `npm run probe`.
- Detailed cases and actual / simulated / unverified boundaries: [TEST-REPORT.md](TEST-REPORT.md).
- Version changes: [CHANGELOG.md](CHANGELOG.md).

<details>
<summary><b>Repository layout</b></summary>

```text
dsh-execution-mode/
├─ index.js              Host: prompt, gate, guard, modeRevision, grants/mutex, activity, RPC
├─ client.js             Client: composer selector + settings page
├─ lib/                  Pure policy, activity probe, persistence
├─ scripts/activity.ps1  Native Windows activity sampling
├─ locale/               Plugin page copy (zh / en)
├─ docs/                 Banners, UI preview, preview source
├─ test/                 77 regression tests and live sampling script
├─ CHANGELOG.md
└─ TEST-REPORT.md
```
</details>

## License

MIT License, see [LICENSE](LICENSE).

<p align="center"><sub>Made for DeepSeek Harness · <a href="https://github.com/Namiyau/dsh-execution-mode/releases">Releases</a> · <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issues</a></sub></p>
