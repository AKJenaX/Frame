import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { sharedAccess, createAccessMiddleware } from "./access.js";
test("only direct loopback access is eligible for tokenless fal operations", () => {
  assert.equal(sharedAccess({}, "127.0.0.1", "localhost:3001", false), false);
  assert.equal(sharedAccess({}, "::1", "[::1]:3001", false), false);
  assert.equal(
    sharedAccess({ production: true }, "127.0.0.1", "localhost:3001", false),
    true,
  );
  assert.equal(
    sharedAccess({ host: "0.0.0.0" }, "127.0.0.1", "localhost:3001", false),
    true,
  );
  assert.equal(sharedAccess({}, "192.0.2.1", "localhost:3001", false), true);
  assert.equal(sharedAccess({}, "127.0.0.1", "public.example", false), true);
  assert.equal(sharedAccess({}, "127.0.0.1", "localhost:3001", true), true);
});
test("access is rejected before JSON parsing or reaching a paid handler", async () => {
  const app = express();
  let paidCalls = 0;
  const config = {
    host: "0.0.0.0",
    key: "test-only-not-a-real-key",
    token: "",
  };
  app.use(
    "/api",
    createAccessMiddleware(() => config),
  );
  app.use("/api", express.json({ limit: "32b" }));
  app.post("/api/paid", (_req, res) => {
    paidCalls++;
    res.json({ ok: true });
  });
  app.use(
    (
      err: { status?: number },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res.status(err.status || 500).json({ error: "Rejected body" });
    },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/paid`;
  const send = (body: string, token?: string) =>
    fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body,
    });
  try {
    assert.equal((await send("{")).status, 503);
    config.token = "workspace-test-token";
    assert.equal((await send("{")).status, 401);
    assert.equal((await send("{", "workspace-test-token")).status, 400);
    assert.equal(
      (
        await send(
          JSON.stringify({ data: "x".repeat(40) }),
          "workspace-test-token",
        )
      ).status,
      413,
    );
    assert.equal((await send("{}", "workspace-test-token")).status, 200);
    assert.equal(paidCalls, 1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});
