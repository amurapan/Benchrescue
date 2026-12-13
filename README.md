# BenchRescue

Recover an industrial test schedule after equipment fails. Identify exposed work, compare valid recovery options, review exact changes, and verify the schedule written back to Jira.

Built for Codegeist 2026, **Apps for Specialized Industries**, with a Forge Custom UI, Jira issue panel, Rovo agent and `rovo:mcp` tools.

[Try the planner](https://benchrescue.vercel.app/) · [Watch the 2:58 demo](https://benchrescue.vercel.app/video) · [Compare 330 outages](https://benchrescue.vercel.app/study) · [Видео с переводом](https://benchrescue.vercel.app/video?lang=ru) · [Сценарии](https://benchrescue.vercel.app/study-ru)

[Russian audit against the hackathon playbook](docs/HACKATHONS_ALL_AUDIT_RU.md)

## Try one recovery

Open the planner and choose **Find recovery options**. Under **Least disruption**, choose **Trace moves** and then **Next move**. The battery keeps its 09:00 start on chamber B. Cold start moves to 11:00. Choose **Review changes** to see the two edits before approving them.

The public site runs the scheduling engine and validator in your tab with sample data. It has no Jira connection, login, or server-side storage. Reload to reset the lab. The video shows the installed Forge app on a Jira development site. Rovo, MCP and Jira write-back require the Forge installation.

## Run locally

Use Node **24.22.3** (see `.nvmrc`) and npm. On NixOS:

```sh
nix develop path:./toolchain
npm ci
npm run dev
```

On other systems, activate Node 24 and run the last two commands. Open **http://127.0.0.1:5187/**. The standalone page is an explicitly labeled local sandbox with synthetic data, persisted only in that browser. It runs the same solver, independent validator and application service as Forge, with local source/storage adapters.

```sh
npm run build       # Type check and production UI bundle
npm test            # Core, brute-force oracle, service and timezone checks
npm run test:e2e    # Chromium workflows, mobile viewport and axe checks
npm run benchmark  # Reproduce synthetic local measurements
npm run forge -- lint
```

Outside the Nix development shell, install Playwright's Chromium with `npx playwright install chromium`, or set `BENCHRESCUE_CHROMIUM` to a compatible executable. `.local/toolchain.json` is an ignored machine-specific fallback, not part of the distributable application.

The Nix flake is deliberately isolated under `toolchain/`: evaluating `path:.` at the application root would copy `node_modules` and build artifacts into the Nix store after each change.

## Reproduce the public site

From a clean checkout with Node 24, run the following commands.

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm run build:web
npm run test:web
npm run test:web -- https://benchrescue.vercel.app
```

The local check starts and shuts down a preview server. Both checks need Chromium with H.264 playback support. They test the approval flow, all links on both language versions of the outage study, two caption sets, chapter seeking and responsive layouts. The first command installs dependencies and the build writes only the selected static files to `dist-web/`.

The Vercel configuration uses clean URLs for `/video`, `/study` and `/study-ru`. Publish the static output with the response headers in [vercel.json](vercel.json). The hosted sample is independent of Forge deployments. For a single-file rehearsal without a server, use `node scripts/offline-demo.mjs` and open `docs/BenchRescue-offline.html`.

## What works

- Explicit equipment availability, downtime and optional calibration validity; operator shifts and time-limited qualifications.
- Non-preemptive tests with duration, ready time, compatible resources, prerequisites, required/target deadlines, and locks.
- Deterministic finite-domain branch-and-bound with two objective preferences and explicit search budgets.
- Independent validation, direct outage exposure, downstream dependency exposure, change comparisons and a two-day resource timeline.
- Form-based configuration, Jira issue selection, validated JSON import/export, synthetic first-run data and date/time conversion that rejects ambiguous DST times.
- Review before application, current-user Jira permissions, source fingerprint checks, serialized app writes, read-back verification, retryable partial failure and per-user history.
- Four shared Rovo/MCP tools: read schedule, simulate outage, prepare proposal, explain stored evidence. Agents cannot apply changes.

## Scope and proof

The model supports up to 12 tests, 8 equipment resources and 8 operators over at most 2,880 minutes. Default search budget: 1,200 ms / 200,000 nodes. The supplied fixture has eight tests, three equipment resources and two operators over two working days. Limits describe accepted input, **not a promise of optimal solutions for every combination**.

`OPTIMAL` and `INFEASIBLE` are claims within the declared start grid, horizon and constraints. `FEASIBLE` means a complete independently validated plan without a completed optimality proof. `TIMEOUT` without a plan does not mean infeasible. Target lateness is explicit and never silently substituted for a required deadline.

The optimizer is compared with exhaustive enumeration on 40 reproducible small problems. Synthetic local benchmarks measure planner behavior on the supplied fixtures. No customer savings or cloud latency are inferred. Automated accessibility checks are a useful test, not a certification.

## Forge installation

This checkout is already registered to the user's BenchRescue app. Do **not** run `forge register` again for routine updates: it creates another app identity.

```sh
npm run build
npm run forge -- lint
npm run forge -- deploy --environment development --non-interactive
npm run forge -- install --environment development --site YOUR-SITE.atlassian.net --product Jira --confirm-scopes --non-interactive
```

For an existing installation after a scope/module change, use `forge install --upgrade` with the same site/environment. After an ordinary code-only deployment, verify the installed app version before changing the installation unnecessarily. Credentials stay in the Forge CLI credential store or local environment; never put tokens into source, screenshots, logs or submission files.

For the code in this repository, the registered app ID is a public identifier. Deployment requires permission from its owner. For a separate fork use your own Forge app and a dedicated development site. Keep credentials outside version control. See [Atlassian Forge distribution](https://developer.atlassian.com/platform/forge/distribute-your-apps/) and [Atlassian MCP for Forge](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/).

## Architecture

```mermaid
flowchart LR
  UI[Forge Custom UI] --> Service[Planner service]
  Rovo[Rovo agent actions] --> Service
  MCP[Forge rovo:mcp tools] --> Service
  Service --> Model[Input validation and finite-domain search]
  Model --> Validator[Independent schedule validator]
  Service --> Jira[Jira asUser REST adapter]
  Service --> KVS[Forge KVS: config, proposals, locks, history]
  Jira --> Property[Jira schedule property and issue panel]
```

`src/core/` contains platform-independent scheduling logic. `src/service/` owns access-sensitive reads, proposals and application. `src/adapters/forge.ts` uses `api.asUser()` for every Jira call. `src/adapters/local.ts` supplies the browser sandbox and deterministic fault-injection tests. `src/index.ts` connects resolvers and agent actions to the same service. UI components live under `src/ui/`.

## Exact write behavior

Application writes the app-owned Jira issue property **`benchrescue.schedule.v1`** with the exact start, duration, equipment and operator. The **Test schedule** issue panel displays it. It does not rewrite Jira due dates, assignee fields or workflow status. This avoids treating date-only due dates as precise lab reservations or treating a sample operator name as a Jira account.

The source fingerprint includes issue summaries, update timestamps, schedule-property bodies and the stored configuration version. Properties are included because a property edit may not change `fields.updated`. App operations are serialized by an atomic `FAIL_IF_EXISTS` KVS lease. Jira does not provide a multi-issue transaction here: external changes can still race between the final read and a PUT. No distributed atomicity or automatic rollback is claimed. Failure stops the remaining writes and shows each operation. Retry reads and resumes verified progress.

On complete application, accepted outage windows and the final application record are committed together in KVS. A repeated completed request performs no source writes. Plans expire after 30 minutes; plan records expire after 24 hours. Historical records recheck permissions on their original issue keys, including tests removed from the current lab configuration.

## Current limitations

- No physical bench control, safety certification, ERP/LIMS replacement, setup-transition matrix, split jobs, multi-capacity resources, automatic skill inference or cross-project optimization.
- One operator and one equipment resource are occupied throughout each test. Include setup time in the supplied duration.
- Working windows and qualifications are explicit declarations. Optional calibration constraints are only checked when supplied.
- Changing the origin or duration of already applied work requires a new planning period/project in this version; changing assignments uses the recovery workflow.
- Sample creation is not a Jira-wide transaction. An interrupted creation requires checking the ledger and actual labeled issues before retrying uncertain operations.
- Source APIs can time out or deny access; stored data is not returned as a substitute for a failed authorization check.
- External MCP access requires site-admin enablement and user consent. Runtime behavior must be verified on the actual tenant before claiming a working bonus integration.

## Why a second booking moves

In the supplied eight-test sample, thermal chamber A goes offline at 09:00. A battery needs a full hour before its 10:00 deadline. Chamber B is booked for cold start at 09:00 and drift at 10:00. Move the battery to B at 09:00 and the cold start to 11:00. All six other assignments, including dependent insulation at 10:00, remain unchanged. The locked version is infeasible.

The [330-case outage experiment](docs/evidence/outage-study.json) uses the same starting plan for 330 single outages across two shifts. Of the 98 that overlap bookings, 72 can be repaired by changing only directly blocked tests. Allowing their dependents to move also repairs 72. Allowing any unlocked booking to move repairs 90, including 18 additional windows. Eight are infeasible in this model. Independent Python enumeration verified all 990 policy decisions and the minimum number of changed bookings in every complete plan. These are controlled examples, not field data.

```sh
npx tsx scripts/outage-study.ts
python3 scripts/check_outage_study.py
python3 scripts/build_study.py
```

[CSV results](docs/evidence/outage-study.csv) · [Independent check](docs/evidence/outage-cross-check.json) · [Optional MCP instructions](docs/submission/benchrescue-mcp/SKILL.md)

Forge and the lab coordinator use the same scheduling core. Rovo and MCP can read, simulate, prepare and explain a proposal. Only the authorized user can approve changes in the Jira UI.

IBM Plex font licenses are included in [public/fonts](public/fonts).
