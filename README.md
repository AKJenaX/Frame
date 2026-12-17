# Frame — AI Creative Agent

Frame is a chat workspace for creators who describe a visual idea, supply references and iterate on the result. React and TypeScript provide the interface; Express keeps fal credentials on the server.

## Screenshots

Captured from the running Frame application. The media card, clarification and reference examples use synthetic demo data. The studio sidebar shows demo conversations.

**Studio interface** · Start a conversation, choose a generation mode and compose a creative brief.

![Frame studio with conversation history, generation mode selector and prompt composer](docs/screenshots/studio-interface.jpg)

**Media result card · Demo** · View an illustrative result in the thread, expand its original brief or reuse it as a reference.

![Frame result card with an illustrative city image labelled synthetic and a Use as reference button](docs/screenshots/demo-media-result.jpg)

**Agent clarification · Demo** · Pick a lighting direction or enter an answer in the thread.

![Frame clarification form with Golden hour selected and approval controls below](docs/screenshots/demo-agent-clarification.jpg)

**Reference attachments · Demo** · Reuse an image in the composer, preview it and remove it before submitting.

![Frame composer with a follow-up prompt, a demo image reference preview and a removal control](docs/screenshots/reference-attachments.jpg)

**Mobile studio** · The studio and composer at a 390-pixel browser viewport.

![Frame mobile studio with collapsed navigation, mode selector and prompt composer](docs/screenshots/mobile-studio.jpg)

## Version 1 — implemented

- Primary fal Agent SDK integration: natural-language image/video creation and editing, ordered streamed replies, operations, questions and approvals.
- Images as cards, playable video elements, reference upload/URL previews and generated-media reuse.
- Browser-local conversations, exact saved Agent commands/answers, explicit recovery and remote cancellation controls.
- Explicitly selected Model API fallback: four text-to-image models and two image-editing models on the GoStudio allowlist.
- Visible empty/loading/error/media-expiry states; safe diagnostic status and stage; responsive dark studio and keyboard controls.
- Clearly labelled illustrative sample; no fabricated generation in production.

**Status: READY WITH DISCLOSED LIMITATIONS for source review.** These paths are implemented and synthetically tested. No successful live image, video or follow-up generation has been verified. The assignment's core live Agent SDK acceptance criterion remains unmet; the fallback does not substitute for it. No paid credits were purchased.

## Version 2 — priorities and user value

1. Durable recovery and server-side history — keep work recoverable after browser data loss or a process restart.
2. Budgets, cost summaries and rate limits — understand and control generation spend.
3. Individual accounts and access boundaries — resume privately across devices without sharing a workspace.
4. Searchable media library with durable copies — find results after provider URLs expire.
5. Reusable creative recipes — repeat successful directions with less setup.

## External blocker and fal Support response

The project owner reports that fal Support confirmed: **Agent SDK is unavailable on free plans; the minimum credit purchase is $10; free browser image/video allowances cannot be used through the SDK; the existing API key should work after credits are added.** This is the owner's supplied Support response, not an independently repeated authorization test or a guarantee. No credits were purchased in this project phase. The previously observed AGENT-preset 403 is not proof that the application needs a different key or an SDK upgrade. Model API billing/access also remains unverified.

A configured key only establishes local configuration. Health checks never contact fal. No automatic request, retry or fallback tests connectivity. No live fal calls were made during final verification.

## Prerequisites and setup

Project runtime: Node.js 22.22 or later and npm. SDK stays pinned to @fal-ai/client@1.11.0-alpha.4. Technologies: React 19, TypeScript, Express 5, Zod, Vite, tsx and Lucide. No database or individual-account system.

From a fresh extraction, enter the frame-studio directory:

    npm ci
    Copy-Item .env.example .env
    npm run dev

Use the copy command only for a fresh setup; do not overwrite an existing environment file. On macOS/Linux, use cp .env.example .env. Edit the new .env locally only if planning eligible live use. Leave FAL_KEY empty to explore the labelled sample without contacting fal. Open http://127.0.0.1:5173 (API: http://127.0.0.1:3001). Ctrl+C stops both development processes.

| Variable         | Purpose                                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| FAL_KEY          | Server-only fal credential for authorized live use; never VITE_FAL_KEY                         |
| PORT             | Backend port; default 3001                                                                     |
| HOST             | Backend bind; default 127.0.0.1; public/container binds require a workspace token              |
| FRAME_EXECUTION | Optional server policy. `both` (default), `agent`, `model` or `none`. Unknown values block new execution. |
| APP_ACCESS_TOKEN | Required for production/shared/remote/proxied access; shared workspace gate, not user accounts |
| NODE_ENV         | Set production on shared deployments; enables the mandatory access gate                        |

Dotenv defaults to the project working directory's .env. An already inherited environment variable takes precedence by default. Restart after environment changes; Vite reloading alone does not prove the backend reloaded a key. Never publish environment files or credentials.

## Commands

    npm test
    npx --no-install tsc --noEmit
    npm run build
    npm start

Tests use synthetic SDK/queue methods and localhost fixtures, not fal. Build checks TypeScript, compiles the server to build/ and emits the client to dist/. npm start serves both at http://127.0.0.1:3001. Development requires the dev dependencies; production requires a completed build. Package and lockfile are included and unchanged.

## Execution modes and request lifecycle

| Mode                               | Behavior                                                                                             | Boundaries                                                                                                                                                                       |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| fal Agent SDK (default)            | Express calls client.agent.responses.create, stream, answer, retrieve and cancel; hydrates artifacts | Provider context via previous_response_id; up to four supported references; questions/approvals; live account eligibility required                                               |
| fal Model APIs (explicit fallback) | Express calls queue.submit, polls queue.status, then queue.result; supports queue.cancel             | Still images only. Prompts up to 2,000 characters. Image editing requires 1–4 image references. Requests run independently. |

Selecting a mode does not submit. An Agent error never switches to Model mode. Every turn retains its origin; a Model request ID is never passed as an Agent response ID. Text-to-image takes only a prompt. Image editing accepts 1–4 JPEG, PNG or WebP references via the existing upload, HTTPS URL and result reuse controls. Remove attached references before sending a text-to-image prompt. Model requests do not use Agent conversation memory.

| Text-to-image | Image editing |
| --- | --- |
| `fal-ai/flux/schnell` | `google/nano-banana-2.1/edit` |
| `fal-ai/flux/dev` | `openai/gpt-image-2/edit` |
| `google/nano-banana-2.1` | |
| `openai/gpt-image-2` | |

Saved Model API video results remain viewable in history. Live video generation is available through Agent mode subject to Agent account access.

    React composer -> persist exact body/key -> same-origin Express access gate
      -> Agent routes -> client.agent -> NDJSON snapshots -> ordered thread/cards
      -> Model routes -> fal queue -> status/result -> Model-labelled thread/cards
      -> Upload route -> validated bytes -> fal storage (only on explicit upload)

Agent snapshots replace/update stable IDs rather than append duplicate aggregate text/media. Missing completed content can retain prior presentation with warnings. Questions remain interactive only when currently pending. Unknown blocks retain escaped fallback text; returned HTML is never executed.

## Recovery, cancellation and errors

Agent commands and answers are stored before dispatch and replay their original body and idempotency key. Reload before a snapshot exposes Retry; reconnect observes the existing response. Pending submissions preserve the saved answer; stale decisions refresh current state rather than invent a replacement.

Model commands mark dispatch started before sending. After that, recovery is GET-only: poll a known request ID, or look up a process-local receipt by the original key. The server prevents a second submission POST during SDK retries. This is local duplicate prevention, not documented provider idempotency. Receipts are capped at 1000 without eviction and are lost on restart; replicas do not share them. An unknown outcome requires checking fal request history before creating a new generation. A crash between marking and dispatch can require review even when nothing was sent.

Model calls have a 30-second connection deadline; observation stops after 15 minutes with manual Resume. Disconnects/timeouts do not stop remote work. Agent cancellation displays the returned snapshot and only cancelled confirms completion. Model queue cancellation returns no status/body through this pinned SDK, so Frame reports requested only; a later missing request does not prove cancellation. Queued work may be removed, running work may still finish and incur charges. Queue COMPLETED can contain a failed result and is not displayed as generation success when an error exists.

401 authentication, generic 403 access denial, explicit 402 credit rejection, and 403 with recognizable credit/account-lock evidence have distinct fixed messages. Diagnostics retain status, source, operation, category and UUID request ID where available. Upstream bodies, credentials, headers, input and stacks are never echoed by the transport error mapper. Missing/invalid credentials and shared-token errors do not establish Agent authorization. Older saved generic messages remain historical; they are not reclassified without evidence.

## References, media and persistence

Agent uploads support JPEG, PNG, WebP, MP4 and WebM, up to 10 MiB decoded and four references per request. Empty/malformed/noncanonical base64, size and practical signature checks return 400/413. Checks are not full decoding or malware scanning. External URL references must use HTTPS; the server does not fetch arbitrary reference URLs itself. Selecting a local file initiates checking and, when necessary, a storage upload before Send. HTTPS links attach without a file upload. Send remains explicit. The four-reference limit is Frame's application policy. The Agent input type supports image and file content but does not establish a provider maximum of four.

### Reference reuse and recovery

The composer gives each attachment a local ID. It compares file bytes locally using Web Crypto SHA-256, byte length and MIME type. Names and timestamps alone cannot establish equality. Duplicate selections share pending work. Removing an attachment prevents a late result from reattaching it. Removal does not delete a provider object or cancel a transfer that has already started.

A page-local registry permits reuse of up to 32 successful uploads for five minutes from completion. This window is a conservative local policy, not a provider expiry. Entries are pruned on selection. Reuse requires an authenticated Frame-only check at `GET /api/upload/session` against an opaque workspace marker. Changing workspace access clears uploaded attachments and the registry. Reloading starts a new registry. No file digest, file object, binary data or registry is written into history. Existing submitted reference links and frozen commands remain in browser storage for display and recovery.

The installed storage SDK returns a URL without an expiry timestamp. Frame checks known expiry on generated media, labels unknown expiry, and requires uploaded images or video metadata to load before sending. A successful preview cannot guarantee future access. If a preview fails, remove it and check the original source. Refresh generated results through their existing media controls. File verification requires Web Crypto in a secure browser context such as localhost or HTTPS.

Select the file again after a confirmed local or pre-storage rejection. If a request may have reached storage but no usable receipt returned, Frame blocks repeated uploads of those bytes in this page's current workspace session. Check the original upload before starting over. The SDK exposes no documented upload idempotency key or receipt recovery here. This protection does not span reloads, tabs or workspace resets.

`localReferenceMetrics.summary()` in `src/execution-metrics.ts` exposes only in-memory counters, separate from generation measurements. Upload attempts count starts of the local transfer routine, which can fail before a provider call. They do not measure billing.

Media failures, missing files and expired links stay visible. Retry media load reuses the same URL; Refresh reads the existing response/result, not a new generation. Renewal is not guaranteed. History is local to the browser and origin (dev and production ports have separate histories). Clearing browser data loses it. Corrupt conversation structures are ignored; browser storage is not a database or backup. Blocked session storage no longer crashes startup; tokens can remain in page memory.

## Security and deployment limits

The execution policy gates Agent creation and answers (which can resume work) and new Model API submissions. Existing task reads, media refreshes and cancellation remain available with normal workspace access. It does not restrict the Agent's internal model choices. No automatic fallback occurs. Uploads are separate and still transfer files on selection.

Frame shows provider-reported response tokens and conversation-model tokens separately. These scopes may overlap. Estimated, reserved and settled USD amounts are distinct. Missing amounts are unavailable. No billing lookup is performed. Browser locks coordinate same-origin tabs. Server receipts are process-local and cannot guarantee exactly-once execution after a restart. Recover existing IDs before considering a replay.

FAL_KEY is server-only. Access checks run before body parsing; shared access without APP_ACCESS_TOKEN is rejected. The shared token grants access to one fal workspace and does not create user accounts, ownership isolation, budgets or rate limits. Use HTTPS when sharing. CORS is not opened to arbitrary origins. Avoid placing tokens in URLs or browser build variables.

Dockerfile builds a long-running Node service; pass secrets at runtime, not in an image. No deployment or Docker runtime test is claimed. The source ZIP excludes real environment files, dependencies, Git metadata, generated outputs and debugging fixtures. Only an empty .env.example template is supplied.

## Source map and handoff

- server/index.ts: Agent routes, snapshots, uploads, streaming and shared access.
- server/models.ts and model-contract.ts: isolated Model queue service and allowlisted model/task contract.
- server/errors.ts: fixed error categories and safe diagnostics.
- src/main.tsx: orchestration/history; output.ts, recovery.ts, model.ts and diagnostics.ts keep reconciliation/recovery rules separate.
- AgentOutput, Questions, MediaResults and ReferenceAttachments: conversational content, media and references.
- PromptComposer, ConnectionDialog, StudioHero, StudioArt and styles: existing visual design and accessible controls.
- storage.ts: guarded session reads/writes.

See [WRITEUP.md](WRITEUP.md), [VALIDATION.md](VALIDATION.md), [READINESS.md](READINESS.md), [DEMO.md](DEMO.md), [CHECKLIST.md](CHECKLIST.md) and [SUBMISSION.md](SUBMISSION.md). REDESIGN.md records the earlier visual phase. FAL_SUPPORT_ESCALATION.md records the current supplied Support outcome. A reviewer-accessible Git repository is required by the assignment; this ZIP is a source handoff, not a replacement repository link. No repository was published, email sent or commit/push performed.

### Local execution measurements

No telemetry endpoint or dashboard is enabled. The browser module `src/execution-metrics.ts` exposes `localMeasurements()` for local development inspection. Each row contains a mode and numeric measurements only. The last 100 tracked turns are held in page memory, keyed internally by the local turn ID. Reload clears them. Image attempts are tracked by weak element identity, with up to 256 distinct artifact slots per turn. Express keeps two aggregate rows in `server/metrics.ts`, accessible in a local debugger via `artifactMetrics.snapshot("agent")` or `artifactMetrics.snapshot("model")`. Restarting clears them. No metrics go into conversation storage, logs or provider calls.

Durations use monotonic milliseconds within one process or page. Missing, reversed and non-finite timings are unavailable (`null`). Counts are observed events, not billing units. A restored turn can have an observed outcome without any locally measured submission.

| Measurement | Boundaries and meaning |
| --- | --- |
| `submissions`, `accepted`, `submissionMs` | Count browser creation POST attempts, including explicit replay. Time the accepting attempt from dispatch to first observed Agent ID or parsed Model task ID. Count acceptance once per tracked turn. |
| `firstSnapshotMs`, `firstContentMs`, `firstTextMs`, `firstOperationMs` | First local creation dispatch to first parsed Agent snapshot at reconciliation, first applied content (text, operation, question, artifact, fallback or error), first nonblank assistant text and first operation including progress, respectively. |
| `snapshots`, `displayChanges`, `meanSnapshotIntervalMs` | Count snapshots reaching reconciliation across creation, observation and task actions, including duplicates. Count applied presentation-state differences separately, excluding cursor-only changes. This is not a count of browser paints. Average gaps between consecutive snapshots include pauses. |
| `observationMs`, `terminalMs` | Sum finished stream sessions from connection attempt through reader cleanup, including interruptions. Terminal time spans first creation dispatch to first observed terminal state, including pauses and recovery. |
| `polls`, `meanPollIntervalMs`, `processingObservedMs` | Count browser queue status polls and average start-to-start gaps within polling sessions. Measure first creation dispatch to first observed IN_PROGRESS. The SDK supplies no paired queue timestamps, so `queueMs` stays unavailable in production. |
| `completed`, `failed`, `cancelled`, `incomplete` | First confirmed terminal state per turn. Model COMPLETED means queue completion even if result retrieval fails. Model failure and cancellation are not inferred from errors or cancellation requests. |
| `rejected`, `unknown`, `retrieval`, `answer`, `cancel` | Count explicit submission rejections, uncertain submissions, observation or result errors, answer errors and cancellation errors separately. `cancellationRequests` counts cancellation calls. |
| `recoveryAttempts`, `successfulRecoveries` | Recovery control invocations and accepted-ID rescue reads. Success counts once when valid task state is recovered without result errors, pending answer replay or media warnings. It does not imply successful generation. |
| `imageStarts`, `imageLoads`, `imageFailures`, `loadedAssets` | Count result image element mounts, first load or error per element, and distinct successfully loaded result slots. `meanImageMs` includes both outcomes. `meanSuccessfulImageMs` includes loads only. Both run from mount to browser event and include lazy loading delays. |
| Server artifact spans | Count SDK artifact retrievals or bounded Model result reads started, succeeded, failed and timed. Total and mean milliseconds span invocation through resolution or rejection, including SDK retries. Overlapping reads are measured individually. |

### Read sharing and history checkpoints

Concurrent reads share work only within the same authorized workspace, route and retrieval identity. Agent response reads are invalidated around answers and cancellation. Agent artifact reads and completed Model result reads are separate. The server drops each pending entry on settlement, including failure. It never keeps a resolved URL cache or durable artifact store. The existing expiry checks and explicit refresh remain in place. The server's `joined` counter records artifact read joins separately from the SDK calls counted by `started`.

The browser's `reconciliations` counter tracks full display merges. Repeated snapshots and cursor-only advances still count as received. The history writer keeps the existing storage format and writes original commands, identities, recovery transitions, questions and terminal states immediately. It batches ordinary progress over 250 ms and flushes on work completion, conversation switches, page hiding and unmount. Abrupt termination can lose unflushed intermediate progress. Resume using the saved task ID. History writer counters track serialization attempts and successful writes in memory only.

Model observation still checks immediately, waits two seconds after each nonterminal result, and stops observing after the existing fifteen-minute deadline. Browser timer throttling and request latency can increase observed intervals. No provider queue time is inferred.
