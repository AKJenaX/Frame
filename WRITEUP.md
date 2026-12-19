# Frame — Product engineering write-up

## The creative workflow

A designer exploring a campaign needs to keep the brief, references and results together. Frame lets them start in plain language, compare outputs in context and refine a specific image. Each result stays beside the request that produced it.

## Version 1

The primary experience uses the fal Agent SDK. The thread shows streamed text, operations, clarification questions, approvals and media in sequence. Image cards support inspection and reuse. Video results have playable previews. Users can supply up to four references, including supported local files and HTTPS links. Selecting a file can start a provider upload before Send.

Direct Model API mode is an explicit choice for predictable model selection. Its four text-to-image and two editing endpoints enforce the six-model contract. Each request is independent. Agent errors never trigger automatic fallback.

## Engineering decisions

React and TypeScript handle the studio. Express keeps credentials server-side and streams snapshots. The client reconciles output by ID so partial progress survives updates. A completed response can include failed operations, and an image link can still fail to load. Frame presents those outcomes separately.

A lost connection can leave paid work running. Frame saves the original command before dispatch, then recovers accepted requests by ID. It skips damaged presentation data without losing valid task identities. Browser-local history keeps setup simple, but clearing storage loses history. Process-local Model receipts cannot survive a server restart.

## Evidence and limits

One historical controlled Agent run displayed a real FLUX Schnell image. Two out-of-list attempts were rejected in that response. Strict Agent routing remains unresolved. V7 has local test coverage and incomplete live validation. See [validation](VALIDATION.md) for the outstanding checks.

## Version 2 priorities

1. Durable recovery and server history to survive restarts and browser loss.
2. Budgets, spend summaries and rate limits to control costs.
3. Individual accounts to isolate private work across devices.
4. Searchable, durable media storage to retain results after links expire.
5. Reusable creative recipes to repeat successful workflows.
