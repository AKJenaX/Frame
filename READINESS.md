# Frame Studio · Review readiness

[Hosted studio](https://frame-mbms.onrender.com) · [Video demo (3:27)](https://drive.google.com/file/d/1fGpH7XVzD-m3Uf2O8QWrOhVjdwxWnPpg/view?usp=drive_link) · [Product write-up](WRITEUP.md) · [Validation](VALIDATION.md)

## What a reviewer can check

| Area | Evidence and limits |
| --- | --- |
| Image creation and editing | The demo shows two results from the deployed Creative Agent in one conversation. FLUX Schnell generated the source and Nano Banana 2.1 Edit refined it. |
| Studio walkthrough | The [sample guide](DEMO.md) uses bundled artwork and requires no generation. The recorded conversation belongs to the original browser. |
| Campaign tools | Local examples show saved briefs, historical snapshots, version comparison and approval notes. Campaign history stays in the browser. |
| Recovery | Submission receipts persist in PostgreSQL or a private SQLite file on persistent storage. Reviewer sessions are in memory, so a restart requires signing in again. A receipt can recover an accepted ID but cannot restore an entire campaign. |
| Model routing | Agent-only execution disables new Direct Model jobs. It does not restrict the Agent’s internal model choices. Only Direct Model enforces the [six approved IDs](server/model-contract.ts). |
| Video | Frame accepts supported video references. Video generation and editing are planned for Version 2. |

## Before inviting reviewers

Share the reviewer ID and password privately. Follow the [handoff checklist](CHECKLIST.md) and confirm the intended execution policy. A reviewer who can submit a live request may consume provider credits.

For a strictly sample-only deployment, set `FRAME_EXECUTION=none` and leave `FAL_KEY` unset. The execution flag alone leaves uploads and existing task operations available when a provider key is configured. The health endpoint reports configuration only.
