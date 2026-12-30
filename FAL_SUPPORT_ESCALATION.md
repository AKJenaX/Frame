# fal Support outcome — supplied by the project owner

**Historical note · 15 December 2026.** This records the original access issue. A later [hosted Agent run](VALIDATION.md#hosted-agent-sdk-workflow) succeeded with the assignment credentials. That result does not establish what caused the earlier authorization failure.

The owner reports fal Support explicitly stated:

- Agent SDK is unavailable on free plans.
- Minimum credit purchase is $10.
- Free browser image/video allowances cannot be used through the SDK.
- The existing API key should work after credits are added.

No paid credits were purchased during assignment development. The statement about the existing key is Support's expectation, not an independently verified authorization result. Credentials were not inspected or modified.

Earlier observed failures included an AGENT-preset 403 and a generic Model authorization message. The earlier Model mapper collapsed 401/403; its original upstream response was not captured, so the historical Model failure cannot be retroactively assigned an exact status or billing cause. The current mapper preserves safe status/stage/category information for future approved use.

At the time of this support exchange, live acceptance was still unverified. Frame did not switch providers or automatically fall back to Direct Model.

For any further clarification, provide Support only nonsecret account metadata and an available request identifier through their normal support channel. Never send a key secret. This document is an account of the supplied response, not a live permission or billing test.
