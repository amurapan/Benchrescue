<div align="center">
  <a href="https://www.youtube.com/watch?v=YU5vFp2f0rw">
    <img src="docs/demo/revision/BenchRescue-cover.png" alt="BenchRescue — One chamber just failed. Can all eight tests still finish on time?" width="100%">
  </a>

  <h1>BenchRescue</h1>
  <p><strong>When a test chamber fails, see which Jira bookings must change, protect hard deadlines, and verify the revised schedule in each issue.</strong></p>

  <p>
    <a href="https://codegeist2026.devpost.com/"><img alt="Codegeist 2026" src="https://img.shields.io/badge/Codegeist_2026-Apps_for_Specialized_Industries-1d4ed8?style=flat-square"></a>
    <img alt="Atlassian Forge" src="https://img.shields.io/badge/Atlassian_Forge-Production_2.1.0-0052CC?style=flat-square&logo=atlassian&logoColor=white">
    <img alt="Runs on Atlassian" src="https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0F766E?style=flat-square">
    <img alt="Bonus Track" src="https://img.shields.io/badge/Bonus-Best_Agents_(Rovo)-5B21B6?style=flat-square">
    <img alt="Unit Tests" src="https://img.shields.io/badge/Unit_Tests-44_passed-15803d?style=flat-square">
    <img alt="Playwright E2E" src="https://img.shields.io/badge/Playwright_E2E-16_passed-15803d?style=flat-square">
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-React_19-3178C6?style=flat-square&logo=typescript&logoColor=white">
  </p>

  <p>
    <a href="https://www.youtube.com/watch?v=YU5vFp2f0rw"><strong>Watch 2:58 Demo (YouTube)</strong></a> ·
    <a href="https://benchrescue.vercel.app/install"><strong>Install &amp; Judge Guide</strong></a> ·
    <a href="https://benchrescue.vercel.app/"><strong>Live Browser Planner</strong></a> ·
    <a href="https://benchrescue.vercel.app/study"><strong>330-Case Study</strong></a> ·
    <a href="https://benchrescue.vercel.app/privacy"><strong>Privacy</strong></a>
  </p>
  <p>
    <sub>
      <a href="https://benchrescue.vercel.app/video?lang=ru">Видео с русскими субтитрами</a> ·
      <a href="https://benchrescue.vercel.app/study-ru">330 сценариев (RU)</a> ·
      <a href="docs/HACKATHONS_ALL_AUDIT_RU.md">Аудит по исследованию (RU)</a>
    </sub>
  </p>
</div>

---

## The Problem

At **09:00**, a battery validation lab loses **Thermal chamber A**. The battery test due at **10:00** needs a full hour. The only other eligible chamber (**Thermal chamber B**) is already booked for cold start at 09:00 and thermal drift at 10:00.

The coordinator has to answer three concrete questions immediately — before anyone moves hardware:
1. **Why won't a direct swap work?** (And which bookings collide?)
2. **Which bookings actually need to move** — only directly blocked work, dependent tests, or an unrelated booking on a healthy chamber?
3. **Can we prove and verify in Jira** what was approved and written?

**BenchRescue** repairs the existing schedule inside Jira with a Forge Custom UI, a **Test schedule** issue panel, a **Rovo agent** (`BenchRescue Coordinator`), and four shared **Atlassian MCP** (`rovo:mcp`) tools. In the supplied eight-test campaign, moving the battery test to Chamber B at 09:00 and cold start to 11:00 keeps **6 of 8 assignments unchanged**, keeps the dependent insulation test at 10:00, and meets all eight required deadlines.

> **Entry category:** **Apps for Specialized Industries** · **Bonus entry:** **Best Agents** (Rovo).  
> Atlassian MCP is included as a working product capability, not entered as a second bonus prize.

---

## Product Tour

| 1. Outage & Direct-Swap Conflict | 2. Compare Valid Recovery Plans |
| :---: | :---: |
| <img src="docs/screenshots/revision/02-conflict.png" alt="Outage planner showing Thermal chamber A offline and direct-swap collision on Chamber B" width="100%"> | <img src="docs/screenshots/revision/03-options.png" alt="Comparing Least disruption (2 changes) vs Earlier completion (4 changes)" width="100%"> |
| <sub>Thermal chamber A fails 09:00–12:00. <em>Can I just switch equipment?</em> flags the conflict on Chamber B and distinguishes downstream dependents from the collision.</sub> | <sub><em>Least disruption</em> changes 2 bookings (540 min total wait, optimal on grid). <em>Earlier completion</em> changes 4 (360 min total wait). Independent validation passes before approval.</sub> |

| 3. Explicit Human Approval | 4. Verified Jira Issue Panel |
| :---: | :---: |
| <img src="docs/screenshots/revision/05-review.png" alt="Review 2 changes modal with explicit approval checkbox before Apply to Jira" width="100%"> | <img src="docs/screenshots/revision/11-issue.png" alt="Jira Test schedule issue panel showing verified test assignment" width="100%"> |
| <sub>Exact before-and-after assignments and downtime. Standard Jira assignee, due date, and status remain untouched; only approved <code>benchrescue.schedule.v1</code> properties are written.</sub> | <sub>Read-back verification in the issue panel shows exact start/end time, timezone, equipment, operator, and expandable property JSON.</sub> |

<details>
<summary><strong>Rovo Agent Proposal Screenshot (<code>BenchRescue Coordinator</code>)</strong></summary>
<br>
<p align="center">
  <img src="docs/screenshots/revision/09-agent.png" alt="Rovo BenchRescue Coordinator proposal showing Proposal ID, impact summary, and exact local times" width="80%">
</p>
<p align="center"><sub>A second outage on the electrical bench (14 Dec, 10:00–11:00). Rovo computes the plan, separates directly blocked vs dependent vs changed tests, and saves a reviewable Proposal ID — with <strong>no tool to apply changes to Jira</strong>.</sub></p>
</details>

---

## Release & Verification Status

| Check | Status | Details |
|---|---|---|
| **Forge Production** | **Deployed `2.1.0`** | Commit `7d6cf8b` (matches `development 2.8.0`), major version `2`, **Runs on Atlassian** eligible, `forge lint`: **0 issues** |
| **Live Jira Preview (`prod 2.1.0`)** | **Verified** | Read-only check in Jira (`Guide → Preview without creating issues`): Chamber A returned `2 changes / 540 min / Optimal` & `4 changes / 360 min / Optimal` with no Apply button; Electrical `10:00–11:00` returned `INFEASIBLE` under `direct` and `2 changes / Optimal` under `all` |
| **Clean Separate Jira Site** | **Installed & Loaded** | Verified via signed distribution link on a separate free Jira Cloud site (`erehmikayo.atlassian.net`, status `Up-to-date`, `Apps → BenchRescue` loaded `Outage planner`) |
| **Public Demo & Guide** | **Live (no login)** | [Planner](https://benchrescue.vercel.app/) · [Install Guide](https://benchrescue.vercel.app/install) · [Privacy](https://benchrescue.vercel.app/privacy) · [330-Case Study](https://benchrescue.vercel.app/study) · [Video](https://www.youtube.com/watch?v=YU5vFp2f0rw) (2:58, public) |
| **Automated Tests** | **Passing** | `npm run build` (TypeScript + Vite), `npm test` (**44/44**, incl. 40 brute-force oracle cases), Playwright E2E (**16/16**), `npm run test:web -- https://benchrescue.vercel.app` |
| **Independent Study Check** | **990 / 990 Matched** | Separate Python subset enumeration verified all 990 feasibility/min-change decisions and all 930 complete plans |

> **Honest boundary:** All demo equipment, operators, Jira issues, and outage windows are **synthetic**. Clean-site verification used a separate free Jira Cloud account created by the owner. No real-world laboratory pilot, staff time savings, or financial ROI are claimed.

---

## Why a Second Booking Moves: 330-Case Outage Study

Using the same starting eight-test plan, we evaluated every **30-, 60-, 120-, and 180-minute** single outage on all three devices across two 8-hour shifts (30-minute starts) under three movement policies:

| Outcome across 330 outage windows | Count | Meaning |
|---|---:|---|
| No booking overlapped | **232** | Original schedule stays valid |
| Disrupted — **blocked tests only** sufficient | **72** / 98 | Narrowest change scope works |
| Disrupted — **blocked + dependent chain** sufficient | **72** / 98 | Moving downstream dependents alone adds 0 recoveries here |
| Disrupted — **all unlocked tests** required | **+18** (**90** / 98) | Must move an unrelated booking on a working bench |
| Infeasible in every policy | **8** / 98 | Hard deadlines cannot be met within the stated constraints |

Explore every window and launch the live browser calculator directly with that outage and policy from the **[interactive 330-case study](https://benchrescue.vercel.app/study)** ([CSV](docs/evidence/outage-study.csv) · [JSON](docs/evidence/outage-study.json) · [Python cross-check](docs/evidence/outage-cross-check.json)).

Reproduce locally:

```sh
npx tsx scripts/outage-study.ts
python3 scripts/check_outage_study.py
python3 scripts/build_study.py
```

These windows overlap on one synthetic fixture — they isolate the effect of movement scope, **not** field failure rates or customer savings.

---

## Architecture

```mermaid
flowchart LR
  UI["Forge Custom UI (React)"] --> Service["Planner Service"]
  Rovo["Rovo Agent (rovo:agent)"] --> Service
  MCP["Atlassian MCP (rovo:mcp)"] --> Service
  Service --> Core["Input Check & Branch-and-Bound Solver"]
  Core --> Validator["Independent Schedule Validator"]
  Service --> Jira["Jira REST Adapter (asUser)"]
  Service --> KVS["Forge KVS (config, proposals, leases, history)"]
  Jira --> Prop["benchrescue.schedule.v1 + Issue Panel"]
```

- `src/core/` — Platform-independent scheduling model, movement scopes, solver, explainer, and independent validator.
- `src/service/` — Access-sensitive reads, source fingerprinting, proposal lifecycle, serialized application, and preformatted timezone output for agents.
- `src/adapters/forge.ts` — Uses `api.asUser()` for **every** Jira call; never falls back to `asApp()`.
- `src/adapters/local.ts` — In-memory/browser sandbox adapter and deterministic fault-injection harness.
- `src/ui/` — Planner, timeline, trace moves, review/approval modal, data editor, activity history, and issue panel.

---

## Exact Write & Safety Semantics

- Writes only the app-owned Jira issue property **`benchrescue.schedule.v1`** (start, duration, equipment, operator). Standard Jira due dates, assignee, and workflow status are never rewritten.
- **Source fingerprint** includes issue summaries, `fields.updated`, schedule-property contents, and config version (because property edits may not bump `fields.updated`).
- Operations serialize via an atomic `FAIL_IF_EXISTS` KVS lease. Jira does not provide multi-issue transactions here: a partial failure stops remaining writes, records every outcome, and retry reads and resumes verified progress.
- **Rovo and MCP are read/prepare only:** `get-lab-schedule`, `simulate-bench-outage`, `prepare-bench-recovery`, and `explain-bench-recovery` have no apply capability. Applying requires explicit human confirmation in the Jira UI.
- Proposals have a **30-minute** application window (KVS expiry 24 h); history index expires after 90 days. Historical plans recheck permissions on all original issues.
- **Solver honesty:** `OPTIMAL` and `INFEASIBLE` apply only within the declared 30-minute start grid, 48-hour horizon, and constraints. `FEASIBLE` means a valid incumbent without a completed optimality proof. `TIMEOUT` without a plan does **not** mean infeasible.

---

## Quick Start

### 1. Try it in 30 seconds (no Jira required)
Open **[https://benchrescue.vercel.app/](https://benchrescue.vercel.app/)**, click **Find recovery options**, then **Trace moves → Next move**, and open **Review changes**.

### 2. Evaluate the real Forge app in Jira
Follow the **[Install & Judge Guide](https://benchrescue.vercel.app/install)** for the signed distribution link, the zero-write **`Guide → Preview without creating issues`** path, optional 8-issue sample creation (`benchrescue-sample`), Rovo prompt, and Atlassian MCP setup (`https://mcp.atlassian.com/forge/d7752a53-4037-4afe-820c-0c4e765cd4e7`). An optional agent workflow guide is in [docs/submission/benchrescue-mcp/SKILL.md](docs/submission/benchrescue-mcp/SKILL.md).

### 3. Run locally
Requires **Node `24.22.3`** (see `.nvmrc`) and npm. On NixOS, use the isolated toolchain flake (never `nix develop path:.` at the root):

```sh
nix develop path:./toolchain   # optional on non-NixOS systems with Node 24
npm ci
npm run dev                   # http://127.0.0.1:5187/ (local browser sandbox)
```

Verify everything:

```sh
npm run build        # TypeScript check + production UI bundle
npm test             # Core, 40-case brute-force oracle, service, scope & time tests
npm run test:e2e     # Playwright Chromium workflows, mobile viewport & axe checks
npm run benchmark    # Reproduce synthetic local solver measurements
npm run forge -- lint
```

Rebuild and verify the hosted static demo:

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm run build:web
npm run test:web
npm run test:web -- https://benchrescue.vercel.app
```

---

## Forge Deployment Notes

This repository is already registered to the author's BenchRescue app ID (`d7752a53-4037-4afe-820c-0c4e765cd4e7`). Do **not** run `forge register` for routine updates. To deploy your own fork, register a new Forge app on a dedicated development site and keep all credentials outside version control.

```sh
npm run build
npm run forge -- lint
npm run forge -- deploy --environment development --non-interactive
npm run forge -- install --environment development --site YOUR-SITE.atlassian.net --product Jira --confirm-scopes --non-interactive
```

See [Atlassian Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/) and [Atlassian MCP for Forge](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/).

---

## Scope & Current Limitations

- **Accepted model bounds:** up to **12 tests**, **8 equipment resources**, **8 operators**, and **48 hours** (2,880 minutes). Default live search budget: 1,200 ms / 200,000 nodes.
- Each test occupies one equipment resource and one operator throughout; include setup time in the duration.
- No physical bench control, safety certification, ERP/LIMS replacement, setup-transition matrix, split jobs, multi-capacity resources, automatic skill inference, or cross-project optimization.
- External MCP access requires site-admin enablement and per-user consent. Natural-language summaries from Rovo can occasionally mislabel exposure vs changed counts — always rely on the structured tool output and UI diff.
- No real-world customer deployment, pilot, or financial benefit is claimed.

---

## AI Disclosure, Credits & Licensing

- **AI-assisted work:** Development, test generation, code review, and editing were performed solo with AI assistance. All solver invariants, independent checks, Forge deployments, and evidence records were executed and verified against real tool outputs.
- **Demo narration & visuals:** Original chamber diagrams, captured real Jira screens (development environment, synthetic data), recorded external MCP responses (development tool suffixes visible), and English narration synthesized locally with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M).
- **Fonts:** IBM Plex Sans and IBM Plex Mono under the SIL Open Font License ([Sans](public/fonts/LICENSE-sans.txt) · [Mono](public/fonts/LICENSE-mono.txt)).
- **Code licensing:** Shared publicly for **Codegeist 2026** judging and evaluation; no open-source license has been selected yet (all rights reserved by the author pending license selection).
