# dsh-execution-mode — Technical Notes

> v0.3.0 is implemented and automated checks are complete. The numbered sections that follow are historical. See the [README](../README.en.md) for the user-facing introduction.

## v0.3.0: unified execution policy

- Modules: `lib/registry.js` (Tool Registry), `lib/guidance.js` (Tool Guidance), `lib/adapters.js` (Tool Adapters), `lib/broker.js` (Foreground Broker). The Host still owns `tools/pre-execute` / `tools/execute` / `tools/result`, Lease, Mutex, modeRevision and Prompt Section.
- The capability catalogue reflects tools actually visible in the session, distinguishing available, installed-disabled, enabled-unconnected, lazy, CLI/library and unknown. Playwright Core and Puppeteer are not DSH tools.
- Guidance strategies are `native` / `unified` (default) / `concise`. Unified guidance uses official sections plus the assemble waterfall, narrowing only the WCU 0.6.x `Browser-first policy` sentence; native sections stay intact and return on switch or unload.
- Adapters read WCU quiet/fast/hyperv/browser/hidden-desktop and Copylee collab/efficient/quiet/background routes instead of inferring foreground from tool names.
- Broker supports single-call and bounded task grants. Task grants bind revision, tools and expiry, remain separate from the real desktop resource lock, and end on task completion, cancellation or mode change.
- Automated checks: 97 passed, 6 skipped, 0 failed of 103. Real-client UIA and cross-plugin end-to-end behavior were not verified. See the [compatibility report](COMPATIBILITY.md).

## v0.2.8: risk, authorization and outcomes

| Risk | Meaning | Gate |
| --- | --- | --- |
| `background` | Strict background; no fallback to the real foreground | Handle as a background call |
| `conditional` | May fall back to the foreground because of tool/work-mode behavior (for example, quiet fallback) | Deny without a permission popup |
| `foreground` | Clear foreground impact | Apply the existing execution-mode and permission rules |
| `unknown` | Target or channel cannot be reliably identified | Fail closed: deny without a permission popup |

- Classify MCP targets by tool/schema identity; unknown targets fail closed. Do not scan arbitrary argument strings to infer risk.
- Classify `app_call` by the target MCP/CLI tool identity, not free-form `arguments`.
- WCU reads route settings for the current process PID/profile on each check. Strict-background calls and calls that may fall back under quiet mode map to `background` and `conditional`, respectively. Inspect nested PowerShell launch arguments; classify `browser_evaluate` code that may open windows/dialogs as `conditional`.
- Explicit user approval covers one concrete tool call only; it does not extend to other calls. Pre-dispatch cancellation uses the Host canonical cancellation path and does not enter the downstream body. `execution_mode` retains `status` only; `request_foreground` is removed.
- `tools/result` records the normalized final outcome. Set `actualChannel` only when a metadata field explicitly supplies it; otherwise record `unreported`. Diagnostics omit window titles and collision-prone IDs.
- Native app/page authorization remains with the corresponding tool. Existing mode names, UI buttons/styles, scene protection, autonomy and reporting remain unchanged.
- Automated tests: 90 passed, 6 skipped, 0 failed (96 total). Real-client WCU UIA/foreground interaction was not verified; DSH/Host was not reloaded or restarted.

## 1. Architecture

An independent DSH bundle with zero runtime dependencies:

```text
index.js       Host: three prompt sections, gate, guard, leases/mutex, RPC, activity
client.js      Client: three composer buttons + settings section
lib/policy.js  Pure policy: modes, prompts, activity, tool risk, scenes
lib/activity.js PowerShell probe, 10s history window, agent input mask
lib/store.js   Atomic persistence: settings, per-session three axes, diagnostics
scripts/activity.ps1  Native Windows activity sampling
```

The Host imports no `@deepseek-ai/*`, so a locally linked install loads without workspace resolution.

## 2. Three independent axes

| Axis | Session field | Prompt section | order |
| --- | --- | --- | --- |
| Execution | `mode` | `dsh-execution-mode` | 2990 |
| Autonomy | `autonomy` | `dsh-execution-mode-autonomy` | 2991 |
| Reporting | `reporting` | `dsh-execution-mode-reporting` | 2992 |

- Each section reads only its own axis. Switching one axis never rewrites the other two prompts.
- `casual` execution and `native` autonomy return an empty section; both reporting modes return a short section (`quiet` by default).
- So "Casual + Native" means those two axes inject nothing — not that the whole plugin adds no prompt.

## 2.1 Scene-first Smart mode (v0.2.6)

Smart mode asks "is now a bad time to interrupt?" before granting the foreground:

| Condition | Decision |
| --- | --- |
| Protected scene (game/video/meeting/presentation/share/custom) | Silently deny foreground and suggest background; ask only when configured; Autopilot always silent |
| Unknown tool risk | Deny with guidance to verify the channel or use a background alternative; no popup |
| Detection unavailable | Deny with guidance to skip non-critical work; no popup |
| System idle | Allow with an automatic grant |
| Ordinary office/coding/browsing/chat | Allow; sustained input does not trigger a popup |
| Normal activity + smartNormalPolicy=protect | Silent protection (or ask) |
| Another session occupies the foreground | Bounded wait, then deny and suggest background |

- Refusals are stored per root task in taskDenials and cover different tools, arguments and subagents; turn/end or an execution-mode switch clears them.
- Before dispatch, the task denial, mode, occupancy and scene are checked again.
- Scene evidence: foreground window/process/class/fullscreen/cover ratio, media playback, camera/microphone use, meeting/share titles, custom protected apps. A process name alone never creates a protected scene.

## 3. Session state and inheritance

- Session entry: `{ mode, source, autonomy, autonomySource, reporting, reportingSource }`.
- Sources: `user`, `inherit` (follow parent), `migrate` (older version).
- Subagents (`header.delegationDepth > 0`) resolve live through the parent chain and ignore their own old override; a fork (depth 0) snapshots the parent and then stays independent.
- Migrations:
  - v0.1.2 string sessions → `mode + user`;
  - v0.1.6 → derive autonomy from the old mode (casual→native, smart/background-first→your-call, foreground→collaborative, force-background→autopilot);
  - v0.2.0 → add `reporting: quiet` (`migrate`).
- New installs default to `casual + your-call + quiet`; `settingsVersion` 4.

## 4. modeRevision

- Each session has a revision token; a subagent's token composes its parent chain.
- A real **execution** switch bumps the revision and invalidates open confirmations, queued operations, temporary foreground permits and allowed-but-not-dispatched calls; in-flight foreground calls get a cooperative `AbortSignal`.
- An execution-mode switch also clears task denials and pending reservations.
- **Autonomy / reporting** switches do not bump the revision, revoke permits or cancel tools; they apply at the next prompt assembly.
- Re-selecting the current mode does not bump; changing the default invalidates only affected sessions.

## 5. Foreground permits, mutex and guard

- Permit kinds: `auto` (Smart) and `explicit` (user-approved).
- `auto` is revoked at `active/high` activity; `explicit` is not repeatedly revoked while the user stays active.
- Permits bind to session, task and modeRevision; `turn/end`, `agent/error`, disposal, execution-mode switch and TTL expire them.
- Authorization and occupancy are separate: `foregroundOccupancy` is held only from `tools/execute` to the result, while `foregroundReservations` is a 15-second pre-dispatch reservation that logs `allowed-not-dispatched` if unused.
- Waiting for a user answer never holds the global decision mutex; a lease expiry during a running foreground action extends the permit instead of aborting it.
- Cross-session decision mutex + per-session lease + same-session serialization.
- `ctx.tools.guard` rejects foreground/unknown risk synchronously in force-background; it fails closed on errors.
- `tools/pre-execute` makes the full decision and asks; `tools/execute` handles cooperative cancellation and stale checks.
- **Not a sandbox**: only recognizable managed tools and GUI scripts with clear evidence are intercepted.

## 6. Tool risk classification

Classified from real parameters and target semantics, not names alone:

- Copylee: capture/wait background; click/type/key/scroll foreground; `app_type` with UIA element background, `mode:keys`/coordinates foreground.
- `app_call`: read-only/`--help` background; GUI target foreground; unclear unknown.
- wincu:
  - `browserTab` + page coordinates/elements = browser lane, background;
  - `x/y` without `browserTab` (or `"desktop"`) = real desktop pointer, foreground;
  - `launch_app` `desktop:"background"` background, `current`/omitted foreground;
  - `invoke` default `fallbackClick:true` unknown, `false` background;
  - `set_value` desktop target unknown (focus-and-type fallback), page element background;
  - `type_text` `background` background, `sendinput` foreground, `auto`/`clipboard` desktop unknown;
  - `click` `dispatch:'background'` desktop unknown (may retry foreground);
  - `double_click` with elementId only unknown.
- Playwright: page operations background; `browser_run_code_unsafe` by headed/launch/focus evidence; unreadable code unknown.
- Unknown MCP: no desktop params and no browser/page/tab semantics background; desktop params, desktop verbs (window/activate/focus/desktop/mouse/…) or browser/page/tab names unknown; read-only prefixes (list/get/…) stay background.
- Scripts: `git/npm/node/tsc/python` background; explicit headed/visible GUI foreground; Playwright/Puppeteer headless by default.

## 6.1 Yu-tao-Li computer-use compatibility (v0.2.7)

Loaded locally: `dsh-computer-use-win 0.6.6`, `settings.json` with `desktopTarget: quiet`, `browserFirst: true`. The reviewed 0.6.7 (`7a7ea4c`) differs only in browser library targets and data paths; execution semantics are the same.

| Channel | Evidence | Risk |
| --- | --- | --- |
| Strict background | click/double_click + dispatch:background, keypress + background, type_text + method:background, set_value + fallbackType:false, invoke + fallbackClick:false or action=expand/collapse/scroll_into_view, close_window/move_window, launch_app + desktop:background | background |
| Page lane | browserTab (not desktop), t...:digits, t...:address, new-tab, b...:new-tab, b...:connect, b...:library-* | background |
| Hidden desktop/VM | launch_app desktop:background; desktopTarget=hyperv | background |
| May fall back | default element click, element scroll, type_text auto, default invoke, default set_value, launch_app without desktop | foreground (fallback possible) |
| Clearly foreground | coordinate click, default double-click, default keypress, type_text clipboard/sendinput, focus/move/drag/activate_window, activate:true, focusMode:main, fast-mode input actions | foreground |

- `wincu.js` reads the temp control `settings.json` (15s cache) and the profile package.json (60s cache) to get version, desktopTarget, workMode and browserFirst; on failure it reports `available:false` and falls back to argument semantics.
- `fast`: Yu-tao-Li adds activate:true to input actions, so strict background arguments become foreground. `hyperv`: work happens in the guest and is background.
- Batch merges the top-level target with each steps[].arguments before classifying; page elements inside a desktop batch are unknown; only all-background batches pass.
- No window-ownership cache and no stale handle trust. Hidden-desktop UIA/window messages work as strict background; real input is not auto-upgraded.
- Diagnostics record channel (browser/desktop/hidden/vm/workflow), fallback (none/possible/unknown) and the wincu work mode; the confirmation shows channel, fallback risk and source.

### 6.2 Tool ecosystem compatibility matrix (v0.2.7)

| Tool | Risk classification (code) | Prompt routing hint | Source / simulated tests | Windows real-device validation |
| --- | --- | --- | --- | --- |
| DeepSeek Harness | Platform itself; not classified | Platform | Running | Current Host is running |
| Playwright MCP | Implemented: page channel background; evaluate focus/fullscreen and run_code_unsafe code risk-classified | Covered | Covered (policy cases) | Not run this round |
| Playwright | Implemented: headless scripts background, explicit headed foreground | Covered | Covered (script cases) | Not run this round |
| Puppeteer | Implemented: same as above | Covered | Covered (script cases) | Not run this round |
| DoYourWeb | Implemented: browser_* page background; browser_act GUI detection; app_* safety net | Covered | Covered (browser_* cases) | Not run this round |
| Yu-tao-Li Computer Use | Implemented: v0.2.7 channel-level (strict background / may fall back / clearly foreground) | Covered | Covered (0.6.6/0.6.7 cases + installed catalog) | Read-only version/schema check; no UIA/PostMessage run |
| Copylee Computer Use | Implemented: computer / computer_batch by arguments; app_* by semantics | Covered | Covered (Copylee cases) | Not run this round |
| Native Shared Browser | Implemented: browser-lane page background | Covered | Covered (browser-lane case) | Not run this round |

- Risk classification is a code-level constraint; prompt routing is only a suggestion and does not guarantee a tool is used.
- Every tool is optional, not a dependency; the plugin works without any of them.
- The real-device column distinguishes "schema read-only verified" from "real action executed"; no real UIA/PostMessage/browser integration was run this round.
- Native approvals are never bypassed: browser connections, file uploads, page sign-in, annotation confirmation and page/file authorization stay with each tool. No official partnership or native integration is claimed.
## 7. Activity model

- Five levels: `idle / light / active / high / unknown`.
- Default idle threshold 15s, combined with the input count in the last 10s.
- One occasional input is `light` and Smart allows the foreground; sustained input is `active`.
- Scenes need evidence: fullscreen + game process, meeting title, player, etc.; a process name alone is not high distraction.
- Agent-simulated input is separated with an idle baseline and mask; otherwise handled as `unknown`.
- While Smart sessions exist, metadata is sampled every 2–2.5s for the first decision's frequency evidence; no screenshots, keys or titles.
- The probe also reads media-session playback, camera/microphone use, window cover ratio and monitor count; media/device queries are cached briefly and failures set `mediaSupported:false`.
- Input tracking is per session: current-session simulated input, other-session simulated input and real user input are distinguished during the `tools/execute` lifecycle.

## 8. Local RPC

- Route: `/dsh-execution-mode/<endpoint>`, POST + `application/json`.
- Loopback only (127.0.0.1 / ::1 / ::ffff:127.0.0.1).
- Browser requests require an `Origin` matching `Host`; cross-site gets 403. Non-browser clients without Origin are allowed on loopback.
- `set-mode` / `set-autonomy` / `set-reporting` require a live session (`unknown-session` otherwise); sessionId is capped at 200.
- Endpoints: `state`, `set-mode`, `set-autonomy`, `set-reporting`, `settings`, `save-settings`, `diagnostics`, `clear-log`.
- Anonymous routing is for the local UI only and carries no secrets; it is not a public API.

## 9. Client

- Three registrations in `conversation.input.left`: `execution-mode` (40), `execution-autonomy` (41), `execution-reporting` (42).
- Execution/autonomy use a dropdown; reporting is an icon button toggled by one click.
- `state` requests are sequence-guarded: only the newest response may update the UI.
- A failed settings write reverts to the Host-confirmed value and shows the error code.
- Styles use only `--dsw-alias-*` / `--dsw-static-*` theme variables, light/dark safe.

## 10. Resources and persistence

- State file: `DSH_HOME/plugin-data/dsh-execution-mode/state.json`, 800ms debounce + atomic write (tmp + rename).
- Diagnostics are newest-first and bounded by `logSize`; only session short id, tool, evidence, activity/scene and decision are stored.
- The history sampler runs only while Smart sessions exist; unload clears the probe, sampler, permits and listeners.
- No scheduled LLM requests, extra agents or message-generation system.

## 11. Tests

- `node --test --test-force-exit test/`: 91 tests (90 passed + 1 semver range check skipped locally).
- Covers 40 combinations, independent switching, subagent inheritance, migration, tool risk, RPC boundaries, the three-button UI, task denials, scene decisions, reservations/occupancy, diagnostics correlation, Windows probe fields and concurrent sampling; plus Yu-tao-Li 0.6.6/0.6.7 compatibility (strict background, auto-upgrade, browser ids, fast/hyperv, batch, installed catalog comparison).
- Behaviour check: the same multi-step task produced 1 progress message in Quiet and 5 in Talkative; see [TEST-REPORT](../TEST-REPORT.md).

## 12. Known limits

- Tools that ignore `AbortSignal` cannot be force-killed; the plugin stops later foreground dispatch and releases the permit.
- Arbitrary scripts/processes driving the desktop directly cannot be fully confined.
- Talkative "visible messages" depend on the model emitting assistant messages between tool calls; the plugin never fakes messages or hides tool logs.
- Existing sessions may keep old prompt text; new sections apply at the next assembly.
