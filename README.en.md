<p align="center">
  <img src="docs/banner.en.png" alt="dsh-execution-mode: Continue! Continue! You decide! Please deliver a finished version~" width="100%">
</p>

<h1 align="center">dsh-execution-mode</h1>

<p align="center"><b>Continue! Continue! You decide! Please deliver a finished version~</b><br>
Lightweight autonomy and reporting control for DeepSeek Harness.</p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.5.3-5b7cfa?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-32%20passed-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases">Download (latest released)</a> ·
  <a href="docs/technical.en.md">Technical notes</a> ·
  <a href="docs/COMPATIBILITY-MATRIX.md">Compatibility matrix</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="TEST-REPORT.md">Test report</a>
</p>

---

## Core position

### v0.5.0 compatibility audit

- Verified on DSH `0.3.0-rc.2`; `engines.dsh` is `>=0.3.0-rc.2 <0.4.0-0` (checked with npm semver for prerelease semantics). Unverified 0.2.x compatibility is no longer claimed.
- RPC uses DSH's official `ctx.connection.rpc.handle` / `rpc.call` channel: DSH performs Host/Origin verification and authentication; no anonymous HTTP route or raw fetch fallback; owner-only access.
- Ledger is scoped by task/session/agent; the model can only record `source:'agent'`. Native answers cannot be reliably observed externally, so no user-sourced records are fabricated.
- Failure counters are task-scoped; the 3rd identical failure creates a blocker; success resets progress.
- Settings affect prompts and recovery immediately; save distinguishes in-memory success from disk persistence.
- Diagnostics show verified Host/Client/RPC/prompt/tool/event/persistence evidence; unverified stays unverified.
- Installed DSH 0.3.0-rc.2 still exposes legacy `ask_user_question` (no `timeout`); timed/pending needs opt-in and is never fabricated.

**This plugin no longer manages how tools execute. It manages whether the agent needs user involvement, how it advances work autonomously, and when it reports.**

Yu-tao-Li, Copylee, DoYourWeb, Playwright and other tools already own their own foreground, input-protection and approval mechanisms. v0.4.0 exits tool execution management to avoid duplicated logic and plugin conflicts.

> Upgrade note: Smart, Background-first and Force-background protection are no longer provided by this plugin. Use the computer-use plugin's own settings. This plugin does not take over or modify other plugins, Skills, permissions or global configuration.

## Four autonomy modes

- **Native**: leave DSH question, approval and decision behavior untouched; reporting still works independently.
- **Collaborative**: discuss meaningful requirements and UX tradeoffs; handle ordinary implementation autonomously.
- **Your Call (default)**: decide technical choices, dependencies, task breakdown and repairs autonomously; ask only when genuinely necessary.
- **Autopilot**: unattended operation with autonomous decisions, reasonable assumptions, a decision ledger, active recovery, blocker bypass and final delivery.

## Two reporting modes

- **Quiet (default)**: focus on the work; record decisions, assumptions and repairs; report at the end. Risks and blockers are never hidden.
- **Talkative**: brief opening direction, milestone/decision/problem/repair/verification updates, then continue.

The two axes are independent: 8 combinations. The composer keeps only two buttons.

## Decisions and safety boundaries

Autopilot decides ordinary technical choices. It trusts only machine-readable recommendations that fit the task; otherwise it prefers simple, reversible, reusable and low-side-effect options.

User involvement remains for DSH security approvals, expanded permissions, passwords/codes/sign-in, purchases, irreversible changes, out-of-scope operations, explicit wait requests, and unknowable changes to core deliverables. Without a safe alternative, record a blocker and continue independent work.

DSH 0.3.0-rc.2 still exposes `ask_user_question` as a legacy blocking tool; timed/pending requires explicit opt-in and timeout is not consent. This plugin never fabricates user answers; it uses prompt layering plus the `decision_ledger` tool.

## Ledger and delivery

`decision_ledger` records important decisions with task/session/agent, question, options, choice, source, basis, assumptions, risk, reversibility, status and verification. Blockers are separate. States distinguish decided, implemented, verified, unverified, superseded and revoked. Ledger state persists through the plugin store.

Three identical no-progress failures create a blocker and a switch of approach by default; the limit is configurable 1–10 and resets with new evidence.

Delivery reports are built from ledger facts and real outcomes: completion, important decisions, repairs, assumptions, unfinished work/blockers and verification results. No invented counts or success claims.

## Upgrading from v0.3.0

Existing autonomy, reporting and defaults are preserved. A legacy session `mode` is only used to derive autonomy when no explicit value exists. The old prompt section is withdrawn through replacement/retirement without rewriting history. The previous state file is backed up as `state.v0.3.0.json`. Package ID, storage directory, RPC namespace and plugin identity are unchanged.

Verification: 32 automated tests passed. v0.5.3 adds the missing Host `webServer` injection required by RPC registration, fixing the plugin startup failure behind HTTP 405. After the official hot reload, the plugin is active and the RPC route has received client calls; DSH was not restarted or closed, and the current session mode was not changed. Real-client question flow, timed/pending and cross-client concurrency were not verified.
