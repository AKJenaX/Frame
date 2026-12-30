# Frame Studio

**Frame is an AI art-direction workspace built with the fal Agent SDK.** Create an image in conversation, refine a specific result, compare versions side by side and record why you chose the final image.

[Open Frame Studio](https://frame-mbms.onrender.com) · [Watch the demo (3:27)](https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link) · [Product write-up](WRITEUP.md) · [Run locally](#run-locally) · [Architecture](#how-it-works)

## Demo · One bottle, two backgrounds

> Keep the bottle, camera angle and sandstone plinth. Change only the warm ivory background to muted sage green.

<a href="https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/frame-studio-cover.jpg">
    <img src="docs/demo/frame-studio-preview.gif" width="960" alt="Open the full Frame Studio demo. An amber perfume bottle is refined from an ivory backdrop to sage green, then compared with its source.">
  </picture>
</a>

**[Watch on Google Drive (3:27)](https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link)** · [Download MP4 (18.3 MB)](docs/demo/frame-studio.mp4?raw=true) · [English subtitles](docs/demo/frame-studio.srt)

The preview above is silent. The full 1080p video includes narration and captions.

In one conversation on the deployed studio, the Agent created the original with **FLUX Schnell** and refined it with **Nano Banana 2.1 Edit**. Compare the cap and the edge of the plinth. They still line up after the background change. The label still has unwanted lettering, so the image needs another pass before publication.

<details>
<summary>Video chapters</summary>

| Time | What to look for |
| --- | --- |
| 0:00 | The fragrance brief and the two versions |
| 0:23 | Reviewer login, inspiration prompts and reference attachments |
| 1:14 | How Frame sends a request to the fal Agent SDK and streams updates |
| 1:27 | The hosted results, a recreated refinement draft and the comparison |
| 2:18 | Campaign briefs and approval notes in the **Alpine Pavilion** sample |
| 2:50 | How Frame checks an interrupted request before starting another |
| 3:09 | Why image refinement shipped first and which features can wait |

</details>

### Try the studio without spending credits

Sign in with the reviewer credentials shared privately. Open **Sample conversation**, inspect the bundled artwork, then choose **Try this prompt** to edit the draft. Leave it unsent and skip file selection. Selecting a local file can start an upload immediately.

Each browser has its own history. The built-in sample is available to everyone who signs in, while the recorded campaign stays in the browser that created it.

## Version 1 · What you can do today

The first priority was making a small, precise revision easy. A designer should be able to point to one result, say what must stay the same, and judge the edit against its source.

- **Create in conversation.** Send a prompt with up to four references, follow streamed updates and answer questions or approval requests when the Agent asks.
- **Set a direction.** Give each campaign a name, a reference image and separate **Keep** and **Change** instructions. Each request preserves the brief as it stood when sent.
- **Refine a specific result.** Choose **Refine** to attach an edit target, or **Reuse prompt** to bring back the earlier wording and references. Review the draft before sending.
- **Review and deliver.** Inspect linked versions side by side, approve images, record decision notes and export eligible selects as a ZIP.
- **Recover interrupted work.** Reopen a conversation, check an accepted request by ID or request cancellation when available.

## Version 2 · What comes next

| Priority | Planned work | Why it matters |
| --- | --- | --- |
| 1 | Cross-device campaign history and durable media storage | Clearing browser data or losing a provider link can break the record of a campaign. |
| 2 | Usage reporting and workspace budgets | Designers need to understand spending before committing to more iterations. |
| 3 | Video generation and editing | The six approved models cover images only. Video references are supported today, while motion work needs approved video models. |

## A campaign from brief to selects

![Frame Studio with the mountain scene, prompt composer, campaign controls and inspiration gallery](docs/screenshots/current-studio.jpg)

**Sample campaign · Alpine Pavilion.** These local screenshots use synthetic conversation records, bundled artwork and a local color adjustment. Execution was disabled during capture. The built-in sample uses different artwork.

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

<a id="prerequisites-and-setup"></a>

## Run locally

Use **Node.js 22.22.0 or newer** and npm. For the sample walkthrough, leave `FAL_KEY` unset and put `FRAME_EXECUTION=none` in an ignored `.env` at the project root. No external database is needed for local use.

```sh
git clone https://github.com/AKJenaX/Frame.git
cd Frame
npm ci
npm run build
npm start
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001). Local development without reviewer settings opens directly into Studio. Choose **Sample conversation** to get started.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite on port 5173 and Express on 3001. Stop the built server first. Vite proxies `/api` to Express. |
| `npm test` | Run automated tests with synthetic provider responses. See [PostgreSQL testing](#receipts-on-render-free) for the optional integration tests. |
| `npm run build` | Check frontend TypeScript, compile the server to `build/` and bundle the UI to `dist/`. |
| `npm start` | Serve the built frontend and API from the same Express process. |

## How it works

React 19 and TypeScript handle the workspace. Express 5 owns reviewer sessions, execution policy, submission receipts and the server-side `@fal-ai/client@1.11.0-alpha.4` integration.

```mermaid
flowchart TD
    A["Studio saves the draft request and key"] --> B["Express checks access, policy and input"]
    B --> C{"Claim submission receipt"}
    C -->|New Agent request| D["fal Agent SDK"]
    C -->|New Direct Model request| E["Allowlisted model queue"]
    C -->|Existing key| F["Look up the previous outcome"]
    D --> G["Record accepted response or task ID"]
    E --> G
    G --> H["Stream Agent snapshots or check model status"]
    F -->|Accepted ID| H
    F -->|Uncertain| I["Stop and check provider history"]
    H --> J["Show progress, questions, artwork and errors"]
```

### Two execution modes

- **Creative Agent** carries conversation context through `previous_response_id`. Express calls `agent.responses.create`, saves the accepted ID and streams snapshots from `agent.responses.stream` to the browser as newline-delimited JSON. The Agent can ask questions and choose tools.
- **Direct Model** runs a job on an explicitly selected endpoint. The server enforces the [six-model list](server/model-contract.ts) for this mode. An Agent failure never triggers a switch to Direct Model.

### What survives an interruption

| Location | What it keeps | Limit |
| --- | --- | --- |
| Browser | Conversation history, request checkpoints, campaign briefs, versions and approval notes | Survives logout in the same browser. Clearing site data can remove it. |
| SQLite or PostgreSQL | Submission keys, request digests and accepted task metadata | Lets Frame look up accepted work after a restart. It cannot reconstruct an entire campaign. |
| Provider media storage | Images and other media reached through URLs | Links can expire. Export important images while they are accessible. |

Closing the stream leaves provider work running. Use **Resume** to check the existing task. If Frame cannot establish whether a submission was accepted, it blocks another submission with the same key. Check fal request history before starting a new request.

<details>
<summary>Source map</summary>

| Area | Source |
| --- | --- |
| Composer, conversation and recovery | [PromptComposer.tsx](src/PromptComposer.tsx) · [main.tsx](src/main.tsx) · [response-stream.ts](src/response-stream.ts) · [recovery.ts](src/recovery.ts) |
| Campaigns and briefs | [campaign-workspaces.ts](src/campaign-workspaces.ts) · [campaign-brief.ts](src/campaign-brief.ts) |
| Artwork, comparison and export | [ArtworkViewer.tsx](src/ArtworkViewer.tsx) · [artwork-index.ts](src/artwork-index.ts) · [campaign-export.ts](src/campaign-export.ts) |
| Server, execution and reviewer access | [app.ts](server/app.ts) · [execution.ts](server/execution.ts) · [models.ts](server/models.ts) · [reviewer-auth.ts](server/reviewer-auth.ts) |
| Persistent receipts | [SQLite](server/submission-receipts.ts) · [PostgreSQL](server/postgres-receipts.ts) |

</details>

## Hosting and configuration

For a Render Web Service, build with `npm ci && npm run build` and start with `npm start`. Keep credentials in server environment variables. Never put them in `VITE_*` variables or in the repository.

For production submissions, configure **one persistent receipt store**. Use `FRAME_RECEIPTS_DATABASE_URL` for PostgreSQL or set `FRAME_RECEIPTS_PATH` on a persistent volume. The automatic local SQLite path only applies outside production.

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

### Uploads and execution policy

Selecting a local file can upload it immediately, before **Send**. Frame limits each file to 10 MiB and checks signatures for JPEG, PNG, WebP, MP4, and WebM. HTTPS references attach without uploading a file. `FRAME_EXECUTION=none` blocks new submissions and Agent answers. For provider-free review, also leave `FAL_KEY` unset to block uploads and existing task operations.

## Live validation and limits

| Evidence | Scope |
| --- | --- |
| [Recorded hosted workflow](docs/demo/frame-studio.mp4) | The deployed Creative Agent returned and displayed a `fal-ai/flux/schnell` image and a `google/nano-banana-2.1/edit` refinement in one conversation. Both appeared in **Compare with source**. |
| [Earlier development run](VALIDATION.md#historical-evidence) | A separate Agent run produced an image alongside two rejected model attempts. Those attempts belong to the earlier run only. |
| Local walkthrough | The Alpine Pavilion screenshots show campaign controls with sample data. They do not establish live provider behavior. |

**Model routing remains a limitation.** The Agent can attempt models outside the six approved endpoints. A requested model name in a prompt does not enforce that list. Only Direct Model enforces the [server-side contract](server/model-contract.ts).

The recorded run does not verify provider uploads, cancellation, billing, Direct Model execution or ZIP export from live media. Video creation and editing remain outside Version 1.

See the [one-page write-up](WRITEUP.md) for feature priorities, the [demo guide](DEMO.md) for a walkthrough without generation, and the [validation record](VALIDATION.md) for the scope of each check.
