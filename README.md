# Frame Studio

Frame is an **AI art-direction workspace** for creating and refining images with the **fal Agent SDK**. Start with a campaign brief, refine a specific image, compare the result with its source, and collect the final selects with a record of why each image was approved.

[Open Frame Studio](https://frame-mbms.onrender.com) · [Run locally](#run-locally) · [Product write-up](WRITEUP.md) · [Demo guide](DEMO.md) · [Validation record](VALIDATION.md)

> **Reviewing Frame?** Sign in with the credentials shared privately and open **Sample conversation** for a walkthrough using bundled artwork.

![Frame Studio desktop workspace with a cinematic mountain scene, campaign controls, a prompt composer, and an inspiration gallery](docs/screenshots/current-studio.jpg)

## Version 1 · What you can do today

- **Create in conversation.** Send a prompt and up to four supported references, follow streamed updates, and answer clarification or approval requests when the agent asks.
- **Work in named campaigns.** Keep separate conversations, a reference image, and **Keep** and **Change** instructions for each campaign. Apply the saved brief to a draft when you want to use it.
- **Refine a specific result.** Use **Reuse prompt** to bring back a request with its references, or choose **Refine** on an image to make it the next edit target. Inspect linked versions and compare an edit beside its source.
- **Make final selections.** Approve images in the viewer, add decision notes, and export eligible images as a ZIP.
- **Pick up interrupted work.** Reopen browser history, check accepted requests by ID, and request cancellation when available.

## Version 2 · What comes next

1. **Durable campaign history and saved media.** Restore briefs, conversations, and selections across devices and keep approved files available after provider links expire.
2. **Usage visibility and spending controls.** Show what an execution used and let workspace owners set clear budgets.
3. **Video generation and editing.** Extend the review and refinement workflow to motion when approved models are available.

## A campaign from brief to selects

The screenshots below are from the current local build. The Alpine Pavilion campaign uses synthetic conversation records and bundled artwork, with a local color treatment for the edited example. The captures were made with execution disabled and no provider calls.

### 1. Save the direction

Open **Campaigns** to create a workspace. In **Campaign brief**, choose an attached image as a reference and write what to keep and what to change. **Save brief** stores the direction for that campaign. **Apply to draft** adds it to an editable draft.

![Campaign brief dialog with the pavilion reference, Keep and Change instructions, and Apply to draft](docs/screenshots/current-campaign-brief.jpg)

### 2. Keep the history of each decision

Open **Campaign brief at send time** under an earlier request to see the saved direction from that moment. Later edits to the campaign brief leave the snapshot intact. The prompt and attachments above the snapshot show what was submitted.

![An expanded send-time campaign brief under the saved pavilion request](docs/screenshots/current-brief-snapshot.jpg)

### 3. Compare an edit with its source

Choose **Inspect** on an image, then **Compare with source** when the result has a linked edit target. **Version history** shows related results and where each edit started.

![The artwork viewer comparing the source pavilion with the warmer edit and showing version history](docs/screenshots/current-version-comparison.jpg)

### 4. Approve and deliver

Choose **Approve** in the artwork viewer. Open **Approved selects** to record why the image made the cut, remove it from the set, or export the eligible images to a ZIP. Export requires available images from supported fal media hosts. Briefs and notes stay in Frame.

![Approved selects dialog with a pavilion thumbnail and a saved approval note](docs/screenshots/current-approved-selects.jpg)

<details>
<summary>Reviewer login and mobile workspace</summary>

<table>
  <tr>
    <th>Reviewer login</th>
    <th>Mobile studio · 390 px viewport</th>
  </tr>
  <tr>
    <td><img src="docs/screenshots/current-reviewer-login.jpg" width="690" alt="Empty reviewer login form against the cinematic mountain scene"></td>
    <td><img src="docs/screenshots/current-mobile.jpg" width="245" alt="Mobile Frame Studio with the welcome scene, campaign controls, and composer"></td>
  </tr>
</table>

</details>

## Run locally

Use **Node.js 22.22.0 or newer** and npm. For a sample-only walkthrough, leave `FAL_KEY` unset and set `FRAME_EXECUTION=none` in an ignored root `.env`.

```sh
git clone https://github.com/AKJenaX/Frame.git
cd Frame
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). Local development without reviewer settings opens directly into Studio. Use **Sample conversation** to inspect an illustrative result, then **Try this prompt** to open an editable draft. The sample campaign in the screenshots is a documentation fixture. The app ships with the separate built-in sample conversation.

For development, stop the built server and run `npm run dev`. Vite serves the UI on port 5173 and proxies `/api` to Express on port 3001. Run `npm test` for automated checks. `npm run build` checks TypeScript and writes the server to `build/` and the frontend to `dist/`.

## How it works

```mermaid
flowchart LR
    A["React Studio"] --> B["Browser request checkpoint"]
    B --> C["Express access and execution checks"]
    C --> D["Durable submission receipt"]
    D --> E["fal Agent SDK or explicitly selected Direct Model API"]
    E --> F["Agent snapshots or model task status"]
    F --> A
```

React 19, TypeScript, and Vite power the UI. Express 5 serves the built app and same-origin APIs. The server uses `@fal-ai/client@1.11.0-alpha.4`.

| Area | Source |
| --- | --- |
| Drafts, submission, and conversation state | [`src/main.tsx`](src/main.tsx) · [`src/recovery.ts`](src/recovery.ts) |
| Campaigns, briefs, version lineage, and export | [`src/campaign-workspaces.ts`](src/campaign-workspaces.ts) · [`src/campaign-brief.ts`](src/campaign-brief.ts) · [`src/artwork-index.ts`](src/artwork-index.ts) · [`src/campaign-export.ts`](src/campaign-export.ts) |
| Provider APIs and reviewer access | [`server/app.ts`](server/app.ts) · [`server/models.ts`](server/models.ts) · [`server/reviewer-auth.ts`](server/reviewer-auth.ts) |
| Persistent submission receipts | [SQLite](server/submission-receipts.ts) · [PostgreSQL](server/postgres-receipts.ts) |

Creative agent follow-ups carry the previous Agent response ID, and Express streams snapshots as NDJSON. Direct Model mode sends a job to a model the user explicitly selects. An Agent failure never switches modes automatically.

Frame records a receipt before submitting and saves the accepted task ID before returning it. If acceptance is uncertain and the ID was never recorded, Frame blocks a duplicate submission with the same key and points the user to fal request history. Closing a stream leaves the provider task running. Campaigns, brief snapshots, history, and approval notes live in the browser and remain there after logout.

## Hosting and configuration

Keep provider and reviewer credentials in the server environment. For a Render Web Service, use `npm ci && npm run build` to build and `npm start` to serve the frontend and API together.

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Set `production` for hosting. Production requires reviewer authentication over HTTPS. |
| `HOST`, `PORT` | Local defaults are `127.0.0.1:3001`. On Render bind to `0.0.0.0` and use the assigned port. |
| `REVIEWER_ORIGIN` | Public HTTPS origin of the service, without a path, query, or fragment. |
| `REVIEWER_USERNAME` | Case-sensitive login ID for the shared reviewer account. |
| `REVIEWER_PASSWORD_HASH` | Hex-encoded 16-byte salt and 64-byte scrypt digest separated by a colon. Parameters are `N=32768`, `r=8`, `p=3`, and a 64 MiB maximum memory setting. |
| `FRAME_EXECUTION` | Choose `none`, `agent`, `model`, or `both` for new execution. The default is `both`. Set it explicitly for a hosted workspace. |
| `FAL_KEY` | Server-only provider credential. Leave unset for sample-only review. |
| `FRAME_RECEIPTS_PATH` | Private SQLite receipt file. The local default is `.frame-data/submissions.sqlite`. Hosted SQLite requires a persistent volume. |
| `FRAME_RECEIPTS_DATABASE_URL` | Server-only Neon PostgreSQL URL for receipts. Takes precedence over SQLite. Omit this variable entirely to use SQLite. |
| `APP_ACCESS_TOKEN` | Legacy gate for shared development without reviewer login. |

Use one instance for reviewer sessions, which expire after eight hours and are cleared by a restart. Hosted SQLite must live outside the served directories. `GET /api/health` reports local configuration and execution policy. It does not check receipt storage, fal authorization, or credits.

### Receipts on Render Free

Set `FRAME_EXECUTION=none` while configuring a dedicated Neon database. In the Render service's **Environment** settings, add its direct PostgreSQL connection URL as `FRAME_RECEIPTS_DATABASE_URL`. Turn off **Connection pooling** in Neon's connection dialog. Frame maintains a small connection pool itself and sets a server-side statement timeout when connecting. Frame verifies TLS and initializes the receipt table at startup. A storage failure blocks new submissions. Frame never switches from PostgreSQL to SQLite when PostgreSQL is configured.

Keep using the same database across redeploys. Existing SQLite receipts are not copied to PostgreSQL. Before switching an existing workspace, recover outstanding requests against the original store and preserve that database. The receipts database contains request digests and task metadata. Campaign content and artwork remain in their existing locations.

For a provider-free integration test, point `FRAME_TEST_POSTGRES_PORT` at a disposable PostgreSQL instance on loopback with database `frame_receipts_test` and the `postgres` user. Run `npm test` to include the PostgreSQL claim race and app restart tests. The tests use synthetic Agent and Model responses.

Selecting a local file can upload it immediately, before **Send**. Frame limits each file to 10 MiB and checks signatures for JPEG, PNG, WebP, MP4, and WebM. HTTPS references attach without uploading a file. `FRAME_EXECUTION=none` blocks new submissions and Agent answers. For provider-free review, also leave `FAL_KEY` unset to block uploads and existing task operations.

## Live validation and limits

A controlled hosted Agent SDK run returned and displayed one FLUX Schnell image. An earlier successful run also reported two rejected model attempts. The [six-model allowlist](server/model-contract.ts) is enforced by Direct Model mode. Frame cannot guarantee that the Agent SDK will restrict its internal routing to that same list.

The campaign screenshots document the current local workflow. Live iterative editing, video generation, uploads, cancellation, billing, and browser ZIP export from live fal media have yet to be independently verified for this version. The [validation record](VALIDATION.md) describes the assignment checks and their scope.
