# Frame — V7 readiness

**Ready for local code review. Merge and submission are pending.** The [validation record](VALIDATION.md) covers local tests, type checks, the build and historical provider evidence.

| Version 1 area | Evidence and boundary |
| --- | --- |
| Conversational creation | Agent streaming, ordered operations and media implemented. One earlier real FLUX Schnell image was rendered. Two other model attempts were rejected. |
| Model selection | Direct Model mode enforces six image endpoints. Strict Agent routing remains unresolved. No automatic fallback. |
| Editing and media | Reference reuse, image inspection and video playback implemented. Live iterative editing, uploads and video generation remain unverified for V7. |
| Recovery | Local tests cover damaged history, accepted IDs, answers, rejection handling and result refresh. Browser history and process receipts have limited lifetimes. |
| Access and costs | Server credentials and shared access gate. Live billing and cancellation remain unverified. |

## Before release

1. If every operation must stay within the six IDs, restrict new execution to direct Model mode. Obtain routing assurance before any further Agent test under that constraint. Direct execution cannot demonstrate Agent compliance.
2. Review the stabilization diff and smoke-test V7 with the illustrative sample on desktop and mobile. Replace the README screenshot TODO with genuine V7 captures.
3. Confirm reviewer access and the exact reviewed revision before sending the [submission draft](SUBMISSION.md).

V7 has no live sign-off. Version 2 priorities are described in the [write-up](WRITEUP.md). Durable history, budgets and individual accounts remain future work.
