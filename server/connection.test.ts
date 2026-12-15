import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { createHealthHandler } from "./health.js";
import {
  connectionStatus,
  isAgentAuthorizationFailure,
  loadHealth,
} from "../src/connection.js";

test("health reports missing/configured keys without verifying authorization or dispatching generation", async () => {
  const app = express();
  const env: NodeJS.ProcessEnv = {};
  let generations = 0;
  app.get(
    "/api/health",
    createHealthHandler(() => env),
  );
  app.post("/api/responses", (_req, res) => {
    generations++;
    res.json({});
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const calls: { path: string; method?: string }[] = [];
  const fetcher: typeof fetch = (input, init) => {
    calls.push({ path: String(input), method: init?.method });
    return fetch(origin + String(input), init);
  };
  try {
    let health = await loadHealth(fetcher);
    assert.equal(health.configured, false);
    assert.equal(health.agentAuthorization, "unverified");
    assert.equal(
      connectionStatus(health.configured, false, false).label,
      "Server not configured",
    );
    env.FAL_KEY = "synthetic-key-not-a-credential";
    health = await loadHealth(fetcher);
    assert.equal(health.configured, true);
    assert.equal(health.agentAuthorization, "unverified");
    assert.equal(JSON.stringify(health).includes(env.FAL_KEY), false);
    const status = connectionStatus(health.configured, false, false);
    assert.equal(status.label, "Server configured");
    assert.match(status.detail, /Agent authorization unverified/);
    assert.match(status.detail, /does not guarantee Agent SDK access/);
    env.NODE_ENV = "production";
    health = await loadHealth(fetcher);
    assert.equal(health.configured, false);
    assert.match(health.error!, /APP_ACCESS_TOKEN/);
    assert.equal(generations, 0);
    assert.deepEqual(
      calls,
      Array.from({ length: 3 }, () => ({ path: "/api/health", method: "GET" })),
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});

test("simulated Agent 403 produces a failed state without claiming every access failure is Agent authorization", () => {
  const failed = isAgentAuthorizationFailure(403, {
    agentAuthorization: "failed",
    error: "fal rejected access.",
  });
  assert.equal(failed, true);
  const status = connectionStatus(true, failed, false);
  assert.equal(status.label, "Agent authorization failed");
  assert.match(status.detail, /HTTP 403/);
  assert.match(status.detail, /no automatic retry/i);
  assert.equal(
    isAgentAuthorizationFailure(401, { agentAuthorization: "failed" }),
    false,
  );
  assert.equal(
    isAgentAuthorizationFailure(403, { error: "storage access denied" }),
    false,
  );
  assert.equal(isAgentAuthorizationFailure(403, null), false);
});

test("sample mode is explicitly illustrative even with configuration or an earlier authorization failure", () => {
  for (const configured of [true, false]) {
    const status = connectionStatus(configured, true, true);
    assert.equal(status.label, "Sample/demo mode");
    assert.match(status.detail, /not a real generation/);
  }
  assert.equal(
    connectionStatus(true, true, false).label,
    "Agent authorization failed",
  );
});

test("a failed health check never falls back to a generation or authorization probe", async () => {
  let calls = 0;
  await assert.rejects(
    loadHealth(async (input, init) => {
      calls++;
      assert.equal(input, "/api/health");
      assert.equal(init?.method, "GET");
      return new Response("unavailable", { status: 503 });
    }),
    /Unable to read server configuration/,
  );
  assert.equal(calls, 1);
});
