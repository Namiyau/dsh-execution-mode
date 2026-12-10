# dsh-execution-mode v0.4.0 — Technical Notes

> Position: tools choose themselves; foreground belongs to the computer-use plugins. This plugin only owns autonomy, reporting, decisions and delivery. See the [README](../README.en.md).

## Modules

| File | Responsibility |
| --- | --- |
| `index.js` | Host lifecycle, two prompt sections, `decision_ledger` tool, RPC, no-progress observation |
| `lib/policy.js` | Autonomy/reporting definitions, settings, prompts, safety boundaries |
| `lib/store.js` | Atomic settings, session overrides, ledger and log persistence; v0.3.0 migration |
| `lib/decision.js` | Deterministic question/error classification, recommendation choice, no-progress counter |
| `lib/ledger.js` | Host-managed decision ledger and blockers |
| `lib/delivery.js` | Delivery report from ledger facts |
| `client.js` | Two composer buttons and settings/ledger view |

Removed: Windows activity probe, PowerShell helper, WCU/Copylee adapters, foreground broker/registry/guidance, tool risk classification, their timers, guards, settings and tests.

## Prompts

- `dsh-execution-mode` registers empty text with replacement/retirement to withdraw old execution-mode guidance; user history is not rewritten.
- Autonomy/reporting sections use official `systemPrompt.section()`. Native autonomy returns empty text, leaving DSH question policy untouched.
- Subagents inherit autonomy/reporting live; `autonomyRevision` invalidates stale decisions without cancelling ordinary tools.

## Decision boundary (verified against installed DSH 0.2.3)

- `ask_user_question` is a legacy blocking tool: `questions` with id/question/header/options/multi_select only; no timeout, recommended, default or source field. Answers are `{answers:[{id,selected,custom?}]}`.
- `askTimed`, `answer`, pending and late replies require opt-in `mode:'timed'`, not active here; pending never means a user choice.
- `user-questions/request` is a waterfall. Claiming an answer is indistinguishable from a human answer and can affect plan review and approval audit records.
- Therefore v0.4.0 never claims native question answers, forges messages or approvals, or offers a nonfunctional wait-time setting. Autonomous ordinary decisions are expressed through prompts plus `decision_ledger` with source `agent`.

## Ledger

States: decided, implemented, verified, unverified, superseded, revoked. Sources: agent, user, native-tool. Bounded and persisted in `plugin-data/dsh-execution-mode/state.json`. The `decision_ledger` tool supports record/update/list/report/blocker/resolve-blocker and grants no permissions.

## Recovery and delivery

`tools/result` observes error signatures only. Repeated identical failures create a blocker without cancelling tools or opening prompts. Delivery reports separate actual, simulated and unverified checks.

## Verification

13 automated tests passed. Real-client question flow, final assembled prompt and cross-task behavior were not verified; DSH/Host was not reloaded or restarted.
