# Frame · AI creative studio

Describe an image, bring a reference and refine the result in one conversation. Frame keeps the creative brief, progress, artwork and follow-up decisions together so you can return to a project without reconstructing it.

[Quick start](#prerequisites-and-setup) · [Demo guide](DEMO.md) · [Product write-up](WRITEUP.md) · [Validation](VALIDATION.md)

## Screenshots

![Frame V7 desktop studio with a mountain panorama, prompt composer and three inspiration cards](docs/screenshots/v7-studio.jpg)

| Mobile studio | Direct model picker | Sample conversation |
| :---: | :---: | :---: |
| ![Mobile prompt and reference controls](docs/screenshots/v7-mobile.jpg) | ![Four text-to-image models and two editing models](docs/screenshots/v7-models.jpg) | ![Illustrative perfume campaign with an image preview and Try this prompt action](docs/screenshots/v7-sample.jpg) |

Captured from the V7 production build with a local health fixture. The gallery and sample use bundled artwork. No live generation was performed for these screenshots.

## Prerequisites and setup

Use **Node.js 22.22 or later** and npm. The built-in sample works without a fal key.

```sh
git clone --branch main https://github.com/AKJenaX/Frame.git
cd Frame
npm ci
npm run dev
```

Open [Frame](http://127.0.0.1:5173). The Express API runs at [127.0.0.1:3001](http://127.0.0.1:3001) by default. Press Ctrl+C to stop both processes.

### Try the studio without spending credits

1. Open **Sample conversation** in the sidebar or mobile navigation.
2. Inspect the perfume campaign artwork. Close the preview and select **Try this prompt** to load the brief into the composer.
3. Edit the draft or choose another starting point from **Inspiration**. Leave it unsent.

**Selecting a local file can upload it to fal before you press Send.** Skip file selection during the sample walkthrough. Attaching an HTTPS link does not upload a file.

## Version 1 workflow

| Task | How Frame handles it |
| --- | --- |
| Create | Start with a prompt, a scene or a gallery card. Choose **Creative agent** for conversational work or **Direct model** for a specific image endpoint. |
| Follow progress | See streamed replies, operations, clarification questions and approval requests in order. Failed operations remain visible alongside successful results. |
| Refine | Choose **Refine this image** on an eligible result, describe the change and press **Send**. Direct editing requires a compatible editing model. |
| Review | Inspect images and play supported videos. Media loading is tracked separately from provider completion. |
| Resume | Reopen conversations from browser history. Frame recovers accepted tasks by ID and filters damaged display records. |

## V7 release and verification

[V7 was merged into main](https://github.com/AKJenaX/Frame/commit/c51d7b72843f955b6acb379247e4f6178fef9dff). The release passed **166 automated tests**, both TypeScript checks and the production build.

Chrome smoke tests used local fixtures at 1366, 1024, 390 and 360 px. The composer, model picker, references, gallery and sample passed at all four widths. At 1366 and 360 px, damaged Agent and Model history recovered by reading the original IDs without resubmission. No console errors or horizontal overflow were observed. Mobile checks used browser emulation.

## Live evidence and model restrictions

One earlier controlled Agent SDK response produced a real `fal-ai/flux/schnell` image that Frame displayed. Two other attempts within that response, `google/nano-banana-3` and `bytedance/seedream/v5.5/text-to-image`, were rejected. Their billing impact is unknown.

**Strict Agent routing remains unresolved.** Direct Model API mode enforces the six IDs below. Choose `FRAME_EXECUTION=model` to limit new generation to that mode when the restriction is mandatory. Uploads remain separate. Health checks only report local configuration and access. They never test provider authorization.

Live iterative editing, video generation, provider uploads, billing, cancellation and direct queue execution remain unverified for V7.

## Server configuration

For authorized live use, create a project-root `.env` from `.env.example` only if one does not already exist. Set `FAL_KEY` on the server and restart the backend. Inherited environment variables take precedence over the file. Never commit credentials or expose them through Vite.

| Variable | Purpose |
| --- | --- |
| `FAL_KEY` | Server-only fal credential for live operations. |
| `FRAME_EXECUTION` | `both` (default), `agent`, `model` or `none`. Unknown values block new execution. This setting does not disable uploads. |
| `HOST`, `PORT` | Express bind address and port. Defaults are `127.0.0.1` and `3001`. |
| `APP_ACCESS_TOKEN` | Legacy shared-workspace gate when reviewer login is disabled outside production. |
| `NODE_ENV` | Set to `production` for hosted deployments. Reviewer login is required. |

### Reviewer login

Production serves the studio only after reviewer sign-in. Set REVIEWER_USERNAME, REVIEWER_PASSWORD_HASH and REVIEWER_ORIGIN as server configuration. REVIEWER_ORIGIN is the exact public HTTPS origin. REVIEWER_PASSWORD_HASH is a 16-byte hex salt and 64-byte hex scrypt output separated by a colon (N=32768, r=8, p=3). Keep the password separate from the hash. FAL_KEY stays on the server and can be omitted for sample-only review. Reviewer mode uses the session for protected API access. The legacy workspace token remains available for local development without reviewer mode.

Use one web-service instance for reviewer access. Session IDs are held in bounded server memory and expire after eight hours. Use **Log out** in the studio header to revoke the current session. A restart revokes all sessions, while saved conversations remain in the browser. Share the reviewer login privately. Login gates Frame; people with provider media links may still be able to open the media until the links expire.

For a local reviewer preview, build the app and use Express rather than the Vite development server. Set the reviewer origin to the local loopback URL. A dedicated ignored environment file can supply the reviewer configuration without loading the regular .env. To run the local fixture created for this branch without fal access:

    npm run build
    node -e "process.env.FAL_KEY = ''; process.env.DOTENV_CONFIG_PATH = '.env.reviewer.local'; import('./build/index.js')"

## Commands

| Command | Purpose |
| --- | --- |
| `npm test` | Run synthetic SDK, queue and localhost tests. |
| `npx --no-install tsc --noEmit` | Check the frontend. |
| `npx --no-install tsc -p tsconfig.server.json --noEmit` | Check the server. |
| `npm run build` | Check types, compile Express to `build/` and bundle the client to `dist/`. |
| `npm start` | Serve the completed build and API together on port 3001 by default. |

## Execution modes and request lifecycle

Frame uses React 19, TypeScript, Vite and Express 5 with `@fal-ai/client@1.11.0-alpha.4` pinned on the server.

| Mode | Request flow | Limits |
| --- | --- | --- |
| **Creative agent** (default) | The fal Agent SDK creates a response, streams snapshots and uses `previous_response_id` for follow-ups. | Supports questions, approvals and up to four references. The Agent chooses its operations. |
| **Direct model** | Express submits to the fal queue, polls status and retrieves the result. | Independent still-image requests with prompts up to 2,000 characters. |

Switching modes never submits a prompt. An Agent error never triggers an automatic fallback. Each turn retains its execution mode and provider ID.

### Direct model allowlist

Text-to-image takes a prompt alone. Editing requires one to four JPEG, PNG or WebP references from uploads, HTTPS links or eligible results.

| Text-to-image | Image editing |
| --- | --- |
| `fal-ai/flux/schnell` | `google/nano-banana-2.1/edit` |
| `fal-ai/flux/dev` | `openai/gpt-image-2/edit` |
| `google/nano-banana-2.1` | |
| `openai/gpt-image-2` | |

Saved Model API video results remain viewable in history. The Agent path can request video where authorized. Video is outside the six-model contract.

```text
React composer -> save command and key -> Express access gate
  Agent  -> client.agent -> NDJSON snapshots -> ordered conversation
  Model  -> fal queue -> status and result -> labelled media cards

File selection -> local checks and reuse -> validated upload to fal storage if needed
```

Agent snapshots replace/update stable IDs rather than append duplicate aggregate text/media. Missing completed content can retain prior presentation with warnings. Questions remain interactive only when currently pending. Unknown blocks retain escaped fallback text; returned HTML is never executed.

## Version 2 — priorities and user value

1. Durable recovery and server-side history — keep work recoverable after browser data loss or a process restart.
2. Budgets, cost summaries and rate limits — understand and control generation spend.
3. Individual accounts and access boundaries — resume privately across devices without sharing a workspace.
4. Searchable media library with durable copies — find results after provider URLs expire.
5. Reusable creative recipes — repeat successful directions with less setup.

## Engineering notes

### Source map and handoff

- `server/index.ts` loads environment settings, constructs the SDK client and starts Express. `server/app.ts` handles routes, streaming and uploads.
- `server/access.ts`, `server/execution.ts` and `server/validation.ts` control workspace access, execution policy and input checks. `server/projection.ts` prepares Agent snapshots.
- `server/model-contract.ts` defines the six supported models. `server/models.ts` handles queue execution and recovery.
- `src/main.tsx` coordinates the studio. `src/PromptComposer.tsx` and `src/ReferenceAttachments.tsx` handle input. `src/AgentOutput.tsx` and `src/MediaResults.tsx` present responses.
- `src/history-writer.ts`, `src/recovery.ts`, `src/model.ts`, `src/output.ts` and `src/HistoryPreview.tsx` cover local checkpoints, recovery, ordered output and thumbnails.

[One-page write-up](WRITEUP.md) · [Validation](VALIDATION.md) · [Pre-merge readiness](READINESS.md) · [Demo](DEMO.md) · [Checklist](CHECKLIST.md) · [Submission draft](SUBMISSION.md)

<details>
<summary>Recovery, cancellation and diagnostics</summary>

Agent commands and answers are stored before dispatch and replay their original body and idempotency key. Before acceptance is known, Retry uses the saved command. Once an ID is saved, recovery reads or observes that execution even if the first snapshot is absent. Damaged output, artifact files and pending inputs are filtered while usable history survives. Pending submissions preserve the saved answer; stale decisions refresh current state rather than invent a replacement.

A confirmed Model submission rejection allows prompt and reference correction before an explicit new send. Model commands mark dispatch started before sending. After that, recovery is GET-only: poll a known request ID, or look up a process-local receipt by the original key. The server prevents a second submission POST during SDK retries. This is local duplicate prevention, not documented provider idempotency. Receipts are capped at 1000 without eviction and are lost on restart; replicas do not share them. An unknown outcome requires checking fal request history before creating a new generation. A crash between marking and dispatch can require review even when nothing was sent.

Model calls have a 30-second connection deadline; observation stops after 15 minutes with manual Resume. Disconnects/timeouts do not stop remote work. Agent cancellation displays the returned snapshot and only cancelled confirms completion. Model queue cancellation returns no status/body through this pinned SDK, so Frame reports requested only; a later missing request does not prove cancellation. Queued work may be removed, running work may still finish and incur charges. Queue COMPLETED can contain a failed result and is not displayed as generation success when an error exists.

401 authentication, generic 403 access denial, explicit 402 credit rejection, and 403 with recognizable credit/account-lock evidence have distinct fixed messages. Diagnostics retain status, source, operation, category and UUID request ID where available. Upstream bodies, credentials, headers, input and stacks are never echoed by the transport error mapper. Missing/invalid credentials and shared-token errors do not establish Agent authorization. Older saved generic messages remain historical; they are not reclassified without evidence.

</details>

<details>
<summary>References, media and browser storage</summary>

Agent uploads support JPEG, PNG, WebP, MP4 and WebM, up to 10 MiB decoded and four references per request. Empty/malformed/noncanonical base64, size and practical signature checks return 400/413. Checks are not full decoding or malware scanning. External URL references must use HTTPS; the server does not fetch arbitrary reference URLs itself. Selecting a local file initiates checking and, when necessary, a storage upload before Send. HTTPS links attach without a file upload. Send remains explicit. The four-reference limit is Frame's application policy. The Agent input type supports image and file content but does not establish a provider maximum of four.

### Reference reuse and recovery

The composer gives each attachment a local ID. It compares file bytes locally using Web Crypto SHA-256, byte length and MIME type. Names and timestamps alone cannot establish equality. Duplicate selections share pending work. Removing an attachment prevents a late result from reattaching it. Removal does not delete a provider object or cancel a transfer that has already started.

A page-local registry permits reuse of up to 32 successful uploads for five minutes from completion. This window is a conservative local policy, not a provider expiry. Entries are pruned on selection. Reuse requires an authenticated Frame-only check at `GET /api/upload/session` against an opaque workspace marker. Changing workspace access clears uploaded attachments and the registry. Reloading starts a new registry. No file digest, file object, binary data or registry is written into history. Existing submitted reference links and frozen commands remain in browser storage for display and recovery.

The installed storage SDK returns a URL without an expiry timestamp. Frame checks known expiry on generated media, labels unknown expiry, and requires uploaded images or video metadata to load before sending. A successful preview cannot guarantee future access. If a preview fails, remove it and check the original source. Refresh generated results through their existing media controls. File verification requires Web Crypto in a secure browser context such as localhost or HTTPS.

Select the file again after a confirmed local or pre-storage rejection. If a request may have reached storage but no usable receipt returned, Frame blocks repeated uploads of those bytes in this page's current workspace session. Check the original upload before starting over. The SDK exposes no documented upload idempotency key or receipt recovery here. This protection does not span reloads, tabs or workspace resets.

`localReferenceMetrics.summary()` in `src/execution-metrics.ts` exposes only in-memory counters, separate from generation measurements. Upload attempts count starts of the local transfer routine, which can fail before a provider call. They do not measure billing.

Media failures, missing files and expired links stay visible. Retry media load reuses the same URL; Refresh reads the existing response/result, not a new generation. Renewal is not guaranteed. History is local to the browser and origin (dev and production ports have separate histories). Clearing browser data loses it. Corrupt conversation structures are ignored; browser storage is not a database or backup. Blocked session storage no longer crashes startup; tokens can remain in page memory.

</details>

<details>
<summary>Security and deployment limits</summary>

The execution policy gates Agent creation and answers (which can resume work) and new Model API submissions. Existing task reads, media refreshes and cancellation remain available with normal workspace access. It does not restrict the Agent's internal model choices. No automatic fallback occurs. Uploads are separate and still transfer files on selection.

Frame shows provider-reported response tokens and conversation-model tokens separately. These scopes may overlap. Estimated, reserved and settled USD amounts are distinct. Missing amounts are unavailable. No billing lookup is performed. Browser locks coordinate same-origin tabs. Server receipts are process-local and cannot guarantee exactly-once execution after a restart. Recover existing IDs before considering a replay.

FAL_KEY is server-only. Access checks run before body parsing; unauthenticated reviewer requests and shared legacy requests without APP_ACCESS_TOKEN are rejected. Reviewer login and the legacy token each gate one shared workspace. They do not create separate reviewer accounts, ownership isolation or spending limits. Use HTTPS when sharing. CORS is not opened to arbitrary origins. Avoid placing tokens in URLs or browser build variables.

Dockerfile builds a long-running Node service; pass secrets at runtime, not in an image. No deployment or Docker runtime test is claimed.

</details>

<details>
<summary>Local execution metrics, shared reads and history checkpoints</summary>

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

</details>
