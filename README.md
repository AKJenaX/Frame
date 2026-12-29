# Frame Studio

Frame is a conversational workspace for creating and refining images with the **fal Agent SDK**. A designer can return to a brief, see which references shaped a result and continue from a specific image without reconstructing the conversation.

**[Launch Frame Studio ↗](https://frame-mbms.onrender.com)** · [Try it locally](#prerequisites-and-setup) · [Product write-up](WRITEUP.md) · [Demo guide](DEMO.md) · [Validation record](VALIDATION.md)

> **Reviewer access required.** Use the credentials shared separately and open **Sample conversation** for a walkthrough. Live generation on this deployment remains unverified.

## Version 1 — Image creation and refinement

- **Create in conversation.** Send a brief to the fal Agent SDK, follow streamed progress and respond to questions or approval requests.
- **Review results.** Inspect images alongside the original prompt and any failed operations.
- **Refine a draft.** Reuse a prompt or select a specific image to refine. Attach up to four supported photos, videos or HTTPS links.
- **Return to work.** Reopen browser history, resume an accepted task by ID or request cancellation.
- **Share a review workspace.** A reviewer login protects the hosted studio and its provider APIs.

## Campaign workspaces

- Create named campaigns with separate conversations, briefs, version history and approved sets. A saved brief can include a reference image and Keep/Change instructions. Apply it explicitly to a draft before sending.
- Open **Campaign brief at send time** beneath a request to see the saved brief from that moment. The snapshot is local context. The prompt and attached references determine what Frame submits.
- Inspect an edit beside its source, then approve images and add notes from **Approved selects**. Deleting a conversation removes its approvals and notes from the campaign set after confirmation.
- Campaigns, notes and history are stored in the current browser. **Export ZIP** downloads the approved images from supported fal media hosts while their links are available. Notes and brief snapshots stay in Frame.

## Version 2 — Priorities

1. **Durable campaign history** — Restore campaign conversations and saved media across devices or after losing browser data.
2. **Spending controls** — Show usage and enforce budgets and rate limits to prevent unexpected charges.
3. **Video generation and editing** — Animate a selected image or revise a clip when approved video models are available.
4. **Individual accounts** — Keep each creator’s work private and available across devices.
5. **Searchable media library** — Find and reopen saved artwork after provider links expire.

## Screenshots

![Frame Studio with the Mountain passage scene, Creative agent composer and inspiration gallery](docs/screenshots/studio-home.jpg)

These captures show the local production build without a fal key, so the studio displays **Server not configured** or **Setup needed**. The sample conversation uses bundled artwork.

<table>
  <tr>
    <th width="65%">Reviewer login</th>
    <th width="35%">Mobile studio</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/reviewer-login.jpg" alt="Reviewer sign-in form against the mountain landscape"></td>
    <td rowspan="3"><img src="docs/screenshots/studio-mobile.jpg" alt="Studio at 390 pixels wide with the scene selector, composer and inspiration cards"></td>
  </tr>
  <tr>
    <th>Sample conversation</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/sample-conversation.jpg" alt="Illustrative perfume campaign with the original brief and a preview of an amber bottle"></td>
  </tr>
</table>

## Technology stack

React 19, TypeScript, Vite and Lucide power the interface. Node.js and Express 5 serve the app and API. The server uses `@fal-ai/client@1.11.0-alpha.4`, Zod for input validation and dotenv for local configuration. Tests use Node’s test runner with tsx.

## Architecture

```text
Request   React → local checkpoint → Express access and policy checks → fal Agent SDK
Response  Agent snapshots → Express NDJSON stream → conversation, media and history
```

[`src/main.tsx`](src/main.tsx) saves each request before sending it. [Express](server/app.ts) creates an Agent response, returns the accepted ID and streams updates. Follow-ups carry the previous response ID. [Recovery](src/recovery.ts) reconciles snapshots, and [media cards](src/MediaResults.tsx) render the returned files. A completed response can still contain failed operations or unavailable media.

## Prerequisites and setup

Use **Node.js 22.22.0 or newer** and npm. For a local sample, start with a fresh clone and leave `FAL_KEY` unset.

```sh
git clone https://github.com/AKJenaX/Frame.git
cd Frame
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). With no reviewer settings and outside production mode, local access needs no login. For development, stop the built server and run `npm run dev`. Vite serves [the frontend](http://127.0.0.1:5173) and proxies `/api` to Express on port 3001.

Run `npm test` for the automated suite. `npm run build` checks TypeScript, compiles Express to `build/` and bundles the frontend into `dist/`.

## Environment configuration

Use an ignored root `.env` for local settings or the host’s server environment for deployment. Existing process variables take precedence. Restart the server after changes.

| Variable | Purpose |
| --- | --- |
| `FAL_KEY` | Server-only credential for authorized fal operations. Omit for sample-only review. |
| `FRAME_EXECUTION` | Set `none` for review or `agent` for authorized Agent-only creation and answers. Omitting it enables both paths by default. Unknown values block new execution. |
| FRAME_RECEIPTS_PATH | Private SQLite file for submission receipts. Local default is .frame-data/submissions.sqlite. Required for new submissions in production. |
| `NODE_ENV` | Production mode requires valid reviewer configuration and HTTPS. |
| `REVIEWER_USERNAME` | Exact, case-sensitive login ID for the shared reviewer account. |
| `REVIEWER_PASSWORD_HASH` | Hex-encoded 16-byte salt and 64-byte scrypt digest separated by a colon. Use N=32768, r=8, p=3 and 64 MiB maximum memory. |
| `REVIEWER_ORIGIN` | Exact public HTTPS origin, including a nonstandard port if used. Omit paths, queries and fragments. |
| `HOST`, `PORT` | Express defaults to `127.0.0.1:3001`. On Render bind to `0.0.0.0` and use the assigned port. |
| `APP_ACCESS_TOKEN` | Legacy access gate for shared development without reviewer login. Production uses reviewer sessions. |

Agent-only policy blocks new Direct Model submissions. No Agent error triggers an automatic fallback. **Execution policy does not disable uploads, existing task reads or cancellation.** For provider-free review, combine `FRAME_EXECUTION=none` with an absent `FAL_KEY`.

### Submission recovery

Frame writes a receipt before calling either provider path and saves the accepted ID before returning it. Recovery looks up that ID and checks the existing task. If the ID was never recorded, including a crash after provider acceptance but before the receipt update, Frame blocks resubmission and directs you to fal request history. The database stores submission keys, request digests, task IDs and sanitized failure details without storing prompts, attachment URLs or fal credentials. Receipts from older processes that only kept them in memory cannot be recovered from this database.

On Render, set FRAME_RECEIPTS_PATH to a file on a mounted persistent disk outside the public asset directories. Keep the same disk and path across releases and run one service instance. A path on Render's ephemeral filesystem will not survive redeployment. If the database is unavailable or the production path is unset, Frame refuses new generation submissions and Agent answers. Keep the receipt database private and backed up. Frame does not discard receipts automatically to make room for new requests.

## Usage

1. On a hosted instance, sign in with the privately supplied reviewer credentials. Open **Sample conversation**, inspect the artwork and select **Try this prompt** to load an editable draft.
2. For authorized live use, select **Creative agent**, describe the image and choose **Send**. Selecting a local file can upload it to fal immediately, before Send. HTTPS references attach without a file upload.
3. Follow progress in the thread and respond to any questions. Inspect the returned artwork or choose **Refine this image**, describe the change and send the follow-up.
4. If the connection drops, resume the saved task before starting another request. Disconnecting does not cancel a running job.

![An editable inspiration prompt with the HTTPS reference field and media type selector open](docs/screenshots/reference-composer.jpg)

## Security and operations

- Keep provider credentials out of frontend variables, Git and reviewer instructions. Use the built Express service for hosted review.
- Run one instance. Sessions expire after eight hours. Restarts discard reviewer sessions. Submission receipts survive restarts when the configured SQLite file is on persistent storage. Logging out leaves browser history on that device.
- Frame checks file signatures and limits each upload to 10 MiB. Supported formats are JPEG, PNG, WebP, MP4 and WebM. Provider URLs may expire or remain accessible to anyone with the link.
- `GET /api/health` reports local configuration and execution policy. It does not verify provider access or credits. Frame has no spending cap.

## Current limitations

One historical Agent run displayed a real FLUX Schnell image. Two other model attempts in that response were rejected. Their cost is unknown. The [six-model contract](server/model-contract.ts) applies only to the separate Direct Model path. Agent routing is unconstrained by that list, which contains no video endpoint.

Current production generation, iterative editing, video generation, provider uploads, cancellation and billing remain unverified. Video playback support alone does not establish live generation access.

## Project status

Frame is a product engineering assignment for **GoStudio.ai**. The studio can be reviewed locally with the bundled sample. Live evaluation depends on provider authorization and permitted model routing. The [one-page write-up](WRITEUP.md) covers scope, trade-offs and next priorities.
