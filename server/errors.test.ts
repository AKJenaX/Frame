import { test } from "node:test";
import assert from "node:assert/strict";
import { upstreamFailure, agentOperation } from "./errors.js";
import { readDiagnostic, diagnosticLabel } from "../src/diagnostics.js";
import { sessionValue, saveSessionValue } from "../src/storage.js";
const context = { source: "model", operation: "submit" } as const;
const requestId = "d2f514f3-3607-42ee-84c9-f42dfdce9da4";
test("401, generic 403 and 402 retain distinct status and causes", () => {
  const results = [401, 403, 402].map((status) =>
    upstreamFailure({ status }, context),
  );
  assert.deepEqual(
    results.map((r) => r.diagnostic.category),
    ["authentication", "permission", "credits"],
  );
  assert.deepEqual(
    results.map((r) => r.status),
    [401, 403, 402],
  );
  assert.equal(new Set(results.map((r) => r.error)).size, 3);
});
test("403 exhausted-credit evidence is not called a key-preset failure", () => {
  for (const detail of [
    "User is locked. Reason: Exhausted balance.",
    "Insufficient credits",
    "Out of credits",
    "credit balance below threshold",
  ]) {
    const result = upstreamFailure({ status: 403, body: { detail } }, context);
    assert.equal(result.status, 403);
    assert.equal(result.diagnostic.category, "credits");
    assert.match(result.error, /insufficient credits/);
    assert.doesNotMatch(result.error, /preset/);
  }
});
test("account lock without billing evidence does not invent a cause", () => {
  const result = upstreamFailure(
    { status: 403, body: { detail: "Account is locked" } },
    context,
  );
  assert.equal(result.diagnostic.category, "account_locked");
  assert.match(result.error, /does not establish its cause/);
});
test("AGENT preset error is specific to Agent origin", () => {
  const error = {
    status: 403,
    body: { detail: "This API key requires the AGENT preset permissions." },
  };
  assert.equal(
    upstreamFailure(error, { source: "agent", operation: "submit" }).diagnostic
      .category,
    "agent_preset",
  );
  assert.equal(
    upstreamFailure(error, context).diagnostic.category,
    "permission",
  );
});
test("only UUID upstream request IDs are retained with safe context", () => {
  assert.deepEqual(
    upstreamFailure(
      { status: 403, requestId },
      { source: "agent", operation: "stream" },
    ).diagnostic,
    {
      source: "agent",
      operation: "stream",
      httpStatus: 403,
      category: "permission",
      requestId,
    },
  );
  assert.equal(
    upstreamFailure(
      { status: 403, requestId: "https://credentials.invalid?secret=canary" },
      context,
    ).diagnostic.requestId,
    undefined,
  );
});
test("upstream payload, credential-like fields, traces and URLs never appear in errors", () => {
  const canary = "SYNTHETIC_SENSITIVE_CANARY_DO_NOT_ECHO";
  for (const status of [401, 402, 403, 422, 429, 500, 504]) {
    const result = upstreamFailure(
      {
        status,
        message: canary,
        body: {
          detail: `Insufficient credits ${canary}`,
          key: canary,
          input: canary,
        },
        headers: { authorization: canary },
        requestId: canary,
        stack: canary,
      },
      context,
    );
    assert.ok(!JSON.stringify(result).includes(canary));
    assert.equal(result.status, status);
  }
});
test("invalid statuses and incidental 5xx billing text cannot become authorization diagnoses", () => {
  for (const status of [undefined, "403", NaN, 0, 600])
    assert.equal(upstreamFailure({ status }, context).status, 502);
  assert.equal(
    upstreamFailure({ status: 503, message: "out of credits" }, context)
      .diagnostic.category,
    "provider",
  );
});
test("route diagnostics distinguish submit, upload, observation, answer and cancellation", () => {
  for (const [path, source, operation] of [
    ["/api/upload", "upload", "upload"],
    ["/api/responses", "agent", "submit"],
    ["/api/responses/id", "agent", "retrieve"],
    ["/api/responses/id/answer", "agent", "answer"],
    ["/api/responses/id/cancel", "agent", "cancel"],
    ["/api/responses/id/stream", "agent", "stream"],
  ])
    assert.deepEqual(agentOperation(path), { source, operation });
});
test("browser diagnostic restoration rejects extra fields, unsafe IDs and invalid categories", () => {
  const valid = upstreamFailure({ status: 402, requestId }, context).diagnostic;
  assert.equal(
    diagnosticLabel(readDiagnostic({ ...valid, credential: "synthetic" })!),
    `HTTP 402 · model / submit · credits · request ${requestId}`,
  );
  assert.equal(readDiagnostic({ ...valid, source: "other" }), undefined);
  assert.equal(readDiagnostic({ ...valid, httpStatus: 200 }), undefined);
  assert.equal(
    readDiagnostic({ ...valid, requestId: "secret-like-arbitrary" })?.requestId,
    undefined,
  );
});
test("denied session storage reads/writes do not crash startup or token save", () => {
  const denied = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(sessionValue("frame.token", denied), "");
  assert.equal(saveSessionValue("frame.token", "synthetic", denied), false);
});
test("a denied global sessionStorage getter is caught inside the helper", () => {
  const original = Object.getOwnPropertyDescriptor(
    globalThis,
    "sessionStorage",
  );
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    get() {
      throw new Error("blocked");
    },
  });
  try {
    assert.equal(sessionValue("frame.token"), "");
    assert.equal(saveSessionValue("frame.token", "synthetic"), false);
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
