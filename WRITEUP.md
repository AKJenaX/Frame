# Frame — Product Engineering write-up

**Version 1:** A conversational image/video studio built on the fal Agent SDK: ordered responses, visible operations, questions/approvals, references, result cards, local history and conservative recovery. An explicitly selected Model API fallback offers independent image/video prompts. V1 is implemented and synthetically tested; live generation remains unverified.

**Version 2, prioritised:** (1) Durable recovery/history — resume after browser/process loss. (2) Budgets and rate limits — control spend. (3) Individual accounts — private cross-device access. (4) Searchable durable media — retain valuable results. (5) Creative recipes — repeat good directions quickly.

## User problem, concept and audience

Independent creators and small marketing teams often know the scene or mood they want before knowing the right model or settings. Frame makes the brief the starting point: describe a goal, see understandable activity, answer a question when necessary and react to media in the conversation. References and follow-up instructions support iteration without rebuilding the creative brief.

## Features and prioritisation

The composer, three editable starters and visible output take priority over configuration. Agent mode lets fal choose the model. Reference previews retain filenames/source identity, and generated media can populate a later brief without submitting it. Image cards and video controls remain beside their original instructions. Questions and approvals give the user control over uncertain choices.

History and recovery received priority over accounts, audio/3D, timelines and saved skills. Network loss around billable work is consequential: a reassuring spinner must not hide an uncertain submission or cause duplicate work. The Model fallback is a transparent compatibility path, not evidence that the assignment's required Agent flow succeeded.

## Architecture and engineering challenges

React/TypeScript owns browser-local conversations. A same-origin Express API validates requests and holds server-only credentials. The pinned alpha SDK provides Agent creation, snapshots, answers, cancellation and artifacts. A separate queue service handles allowlisted Model endpoints; the UI records each turn's origin.

Agent streams contain snapshots rather than text deltas, so stable IDs reconcile updates without duplicate output. Derived SDK getters must be copied explicitly into the browser response. Exact Agent request/answer bodies and idempotency keys persist before dispatch. Model recovery uses known IDs or GET-only process receipts after dispatch; it never assumes provider idempotency. Cancellation and disconnecting observation are separate operations.

Error transparency was another challenge. HTTP 403 can reflect permissions or an account lock, so fixed messages now distinguish authentication, access, credit rejection and recognizable billing evidence while preserving safe status/stage diagnostics. Raw upstream bodies and credentials are not exposed.

## Trade-offs and learning

Browser history and process-local Model receipts keep infrastructure small, but do not provide durable, multi-device recovery. Signature checks improve upload validation without pretending to decode or scan all media. CSS depth and reduced motion preserve the existing studio design without a 3D runtime. The fallback's selected models accept text only; unsupported references and Agent memory are not simulated.

I learned that transport success, queue completion, media availability and account eligibility are separate acceptance gates. Passing synthetic tests cannot prove any live provider behavior.

## Honest validation boundary

The owner reports fal Support confirmed that Agent SDK access is unavailable on free plans, the minimum credit purchase is $10, browser free allowances cannot be used through the SDK, and the existing key should work after funding. No paid credits were purchased. Automated tests, TypeScript, production builds and synthetic browser checks are documented in VALIDATION.md. Live generation, edits, provider uploads and remote cancellation remain unverified; the assignment's live Agent criterion remains blocked.
