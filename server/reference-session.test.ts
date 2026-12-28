import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createApp } from "./app.js";
import { ReferenceSession, UploadRejected } from "../src/reference-session.js";
import { referenceMetrics } from "../src/execution-metrics.js";
import { ReferenceAttachments } from "../src/ReferenceAttachments.js";
import {
  referenceInputs,
  referenceIssue,
  referencesBlocked,
  editReady,
  generatedReference,
} from "../src/references.js";
import {
  restoreHistory,
  requestBody,
  recoveryAction,
} from "../src/recovery.js";
import { historyWriter } from "../src/history-writer.js";
import { modelRequestBody } from "../src/model.js";
import type { Reference, Turn } from "../src/types.js";
function file(value = "one", name = "private.png", type = "image/png") {
  return new File([value], name, { type, lastModified: 1 });
}
function latch() {
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  return { wait, release };
}
function fixture() {
  let calls = 0,
    checks = 0,
    clock = 0,
    workspace = "A";
  const messages: string[] = [];
  const metrics = referenceMetrics();
  const session = new ReferenceSession(
    () => {},
    (m) => messages.push(m),
    metrics,
    () => clock,
  );
  const transport = {
    scope: async () => {
      checks++;
      return workspace;
    },
    upload: async (f: File) => {
      calls++;
      return {
        scope: workspace,
        url: "https://example.invalid/" + calls + "?signature=private",
        mime: f.type,
      };
    },
  };
  return {
    session,
    transport,
    metrics,
    messages,
    calls: () => calls,
    checks: () => checks,
    rotate: () => (workspace = "B"),
    advance: () => (clock += 300001),
  };
}
const html = (refs: Reference[]) =>
  renderToStaticMarkup(
    createElement(ReferenceAttachments, {
      references: refs,
      onRemove: () => {},
    }),
  );
test("four equivalent selections including aliases and reattachment use one synthetic upload instead of four", async () => {
  const f = fixture(),
    old = fixture();
  for (let i = 0; i < 4; i++) {
    const selected = file("one", i % 2 ? "alias.png" : "private.png");
    await old.transport.upload(selected);
    if (i === 2) f.session.clear();
    await f.session.select(selected, f.transport);
  }
  assert.equal(old.calls(), 4);
  assert.equal(f.calls(), 1);
  assert.equal(f.checks(), 1);
  assert.equal(f.metrics.summary().duplicates, 2);
  assert.equal(f.metrics.summary().reused, 1);
  assert.equal(f.session.references.length, 1);
  assert.match(f.messages.at(-1)!, /already attached/);
  assert.equal(f.session.references[0].name, "private.png");
});
test("same filename, size and timestamp with different bytes stay independent and ordered", async () => {
  const { session, transport, calls } = fixture();
  const gate = latch(),
    started = latch();
  const first = session.select(file("one"), {
    ...transport,
    upload: async (f) => {
      started.release();
      await gate.wait;
      return transport.upload(f);
    },
  });
  await started.wait;
  await session.select(file("two"), transport);
  assert.equal(session.references[0].transfer, "uploading");
  assert.match(html(session.references), /Uploading to fal storage/);
  gate.release();
  await first;
  const [a, b] = session.references;
  assert.notEqual(a.localId, b.localId);
  assert.notEqual(a.url, b.url);
  assert.equal(calls(), 2);
  session.remove(a);
  assert.deepEqual(session.references, [b]);
  await session.select(file("one", "renamed.png"), transport);
  assert.equal(calls(), 2);
  assert.equal(session.references[1].name, "renamed.png");
});
test("double-click and concurrent alias share a pending operation without creating duplicate cards after settlement", async () => {
  const { session, transport, calls, metrics } = fixture();
  const gate = latch();
  const slow = {
    ...transport,
    upload: async (f: File) => {
      await gate.wait;
      return transport.upload(f);
    },
  };
  const first = session.select(file(), slow),
    second = session.select(file("one", "alias.png"), slow);
  for (let i = 0; i < 200 && !metrics.summary().shared; i++)
    await new Promise((r) => setTimeout(r, 5));
  gate.release();
  await Promise.all([first, second]);
  assert.equal(calls(), 1);
  assert.equal(metrics.summary().shared, 1);
  assert.equal(metrics.summary().duplicates, 1);
  assert.equal(session.references.length, 1);
});
test("confirmed failure allows explicit retry but overlapping clicks cannot retry automatically", async () => {
  const { session, transport, metrics } = fixture();
  let attempts = 0;
  const bad = {
    ...transport,
    upload: async () => {
      attempts++;
      throw new UploadRejected();
    },
  };
  await Promise.all([session.select(file(), bad), session.select(file(), bad)]);
  assert.equal(attempts, 1);
  assert.equal(session.cached, 0);
  assert.equal(session.references.length, 0);
  await session.select(file(), transport);
  assert.equal(metrics.summary().failed, 1);
  assert.equal(metrics.summary().succeeded, 1);
});
test("ambiguous network outcome or unusable receipt blocks another upload", async () => {
  for (const invalid of [true, false]) {
    const { session, transport, messages, metrics } = fixture();
    await session.select(file(), {
      ...transport,
      upload: async () => {
        if (!invalid) throw Error("Authorization: Bearer private");
        return { scope: "A", url: "http://invalid", mime: "image/png" };
      },
    });
    await session.select(file(), transport);
    assert.equal(session.cached, 0);
    assert.equal(metrics.summary().attempts, 1);
    assert.equal(metrics.summary().uncertain, 1);
    assert.match(messages.at(-1)!, /outcome unknown/);
    assert.doesNotMatch(messages.join(""), /Authorization|Bearer/);
  }
});
test("removal while checking prevents upload, removal during transfer cannot attach a stale result", async () => {
  const { session, transport, calls } = fixture();
  const checking = session.select(file(), transport);
  session.remove(session.references[0]);
  await checking;
  assert.equal(calls(), 0);
  const gate = latch(),
    started = latch();
  const old = session.select(file(), {
    ...transport,
    upload: async (f) => {
      started.release();
      await gate.wait;
      return transport.upload(f);
    },
  });
  await started.wait;
  session.remove(session.references[0]);
  await session.select(file("two"), transport);
  const current = session.references[0];
  gate.release();
  await old;
  assert.deepEqual(session.references, [current]);
});
test("workspace change invalidates cache and pending work, original identity cannot return", async () => {
  const { session, transport, calls, rotate } = fixture();
  await session.select(file(), transport);
  session.clear();
  rotate();
  await session.select(file(), transport);
  assert.equal(calls(), 1);
  assert.equal(session.cached, 0);
  assert.deepEqual(session.references, []);
  const gate = latch(),
    started = latch();
  const pending = session.select(file(), {
    ...transport,
    upload: async (f) => {
      started.release();
      await gate.wait;
      return transport.upload(f);
    },
  });
  await started.wait;
  session.reset();
  await session.select(file(), transport);
  const current = session.references[0];
  gate.release();
  await pending;
  assert.deepEqual(session.references, [current]);
  assert.equal(session.cached, 1);
});
test("cached link checks current session, preview readiness and unknown expiry before new Send", async () => {
  const { session, transport, calls, checks } = fixture();
  await session.select(file(), transport);
  session.clear();
  await session.select(file(), transport);
  const ref = session.references[0];
  assert.equal(checks(), 1);
  assert.equal(ref.url_expires_at, undefined);
  assert.match(html([ref]), /Expiry unknown/);
  assert.ok(referencesBlocked([ref], []));
  assert.ok(!referencesBlocked([ref], [ref]));
  session.invalidate(ref);
  assert.equal(session.cached, 0);
  assert.ok(referencesBlocked(session.references, [ref]));
  session.clear();
  await session.select(file(), transport);
  assert.equal(calls(), 2);
  session.clear();
  await session.select(file(), {
    ...transport,
    scope: async () => {
      throw Error("offline");
    },
  });
  assert.equal(calls(), 2);
  assert.equal(session.cached, 0);
  assert.equal(session.references.length, 0);
});
test("bounded reuse eligibility expires without assigning a provider expiry timestamp", async () => {
  const { session, transport, advance, calls } = fixture();
  for (let i = 0; i < 35; i++) {
    await session.select(file(String(i)), transport);
    session.clear();
  }
  assert.equal(session.cached, 32);
  advance();
  await session.select(file("34"), transport);
  assert.equal(session.cached, 1);
  assert.equal(calls(), 36);
});
test("known valid, invalid and expired links, duplicate URL, generated reuse and four-slot limit", async () => {
  const { session, transport, calls } = fixture();
  const ref = generatedReference(
    {
      url: "https://example.invalid/a",
      mime_type: "image/png",
      url_expires_at: "2099-01-01T00:00:00Z",
    },
    "Result",
  );
  assert.equal(referenceIssue(ref), undefined);
  assert.match(referenceIssue({ ...ref, url_expires_at: "bad" })!, /Invalid/);
  assert.match(
    referenceIssue({ ...ref, url_expires_at: "2000-01-01T00:00:00Z" })!,
    /expired/,
  );
  session.attach(ref);
  assert.throws(
    () => session.attach({ ...ref, source: "url" }),
    /already attached/,
  );
  for (const key of ["b", "c", "d"])
    session.attach({ ...ref, url: "https://example.invalid/" + key });
  await session.select(file(), transport);
  assert.equal(calls(), 0);
  assert.equal(session.references.length, 4);
});
test("history keeps identity and frozen body, missing or expired reference cannot lose accepted work", async () => {
  const { session, transport } = fixture();
  await session.select(file(), transport);
  const t: Turn = {
    id: "turn",
    prompt: "Keep composition",
    key: crypto.randomUUID(),
    mode: "agent",
    acceptedId: "resp_saved",
    references: session.references,
  };
  t.requestBody = requestBody({
    ...t,
    references: referenceInputs(t.references),
  });
  let saved = "";
  const writer = historyWriter(
    {
      getItem: () => saved,
      setItem: (_, v) => {
        saved = v;
      },
    },
    () => assert.fail(),
  );
  writer.save([{ id: "c", title: "c", turns: [t], updated: 1 }], true, true);
  const restored = restoreHistory(saved)[0].turns[0];
  assert.equal(restored.references[0].localId, t.references[0].localId);
  assert.equal(requestBody(restored), t.requestBody);
  assert.doesNotMatch(t.requestBody, /localId|scope|filename|source/);
  assert.doesNotMatch(saved, /arrayBuffer|base64|digest|transfer/);
  for (const ref of [
    { mime: "image/png", name: "missing.png" },
    { ...t.references[0], url_expires_at: "2001-01-01T00:00:00Z" },
  ]) {
    const old = restoreHistory(
      JSON.stringify([
        { id: "c", title: "c", turns: [{ ...t, references: [ref] }] },
      ]),
    )[0].turns[0];
    assert.equal(recoveryAction(old), "refresh");
    assert.equal(old.requestBody, t.requestBody);
    assert.match(html(old.references), /Preview unavailable/);
  }
});
test("editing rejects incompatible references before transfer and keeps Agent video support", async () => {
  const { session, transport, calls } = fixture();
  const video = file("video", "clip.mp4", "video/mp4");
  await session.select(video, transport, true);
  await session.select(file("", "empty"), transport);
  await session.select(file("x", "vector.svg", "image/svg+xml"), transport);
  assert.equal(calls(), 0);
  await session.select(video, transport);
  assert.equal(calls(), 1);
  const t: Turn = {
    key: crypto.randomUUID(),
    mode: "model",
    id: "turn",
    modelKind: "image",
    prompt: "keep",
    references: [],
  };
  assert.deepEqual(JSON.parse(modelRequestBody(t)).references, []);
  assert.throws(() =>
    modelRequestBody({ ...t, references: session.references }),
  );
  assert.throws(() =>
    modelRequestBody({
      ...t,
      modelKind: "gpt-image-edit",
      references: session.references,
    }),
  );
  session.clear();
  await session.select(file(), transport, true);
  assert.equal(editReady(session.references, []), false);
  assert.equal(editReady(session.references, session.references), true);
  for (const modelKind of ["gpt-image-edit", "nano-banana-edit"] as const) {
    assert.deepEqual(
      JSON.parse(
        modelRequestBody({ ...t, modelKind, references: session.references }),
      ).references,
      referenceInputs(session.references),
    );
    assert.throws(() =>
      modelRequestBody({
        ...t,
        modelKind,
        references: Array(5).fill(session.references[0]),
      }),
    );
  }
});
test("metrics expose numeric counters only, never private attachment properties", async () => {
  const { session, transport, metrics } = fixture();
  await session.select(
    file("data:image/png;base64,AA", "my-private.png"),
    transport,
  );
  session.clear();
  await session.select(file("data:image/png;base64,AA"), transport);
  const counts = metrics.summary();
  assert.equal(counts.attempts, 1);
  assert.equal(counts.reused, 1);
  assert.ok(Object.values(counts).every((n) => typeof n === "number"));
  assert.doesNotMatch(
    JSON.stringify(counts),
    /private|png|signature|example|https|authorization|base64|[a-f0-9]{64}/i,
  );
});
test("authenticated local scope checks never invoke storage, validation rejection differs from uncertain storage failure", async () => {
  let calls = 0;
  const client = {
    agent: {},
    storage: {
      upload: async () => {
        calls++;
        if (calls > 1) throw { status: 400, message: "Bearer private" };
        return "https://example.invalid/only";
      },
    },
  };
  const env = { FAL_KEY: "fixture", APP_ACCESS_TOKEN: "fixture-token" };
  const app = createApp(
    client as unknown as Parameters<typeof createApp>[0],
    env,
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin =
    "http://127.0.0.1:" +
    (server.address() as AddressInfo).port +
    "/api/upload";
  const headers = {
    "Content-Type": "application/json",
    Authorization: "Bearer fixture-token",
  };
  const send = (data: string) =>
    fetch(origin, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "photo.jpg", mime: "image/jpeg", data }),
    });
  try {
    assert.equal((await fetch(origin + "/session")).status, 401);
    const current = await (
      await fetch(origin + "/session", { headers })
    ).json();
    assert.equal((await (await send("broken")).json()).uploadRejected, true);
    assert.equal(calls, 0);
    const data = Buffer.from([255, 216, 255, 1]).toString("base64");
    const receipt = await (await send(data)).json();
    assert.equal(current.scope, receipt.scope);
    assert.equal(receipt.mime, "image/jpeg");
    assert.equal(receipt.url_expires_at, undefined);
    const failure = await (await send(data)).json();
    assert.equal(failure.uploadUncertain, true);
    assert.doesNotMatch(JSON.stringify(failure), /Bearer|private/);
    env.APP_ACCESS_TOKEN = "replacement";
    const changed = await (
      await fetch(origin + "/session", {
        headers: { Authorization: "Bearer replacement" },
      })
    ).json();
    assert.notEqual(changed.scope, current.scope);
    assert.equal(calls, 2);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("a removed pending slot can explicitly rejoin the original transfer without reviving the old card", async () => {
  const { session, transport, calls, metrics } = fixture();
  const gate = latch(),
    started = latch();
  const slow = {
    ...transport,
    upload: async (f: File) => {
      started.release();
      await gate.wait;
      return transport.upload(f);
    },
  };
  const old = session.select(file(), slow);
  await started.wait;
  const original = session.references[0];
  session.remove(original);
  const newer = session.select(file("one", "selected-again.png"), slow);
  for (let i = 0; i < 200 && !metrics.summary().shared; i++)
    await new Promise((r) => setTimeout(r, 5));
  gate.release();
  await Promise.all([old, newer]);
  assert.equal(calls(), 1);
  assert.equal(session.references.length, 1);
  assert.notEqual(session.references[0].localId, original.localId);
  assert.equal(session.references[0].name, "selected-again.png");
});
test("an expired upload receipt is never attached or reused", async () => {
  const { session, transport, calls } = fixture();
  await session.select(file(), {
    ...transport,
    upload: async (f) => ({
      ...(await transport.upload(f)),
      url_expires_at: "2001-01-01T00:00:00Z",
    }),
  });
  assert.equal(session.references.length, 0);
  assert.equal(session.cached, 0);
  await session.select(file(), transport);
  assert.equal(calls(), 1);
});
test("failed media refresh preserves earlier artifacts and request recovery identity", async () => {
  const { reconcileSnapshot } = await import("../src/recovery.js");
  const { orderedOutput } = await import("../src/output.js");
  const artifact = {
    id: "image",
    type: "fal.artifact" as const,
    kind: "media" as const,
    revision: 1 as const,
    files: [
      {
        role: "output",
        mime_type: "image/png",
        url: "https://example.invalid/old",
        url_expires_at: "2000-01-01T00:00:00Z",
      },
    ],
  };
  const t: Turn = {
    id: "t",
    key: crypto.randomUUID(),
    prompt: "Keep composition",
    references: [],
    acceptedId: "resp_saved",
    snapshot: {
      id: "resp_saved",
      output: [artifact],
      pending: [],
      status: "completed",
      text: "",
      artifacts: [artifact],
      error: null,
      fal: {
        phase: "finished",
        sequence_number: 4,
        conversation_id: "chat",
        pending_input_ids: [],
        final_artifact_ids: ["image"],
      },
    },
  };
  const updated = reconcileSnapshot(t, {
    ...t.snapshot!,
    output: [],
    artifacts: [],
    mediaWarnings: [{ artifactId: "image", message: "refresh failed" }],
  });
  assert.equal(updated.acceptedId, t.acceptedId);
  assert.equal(updated.prompt, t.prompt);
  assert.equal(updated.key, t.key);
  assert.deepEqual(orderedOutput(updated.snapshot!), [artifact]);
  assert.equal(recoveryAction(updated), undefined);
});

test("reusing saved references keeps provenance and expiry and performs no upload", () => {
  const { session, calls, checks } = fixture();
  const source = generatedReference(
    {
      url: "https://example.invalid/frame.png",
      mime_type: "image/png",
      url_expires_at: "2030-01-01T00:00:00Z",
    },
    "Image A",
    2,
  );
  const other: Reference = {
    url: "https://example.invalid/second.png",
    mime: "image/png",
    source: "upload",
    name: "Original photo",
  };
  const original = [source, other];
  session.restoreDraft(original);
  const [restored] = session.references;
  assert.deepEqual(
    referenceInputs(session.references),
    referenceInputs(original),
  );
  assert.match(html(session.references), /Result from request 2/);
  assert.match(html(session.references), /Original photo/);
  assert.match(
    referenceIssue(restored, Date.parse("2031-01-01")) ?? "",
    /expired/i,
  );
  assert.equal(calls(), 0);
  assert.equal(checks(), 0);
  session.remove(restored);
  assert.equal(session.references.length, 1);
  assert.equal(original.length, 2);
});

test("replacing a target at the reference limit preserves other attachments", () => {
  const { session, calls } = fixture();
  const ref = (name: string): Reference => ({
    source: "generated", url: "https://example.invalid/" + name + ".png",
    mime: "image/png", name,
  });
  for (const name of ["light", "previous", "palette", "material"]) {
    session.attach(ref(name));
  }
  const before = session.references;
  session.replace(before[1], ref("next"));
  assert.deepEqual(session.references.map(({ name }) => name), ["light", "next", "palette", "material"]);
  assert.equal(session.references[0], before[0]);
  assert.equal(session.references[3], before[3]);

  session.replace(session.references[1], session.references[2]);
  assert.deepEqual(session.references.map(({ name }) => name), ["light", "palette", "material"]);
  assert.equal(calls(), 0);
});

test("failed replacement leaves the old reference and the rest of the draft intact", () => {
  const { session } = fixture();
  session.attach({ source: "generated", url: "https://example.invalid/old.png", mime: "image/png" });
  const before = session.references;
  assert.throws(() => session.replace(before[0], {
    source: "generated", url: "https://example.invalid/new.png", mime: "image/png",
    url_expires_at: "2000-01-01T00:00:00.000Z",
  }), /expired/);
  assert.equal(session.references, before);
});
