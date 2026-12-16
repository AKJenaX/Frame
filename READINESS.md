# Frame — final engineering and assignment readiness audit

Audit date: December 15, 2026. Scope: source, local tests, synthetic browser QA and a source submission package. Original assignment: chat creative agent using fal Agent SDK, with a real prompt returning media as the core acceptance gate. No real fal requests, credit purchases, key inspection/changes, SDK version changes, commits or pushes were performed in this phase.

**READY WITH DISCLOSED LIMITATIONS for source review.** This is not a claim that the live assignment minimum passed. A reviewer-accessible repository and the live Agent generation gate remain outstanding user/external actions.

## Requirement classification

| Major requirement                                            | Classification                                                                                  | Evidence / actual boundary                                                                               |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Chat-based creative experience, prompt and editable starters | Implemented, synthetically tested                                                               | src/main.tsx submit/run; PromptComposer; studio tests and browser fixture                                |
| fal Agent SDK primary integration                            | Implemented, synthetically tested; live access blocked by external service/payment requirements | server/index.ts client.agent; responses.create/stream/retrieve/answer/cancel unchanged                   |
| Live Agent image/video creation and editing                  | Blocked by external service/payment requirements; not verified                                  | No successful real generation or follow-up result claimed                                                |
| Ordered text, operations, questions and media                | Implemented, synthetically tested                                                               | AgentOutput, output.ts orderedOutput/preserveDisplay; repeated/partial snapshots and unknown-block tests |
| Image cards and playable video UI                            | Implemented, synthetically tested                                                               | MediaResults; synthetic SVG/WebM, not provider media                                                     |
| Agent references and reuse                                   | Implemented, synthetically tested                                                               | upload validation, references.ts; four-reference limit, identity, removal and composer-only reuse        |
| Questions, approvals and pending answers                     | Implemented, synthetically tested                                                               | Questions, recovery.ts savedAnswer/reconcileSnapshot; exact saved-answer bodies                          |
| Browser conversation/generation history                      | Implemented, synthetically tested                                                               | localStorage STORE; restoreHistory; device/origin-specific, no account sync                              |
| Agent recovery/idempotency                                   | Implemented, synthetically tested                                                               | frozen body/key before dispatch; resume same ID; provider guarantees not live-verified                   |
| Model fallback and origin separation                         | Implemented, synthetically tested                                                               | server/models.ts, model.ts, persisted mode; explicit selection for image generation and editing                   |
| Model recovery and cancellation                              | Implemented, synthetically tested                                                               | known-ID polls / GET receipts; no automatic replay; cancellation requested only                          |
| Error transparency and secret handling                       | Implemented and verified by code/tests; live responses not verified                             | errors.ts fixed categories and allowlisted diagnostics; synthetic leak canaries                          |
| Startup, TypeScript and production bundle                    | Implemented and verified                                                                        | Executed checks in VALIDATION.md                                                                         |
| Responsive layout and keyboard UX                            | Implemented, synthetically tested                                                               | 390px fixture, navigation/dialog/composer, native media elements; not full WCAG certification            |
| V1 scope, V2 roadmap and one-page write-up                   | Implemented and verified by document review                                                     | README.md, WRITEUP.md                                                                                    |
| Source ZIP, demo script and checklist                        | Implemented; package verification recorded in VALIDATION.md                                     | No temporary QA files or actual environment files shipped                                                |
| Reviewer-accessible Git repository                           | Not verified / user action required                                                             | No publish, commit or push authorized; URL must be filled before emailing                                |
| Live link and demo recording                                 | Not verified / optional                                                                         | Script only; neither deployed nor recorded                                                               |
| Five-day deadline                                            | Not verified                                                                                    | Original assignment-email receipt date not supplied                                                      |

## Architecture and lifecycle audit

App owns conversation state and immutable commands. Controlled presentation components keep the existing dark studio design. Browser persistence precedes potentially billable dispatch. Express gates API access before JSON parsing; Zod validates inputs. Credentials resolve on the server, never through Vite.

Agent submission builds input_text plus supported reference content and passes the saved idempotency key. It preserves previous_response_id only across compatible Agent turns. The backend copies derived getters, hydrates artifacts and emits complete NDJSON snapshots with heartbeat/disconnect handling. The frontend reconciles response identity and sequence, renders stable output order and pauses scroll following when the user reads upward. Saved answers and pending_submission use the original decision/key; stale inputs refresh current state. Cancellation shows the actual returned Agent snapshot.

The separate Model service allowlists four text-to-image endpoints and two image-editing endpoints. It submits once, polls real status and fetches results only at queue completion. Completed-with-error is not a successful generation. Model references/context are not invented. Browser dispatch marking and process receipts prevent recovery from silently issuing another POST; unknown outcomes intentionally require manual review. Queue.cancel in this SDK discards its confirmation status/body, so completion cannot be inferred from its return or a later 404.

## Essential fixes in this phase

1. Distinct fixed messages for 401, 403, 402, recognizable exhausted-credit evidence and account locks. Safe status/source/stage/category and UUID request identity survive HTTP, streaming and result errors.
2. Original provider 5xx status survives the Model duplicate-POST guard instead of becoming a misleading 409. A second network POST is still blocked.
3. Session-storage denial no longer crashes initial render or token saving. Basic corrupt-history structures and unavailable legacy storage no longer erase unrelated valid conversations.
4. Model prompt input is capped at its server limit; unsupported native file input is also disabled and removed from tab order.
5. Failed Model results and ambiguous cancellation have explicit wording; first-use mode copy explains the supplied paid-access limitation.
6. Sticky composer transparent padding no longer intercepts visible result actions on mobile; controls retain pointer interaction.
7. Environment variants are excluded from Git/Docker; only an empty .env.example template is packaged.
8. Documentation now records the supplied Support response and distinguishes synthetic success from unverified live generation.

## Changed files and rationale

| Files                                                                                            | Reason                                                                                          |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| server/errors.ts (new), server/errors.test.ts (new)                                              | Safe diagnostic classifier, source/stage mapping and synthetic leak/category tests              |
| server/index.ts                                                                                  | Transport/stream error transparency; preserve Agent client initialization and SDK methods       |
| server/models.ts, server/model-contract.ts                                                       | Safe diagnostics across queue phases; retain original status without a second POST              |
| src/diagnostics.ts, src/storage.ts (new)                                                         | Validate/format persisted diagnostics and guard blocked session storage                         |
| src/main.tsx, src/types.ts                                                                       | Persist/display diagnostics; honest failed-result/cancellation/paid-mode copy; storage feedback |
| src/recovery.ts                                                                                  | Isolate malformed history and legacy storage failures without inventing recovery commands       |
| src/connection.ts                                                                                | Explain that generic 403 may reflect account locks, not just a key preset                       |
| src/PromptComposer.tsx                                                                           | Match Model prompt limit; disable unsupported hidden file input                                 |
| src/styles.css                                                                                   | Small diagnostic styling and mobile sticky-padding hit-test fix                                 |
| server/models.test.ts, server/recovery.test.ts, server/studio.test.ts, server/connection.test.ts | Recovery/error HTTP regressions and adjusted presentation expectations                          |
| .gitignore, .dockerignore, .env.example                                                          | Exclude environment variants; empty server-only template and supplied Support explanation       |
| README.md, WRITEUP.md, VALIDATION.md, REDESIGN.md, FAL_SUPPORT_ESCALATION.md, SUBMISSION.md      | Current implementation, historical boundaries and honest Support/submission account             |
| READINESS.md, DEMO.md, CHECKLIST.md (new)                                                        | This audit, concise demo script and exact user handoff actions                                  |

package.json and package-lock.json were not edited. Development-only fixtures, packaging scripts and clean extraction remain under workspace work/, outside the shipped app. Generated build/dist were rebuilt but excluded from the source ZIP.

## Security and limits

No credential value was inspected, hashed or fingerprinted. Transport errors never echo raw bodies, headers, inputs or stacks; model IDs and diagnostic categories are allowlisted. Upload byte/signature checks are practical validation, not malware scanning. The backend does not fetch arbitrary reference URLs. Health inspection never contacts fal.

The shared token protects one workspace; it is not individual accounts or per-user ownership. No budget, durable receipt store or rate limiter was added. Browser storage is not a secure backup; provider URLs and request retention can expire. Model receipts do not span restarts or replicas. No claim of zero-duplicate generation under all provider/crash circumstances is made.

## Remaining blockers, ranked

1. **Critical live acceptance:** Agent generation/editing remains unverified. The owner reports Support confirmed paid SDK eligibility and a minimum $10 purchase; no purchase was made. Browser allowances do not prove SDK access; “existing key should work” remains Support's untested expectation.
2. **Required submission action:** User must publish a reviewer-accessible repository and include its URL. A ZIP alone does not meet the repository deliverable.
3. **Operational limits:** Local history/process receipts, media expiry, uncertain Model cancellation and shared-workspace access require disclosure.
4. **Optional evidence:** No hosted link, recorded demo, provider quality/latency/billing verification, Docker runtime test or full accessibility/device certification.

Follow CHECKLIST.md and the honest email draft in SUBMISSION.md. The exact deadline must be checked from the original assignment email.
