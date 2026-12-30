# Frame Studio · Validation

## Hosted Agent SDK workflow

[Watch the 3:27 demo](https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link) · [Repository video](docs/demo/frame-studio.mp4) · [Captions](docs/demo/frame-studio.srt)

At **1:27**, the video shows saved results from a completed Creative Agent conversation on the deployed Frame application. The walkthrough recreates the shorter draft to explain refinement. Both images came from the hosted run.

| Request | Reported model | Observed result |
| --- | --- | --- |
| 1 · Create | `fal-ai/flux/schnell` | Frame displayed an amber perfume bottle on a sandstone plinth against a warm ivory background. |
| 2 · Refine | `google/nano-banana-2.1/edit` | The first image was the edit target in the same conversation. Frame displayed the sage-background version and showed both images in **Compare with source**. |

The run used one generation and one refinement without retries or a Direct Model fallback. The bottle and plinth stayed visually aligned. The original contained unwanted lettering despite the no-text instruction. The edit addressed the background only.

The **Alpine Pavilion** campaign at 2:18 uses local fixtures. The built-in **Sample conversation** uses bundled artwork. Neither is evidence of a live model call.

## Local checks at `3ac14d1`

The documentation review used Node.js 24.24.0 and synthetic provider responses. No new generation was submitted.

| Check | Result |
| --- | --- |
| Automated suite under `server/*.test.ts` | 217 tests discovered, 215 passed, 0 failed, 2 skipped |
| Frontend and server TypeScript | Both passed with `--noEmit` |
| PostgreSQL integration | The concurrent claim and restart tests were skipped because no disposable PostgreSQL fixture was configured for this run. See [test setup](README.md#receipts-on-render-free). |

The [receipt tests](server/submission-receipts.test.ts) include SQLite reopening and duplicate prevention. Production uses a configured PostgreSQL database or a private SQLite file on persistent storage. Receipts retain submission metadata and accepted IDs. Browser history and in-memory reviewer sessions have separate lifetimes.

## Earlier release checks

### Creative workspace and recovery release

The release candidate on frame/persistent-submission-receipts passed 195 tests, the frontend and server TypeScript checks, and the production build. Local route tests used fake provider clients to verify edit-target payloads, durable receipt recovery after reopening the database, and rejection of duplicate submissions. In the built studio, the inspiration prompt, keyboard artwork selection, viewer, and both refinement choices worked with illustrative local artwork. The short mobile view had no horizontal overflow.

That local backend ran without a provider key and reported both execution paths disabled. The release used SQLite for persistent receipts. [PostgreSQL support](server/postgres-receipts.ts) was added later.

### Submission checks at `3fb0618`

At application revision `3fb0618`, 172 tests passed with no failures or skips on Node 24.24.0. Both TypeScript checks, server compilation and the Vite production build passed. Tests used local fixtures. Public checks reached the GitHub repository, write-up and hosted login page. These checks establish neither provider authorization nor live generation.

Version 1 focuses on images. The approved endpoints exclude video generation and editing, which are planned for Version 2. See [historical evidence](#historical-evidence) for the earlier Agent run and its routing limitations.

## Archived V7 validation

### Pre-merge checks

Local working tree on `frame/studio-v7` based on `0a51b2c`. These checks used synthetic data and local fixtures. No provider operations were run.

| Check | Result |
| --- | --- |
| Recovery, output, Model and efficiency tests | 68 passed |
| Full suite under `server/*.test.ts` | 166 passed, 0 failed, 0 skipped |
| Frontend and server TypeScript checks | Both passed with no emit |
| Production build | Server compilation and Vite client build passed |

The focused tests are part of the full count. Tests ran through Node with `--import tsx --test`. The build stages ran separately with Vite's `envFile: false` to avoid reading local environment files. See [README](README.md) for normal development and build commands.

## Recovery regression coverage

- Null output, malformed operations and invalid message parts leave valid text and media visible.
- Damaged cached output and file arrays retain usable siblings. Thumbnail selection skips invalid entries.
- Malformed approval targets, decisions, questions and options cannot become active controls. A waiting response can be refreshed.
- Accepted Agent IDs survive a missing or damaged snapshot. Model tasks with damaged media use the existing task path with no submission body.

An initial full run exposed an exception on a known Model task. Returning its read-only path restored the existing observation contract. The results above are from the passing rerun.

## Historical evidence

One earlier controlled Agent SDK creation returned HTTP 202. Its stream returned HTTP 200 and delivered 15 snapshots. Frame displayed one real `fal-ai/flux/schnell` image. The same response attempted `google/nano-banana-3` and `bytedance/seedream/v5.5/text-to-image`. Both were rejected. No second creation or automatic fallback was used. Charges for the rejected attempts are unknown.

Earlier local browser fixtures exercised a 390px layout, image reuse, diagnostics, clarification, cancellation display and synthetic WebM playback. Those observations predate this stabilization pass. No fresh browser or native-device check was performed here.

## Open verification

The hosted conversation confirms one successful generation and one linked edit. It does not establish a strict six-model restriction on Agent routing. Only Direct Model enforces the [six-model contract](server/model-contract.ts) on new submissions. The earlier rejected attempts described above occurred in a separate run.

The recorded workflow did not independently verify provider uploads, billing, cancellation, live clarification or approval requests, Direct Model execution or ZIP export from live media. Video generation and editing are outside Version 1.
