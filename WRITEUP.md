# Frame Studio — Product engineering write-up

A designer might ask, “Keep the bottle and composition, but soften the light.” The difficult part is knowing which image, prompt and references that instruction belongs to. I built Frame around that follow-up.

## Version 1 — What’s implemented

- **Conversation.** The fal Agent SDK receives the brief and prior response ID. The thread shows streamed progress, clarification questions and approvals.
- **Results.** Image cards and playable video previews sit beside the request and any failed operations.
- **Refinement.** Choose an image, reuse a prompt or attach up to four photos, videos or HTTPS links. Review the draft before sending.
- **Recovery.** Reopen browser history, resume an accepted task by ID or request cancellation.
- **Reviewer access.** A shared login protects the hosted studio and provider APIs.

## Version 2 — Priorities

1. **Durable history and recovery** — Restore accepted jobs after restarts or browser data loss.
2. **Spending controls** — Show usage and enforce budgets and rate limits to avoid surprise charges.
3. **Individual accounts** — Keep projects private while creators move between devices.
4. **Searchable media library** — Retrieve saved artwork after provider links expire.
5. **Reusable briefs** — Repeat a campaign’s prompts and reference combinations without rebuilding them.

## Why I chose this scope

I prioritized the path from a first brief to a specific revision. **Refine this image** attaches the selected result and leaves the instruction editable. The designer can check the source before committing to another generation. Local files can upload on selection, so the composer explains that separately from Send.

A dropped connection can leave paid work running. Frame saves the request before dispatch and checks an accepted response by ID. Browser storage kept setup simple, but losing that data can break the link to a running job. That risk puts durable recovery first.

## What I learned

One controlled Agent run displayed a real FLUX Schnell image even though two other model attempts were rejected. A single “Completed” label would have hidden those failures. Frame shows operation outcomes separately from whether the final image loads.

The six approved endpoints are enforced only on the separate Direct Model path. Strict Agent routing remains unresolved. The [validation record](VALIDATION.md) documents the earlier run. Live generation on the current deployment, iterative editing and video generation remain unverified.
