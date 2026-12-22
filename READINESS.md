# Frame Studio — Review readiness

The [repository](https://github.com/AKJenaX/Frame), [write-up](WRITEUP.md) and [hosted login](https://frame-mbms.onrender.com) are reachable. The [sample walkthrough](DEMO.md) uses bundled artwork.

| Area | Evidence and limitations |
| --- | --- |
| Image workflow | An earlier Agent run displayed a FLUX Schnell image. Two out-of-list attempts were rejected. Hosted generation and live editing remain unverified. |
| Execution policy | Agent-only mode blocks new Direct Model requests. The six-endpoint contract applies only to Direct Model submissions. |
| Recovery | Local tests cover interrupted responses, damaged history and saved answers. Sessions and server receipts are lost on restart. |
| Video | Playback and references are supported. Generation and editing need authorized video endpoints and are planned for Version 2. |

Before sharing a sample-only workspace, set `FRAME_EXECUTION=none` and remove `FAL_KEY` from the service. The execution flag alone leaves uploads available. Check [the handoff list](CHECKLIST.md) before sending.
