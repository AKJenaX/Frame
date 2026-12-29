import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { createApp } from "./app.js";
import { createReviewerAuth } from "./reviewer-auth.js";

const origin = "https://frame.example";
const password = "reviewer-fixture-password";
const salt = Buffer.alloc(16, 2);
const env = {
  NODE_ENV: "production",
  REVIEWER_ORIGIN: origin,
  REVIEWER_USERNAME: "reviewer",
  REVIEWER_PASSWORD_HASH:
    salt.toString("hex") +
    ":" +
    scryptSync(password, salt, 64, {
      N: 32768,
      r: 8,
      p: 3,
      maxmem: 64 << 20,
    }).toString("hex"),
};
const noProvider = {
  agent: new Proxy(
    {},
    {
      get() {
        throw Error("Provider SDK must not be called");
      },
    },
  ),
} as unknown as Parameters<typeof createApp>[0];

async function serve(
  app: ReturnType<typeof express>,
  use: (base: string) => Promise<void>,
) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    await use("http://127.0.0.1:" + (server.address() as AddressInfo).port);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
}

const post = (body: URLSearchParams, cookie?: string, from = origin) => ({
  method: "POST",
  redirect: "manual" as const,
  headers: { Origin: from, ...(cookie ? { Cookie: cookie } : {}) },
  body,
});
const login = (secret = password) =>
  new URLSearchParams({ username: "reviewer", password: secret });

function checkHeaders(response: Response) {
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "same-origin");
  const directives = (response.headers.get("content-security-policy") ?? "")
    .split("; ");
  for (const directive of [
    "default-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ]) assert.ok(directives.includes(directive), directive);
  return directives;
}

test("studio policy confines scripts and connections while allowing HTTPS media", async () => {
  await serve(createApp(noProvider, env), async (base) => {
    checkHeaders(await fetch(base + "/api/health"));
    checkHeaders(await fetch(base + "/", { redirect: "manual" }));
    checkHeaders(await fetch(base + "/login", post(login("wrong"))));
    const accepted = await fetch(base + "/login", post(login()));
    const cookie = accepted.headers.get("set-cookie")!.split(";")[0];
    const response = await fetch(base + "/api/upload/session", {
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 503); // No provider key in this fixture.
    const policy = checkHeaders(response);
    for (const directive of [
      "script-src 'self'",
      "style-src 'self'",
      "connect-src 'self' https://fal.media https://*.fal.media",
      "img-src 'self' https:",
      "media-src 'self' https:",
    ]) assert.ok(policy.includes(directive), directive);
    assert.doesNotMatch(policy.join("; "), /unsafe-inline|unsafe-eval/);
  });
});

test("production reviewer login gates the studio and API, with no provider key", async () => {
  const app = createApp(noProvider, {
    ...env,
    APP_ACCESS_TOKEN: "legacy-fixture-token",
  });
  await serve(app, async (base) => {
    for (const path of ["/", "/history", "/assets/main.js"]) {
      const denied = await fetch(base + path, { redirect: "manual" });
      assert.equal(denied.status, 303);
      assert.equal(denied.headers.get("location"), "/login");
      assert.equal(denied.headers.get("cache-control"), "no-store");
    }
    assert.equal((await fetch(base + "/login/other.webp")).status, 405);
    for (const layer of ["dawn", "valley", "pass"]) {
      const image = await fetch(base + "/login/" + layer + ".webp");
      assert.equal(image.headers.get("content-type"), "image/webp");
      await image.arrayBuffer();
    }
    const page = await fetch(base + "/login");
    checkHeaders(page);
    const html = await page.text();
    assert.ok(html.includes("<title>Frame Studio | AI Creative Studio</title>"));
    assert.match(html, /<link rel="icon" [^>]*href="\/favicon\.svg"/);
    const policy = page.headers.get("content-security-policy") ?? "";
    const nonce = policy.match(/script-src 'nonce-([^']+)'/);
    assert.ok(nonce);
    assert.ok(html.includes('<script nonce="' + nonce[1] + '">'));
    assert.ok(!policy.includes("unsafe-inline"));
    assert.match(html, /<form method="post" action="\/login">/);
    assert.match(html, /<button hidden type="button" class="reveal"/);
    const next = await fetch(base + "/login");
    assert.ok(!(await next.text()).includes(nonce[1]));
    assert.equal(
      (await (await fetch(base + "/api/health")).json()).reviewerLogin,
      true,
    );
    const bearer = {
      Authorization: "Bearer legacy-fixture-token",
      Origin: origin,
    };
    for (const path of ["/api/models", "/api/upload", "/api/responses"]) {
      const denied = await fetch(base + path, {
        method: "POST",
        headers: bearer,
        body: "{",
      });
      assert.equal(denied.status, 401);
    }
    assert.equal(
      (
        await fetch(base + "/api/responses/resp_fixture/stream", {
          headers: bearer,
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(
          base + "/login",
          post(login(), undefined, "https://other.example"),
        )
      ).status,
      403,
    );
    assert.equal(
      (await fetch(base + "/login", post(login("wrong")))).status,
      401,
    );

    const accepted = await fetch(base + "/login", post(login()));
    assert.equal(accepted.status, 303);
    const setCookie = accepted.headers.get("set-cookie")!;
    assert.match(setCookie, /^__Host-frame-reviewer=/);
    for (const attr of [
      /HttpOnly/i,
      /Secure/i,
      /SameSite=Strict/i,
      /Path=\//i,
      /Max-Age=28800/i,
    ]) {
      assert.match(setCookie, attr);
    }
    const cookie = setCookie.split(";")[0];
    assert.equal(
      (
        await fetch(base + "/login", {
          headers: { Cookie: cookie },
          redirect: "manual",
        })
      ).headers.get("location"),
      "/",
    );
    // A signed-in request reaches only the existing missing-key guard.
    const guarded = await fetch(base + "/api/models", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: "{",
    });
    assert.equal(guarded.status, 503);
    assert.match(
      (await guarded.json()).error,
      /Live generation is not connected/,
    );
    assert.equal(
      (
        await fetch(base + "/api/upload", {
          method: "POST",
          headers: { Cookie: cookie, Origin: "https://other.example" },
        })
      ).status,
      403,
    );

    const logout = await fetch(
      base + "/logout",
      post(new URLSearchParams(), cookie),
    );
    assert.equal(logout.headers.get("location"), "/login");
    assert.match(logout.headers.get("set-cookie")!, /__Host-frame-reviewer=;/);
    assert.equal(
      (
        await fetch(base + "/api/responses/resp_fixture", {
          headers: { Cookie: cookie },
        })
      ).status,
      401,
    );
  });
});

test("reviewer sessions expire server-side and login attempts are bounded", async () => {
  let current = 1_000;
  const app = express();
  app.use(createReviewerAuth(env, () => current)!.router);
  app.get("/", (_req, res) => res.send("studio"));
  await serve(app, async (base) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const rejected = await fetch(
        base + "/login",
        post(new URLSearchParams()),
      );
      assert.equal(rejected.status, 401);
    }
    assert.equal((await fetch(base + "/login", post(login()))).status, 429);
    current += 61_000;
    const accepted = await fetch(base + "/login", post(login()));
    const cookie = accepted.headers.get("set-cookie")!.split(";")[0];
    assert.equal(
      await (await fetch(base, { headers: { Cookie: cookie } })).text(),
      "studio",
    );
    current += 8 * 60 * 60 * 1000;
    assert.equal(
      (
        await fetch(base, { headers: { Cookie: cookie }, redirect: "manual" })
      ).headers.get("location"),
      "/login",
    );
  });
});

test("missing reviewer configuration fails closed in production", async () => {
  await serve(
    createApp(noProvider, { NODE_ENV: "production" }),
    async (base) => {
      assert.equal((await fetch(base)).status, 503);
      assert.equal(
        (await fetch(base + "/api/models", { method: "POST" })).status,
        503,
      );
      assert.equal(
        (await (await fetch(base + "/api/health")).json()).configured,
        false,
      );
    },
  );
});
