# Frame — Validation

## Creative workspace and recovery release

The release candidate on frame/persistent-submission-receipts passed 195 tests, the frontend and server TypeScript checks, and the production build. Local route tests used fake provider clients to verify edit-target payloads, durable receipt recovery after reopening the database, and rejection of duplicate submissions. In the built studio, the inspiration prompt, keyboard artwork selection, viewer, and both refinement choices worked with illustrative local artwork. The short mobile view had no horizontal overflow.

The local backend ran without a provider key and reported both execution paths disabled. These checks do not establish hosted generation, model routing compliance, or a provider's interpretation of the edit target. Production submission recovery requires FRAME_RECEIPTS_PATH on a private persistent disk.

## Submission checks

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

**V7 has not completed live verification.** Strict six-model routing in Agent mode remains unresolved. The direct Model API enforces the six IDs in `server/model-contract.ts` for new requests. The contract does not establish account access or live queue success.

Live iterative editing, video generation, provider uploads, billing, cancellation, questions, approvals and direct Model execution remain independently unverified for this release. Video is outside the six-model contract. A configured server, sample artwork and automated fixtures do not demonstrate live access.
