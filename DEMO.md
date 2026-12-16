# Frame — 3–5 minute demo script

Record a 4-minute walkthrough. Start by saying: “This build is locally and synthetically tested. No successful live fal generation has been verified. The owner reports SDK access requires paid credits, which we have not purchased.”

## 0:00–0:40 — User and product

Explain the creator's problem: a visual idea without model expertise. Show the landing page, editable starters, prompt composer and primary Agent SDK mode. Do not submit, upload a file or retry a saved task against a configured live backend.

## 0:40–1:30 — Conversational experience

Use the explicitly labelled sample conversation on a credential-free local build. Point out that its artwork is illustrative, not generated. Explain ordered text, operations, questions/approval controls and inline image/video presentation using the implementation and synthetic test evidence. If showing a synthetic fixture, label its whole window “Synthetic local QA — no fal calls” and say so aloud. Never present fixture media as a real result.

## 1:30–2:10 — References and modes

Show the Agent reference controls, then explicitly select Model APIs. Show the text-to-image and image-editing groups. Select an editing model to show its image reference controls. Explain that Model prompts are independent and do not use Agent conversation memory. Switching modes does not submit or automatically fall back.

## 2:10–3:10 — Reliability and security

Show readable setup/error states without making external requests. Explain exact Agent request/answer replay and the Model GET-only receipt recovery. Mention process-local receipts and the manual review needed after an unknown outcome. Show the cancellation distinction: requested is not confirmed, and closing a stream is not remote cancellation. Explain server-only credentials and the shared workspace token.

## 3:10–4:00 — Evidence and trade-offs

Show the executed test count and build result in VALIDATION.md. Briefly explain the React -> Express -> Agent/queue architecture. Point to the one-page write-up and prioritised V2 list. Close with: “The source is ready for review with the disclosed payment blocker; live image/video creation and editing remain unverified.”

Optional live footage must only be added after separate approval, eligible funded access and an actually successful result. No recording, deployment or live demo is claimed by this script.
