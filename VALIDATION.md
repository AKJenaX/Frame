# Frame — validation and verification boundaries

Final engineering phase: December 15, 2026. This report supersedes older phase counts. Historical visual evidence remains labelled in REDESIGN.md.

## GoStudio fallback allowlist update

Verification for this update passed with 83 automated tests, zero failures or skips, a standalone TypeScript check and the production build.

The current fallback uses the six IDs listed in README.md. Synthetic queue tests check endpoint selection, editing inputs, output parsing and rejection of the retired video model on submit, status and cancel. No live fal requests were made for this update. The engineering and browser evidence below describes the earlier submission pass.

## Executed automated checks

- Full suite: **81 tests passed, 0 failed, 0 skipped**, Node 22.24.0.
- TypeScript: explicit tsc --noEmit passed during implementation; production build repeats frontend/test and server checks.
- Production build: passed, including server compilation and Vite assets. Final output after the mobile hit-target fix: JS **276.61 kB / 86.86 kB gzip**, CSS **27.66 kB / 7.58 kB gzip**. The clean extraction produced the same outputs.
- Frontend and backend tests run together via npm test; rendering/control tests and pure browser helpers are part of that count.
- Initial regression run: 77/78 passed; one case-sensitive text assertion failed after copy capitalisation. Corrected to a case-insensitive expectation. The subsequent full run passed all 81 cases, including new HTTP and persistence coverage.

The 14 added cases extend the earlier 67-test suite: eleven safe-error/storage tests, two history isolation tests and one Model HTTP credit/receipt test. Existing composer tests now also verify the Model character cap and hidden-file state. The SDK duplicate-POST regression now asserts original HTTP 503 retention.

New coverage distinguishes 401, generic 403, 402 and credit-bearing 403; avoids inventing an account-lock cause; classifies Agent-preset errors only in Agent context; preserves safe UUID/stage diagnostics; prevents raw synthetic private strings/URLs/headers/stacks from escaping; rejects invalid diagnostic fields/statuses; handles denied global sessionStorage; preserves valid history; and recovers a failed receipt without another submit.

No test sends a request to fal. Queue methods/fetch are injected synthetic implementations; HTTP fixtures listen only on localhost.

## Synthetic browser testing

The actual production bundle is served by workspace work/final-ui.mjs on isolated localhost port 3165. It uses synthetic snapshots, the production pure error classifier, local service-worker image assets and a browser-recorded synthetic WebM. It imports no SDK or environment credentials and never forwards requests to fal. CSP limits connection targets to itself.

Observed this phase: first-use/mode/payment explanations; distinct synthetic Agent 401, 402 and generic 403; Model 403 with credit evidence and persisted HTTP/source/stage/category; no invented success or automatic fallback; 390px frame navigation and no horizontal overflow; loaded synthetic image card (natural width 1200); connection dialog Escape handling; clarification selection/answer; and the returned Agent cancelled snapshot with explicit completion text. The clearly labelled illustrative sample was also checked.

The mobile reference button initially failed pointer activation while keyboard activation worked. After the CSS hit-target fix, a normal pointer click populated the composer with the correct generated-reference identity without submission. The 390px frame had a 375px document client area due to its scrollbar and no horizontal overflow. Reloading restored origin labels and safe diagnostic text. No full real-device or WCAG claim is made.

The local synthetic WebM reached readyState 4, duration 1.1249 seconds, and played through native keyboard controls (paused=false, currentTime advanced). This is synthetic player verification, not a generated provider video. The earlier assertion that an approval control could be clicked after clarification was not applicable to this fixture, which completes both input requests after one answer; approval controls were observed, and approval behavior remains covered by automated tests. Exact request/answer replay and Model cancellation are covered by automated tests; no separate browser replay or Model-cancel success is claimed in this pass.

Fixture counters: **2 deliberate Model submissions, 2 status reads, 3 deliberate Agent submissions (the synthetic 401/402/403 checks), 1 answer, 1 Agent cancellation, 0 uploads and 0 Model cancellations**. All were local fixture operations. The older fixture's exact-replay summary flags do not validate this mixed-command run; the exact replay assertions are in the passing automated tests. After verification, the fixture was stopped.

Browser fixture data is explicitly synthetic, never part of production generation. UI inspection/test attempts that targeted a hidden mobile navigation control or a nonfocusable dialog container were corrected using the visible menu and focusable close button; they were automation targeting issues, not claimed app successes.

## Live integration verification

| Area                                                                                     | Status                                            |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Successful live Agent image/video generation or editing                                  | **Unverified; externally blocked**                |
| Successful live Model API image generation/editing                                         | **Unverified**                                    |
| Provider uploads/reference retrieval, real questions/approvals                           | **Unverified**                                    |
| Provider idempotency, cancellation, billing/credit deduction, latency and result quality | **Unverified**                                    |
| Local configuration/status distinction                                                   | Code/unit checked; not a live authorization proof |
| Real fal requests in this final phase                                                    | **None**                                          |
| Paid credits purchased, API keys changed, SDK version changed                            | **None**                                          |

The owner-supplied fal Support response states: Agent SDK is unavailable on free plans; minimum credit purchase is **$10**; free browser image/video allowances cannot be used through the SDK; the existing key should work after credits are added. No paid credits were purchased during assignment development. This is supplied Support guidance, not an independently established account entitlement or successful request.

Historical Agent failures reported an AGENT-preset HTTP 403. The original Model failure's exact upstream status/body was not captured; the old mapper collapsed 401 and 403. The new classifier improves future diagnostics but cannot retroactively determine that historical cause. Generic 403 remains ambiguous unless safe upstream evidence supports a more specific category.

## Source package and clean setup

The source ZIP is an allowlist of app source, tests, package/lockfiles, configuration, empty .env.example and handoff documents. Real .env/variants, node_modules, build, dist, .git, caches, logs, work fixtures and unrelated output diagnostics are excluded. The template contains no credential value.

The ZIP was extracted into a new workspace work/final-extract-* directory. The extraction contained no real .env. A clean npm ci --offline --no-audit --no-fund installed **176 packages** from the existing local cache. The first invocation used the system npm's Node 22.14 and emitted an engine warning; rerunning through the explicit Node **22.24.0** executable succeeded without that warning. No registry or fal request was needed and the application dependency/lockfiles were not changed.

The extracted project independently passed **81/81 tests** and npm run build. npm start then served its built application on isolated port 3180 with an explicitly empty child-process credential and no environment file: page **200**, health configured=false/Agent authorization=unverified, and both POST /api/responses and POST /api/models rejected locally with **503** before SDK dispatch. That server was stopped. The actual project credential file was never opened or copied.

Archive inspection found **58 source/template/documentation files**, zero forbidden entries and zero matches for the selected credential/private-key/personal-path patterns. The known SDK version is **1.11.0-alpha.4** in package.json, the lockfile and the installed package. No actual credential value was inspected or compared against the archive; pattern scanning is a bounded check, not a formal guarantee about arbitrary secrets. All local Markdown links resolve. Final handoff documents were updated and the source ZIP refreshed after these checks; compiled code matches the independently verified extraction.

## Known limitations

- Live Agent acceptance remains unmet; a Model result would not establish Agent SDK compliance.
- Local history is browser/origin-specific; corrupt structures can be ignored and browser data loss is not recoverable from a database.
- Model receipts are process-local (1000 cap, no eviction); unknown outcomes after restart require manual review in fal history. The local key is not provider idempotency.
- A crash between marking dispatch and actually sending can require review of an unsubmitted command; no automatic replay occurs.
- A 30-second connection deadline or 15-minute observation deadline does not stop remote work.
- Alpha.4 queue cancellation discards confirmation status/body; Frame only confirms requested, not stopped.
- Media may expire; read-only refresh cannot guarantee renewed URLs.
- Shared-token gating is one workspace, not individual accounts/ownership, budgets or rate limits.
- No production deployment, real-device coverage, Docker runtime validation or full WCAG audit was performed.

See READINESS.md for the requirement matrix and changed files, DEMO.md for a clearly disclosed demo, and CHECKLIST.md for required user actions.
