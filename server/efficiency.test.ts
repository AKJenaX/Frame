import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type {
  QueueClient,
  AgentArtifact,
  AgentOperation,
} from "@fal-ai/client";
import { createApp } from "./app.js";
import { inFlight } from "./in-flight.js";
import { artifactMetrics, createArtifactMetrics } from "./metrics.js";
import { ExecutionMetrics } from "../src/execution-metrics.js";
import { historyWriter, progressOnly } from "../src/history-writer.js";
import {
  reconcileSnapshot,
  restoreHistory,
  recoveryAction,
  requestBody,
} from "../src/recovery.js";
import { agentStatus, orderedOutput, preserveDisplay } from "../src/output.js";
import { observeModel, modelSubmission, type ModelTask } from "../src/model.js";
import type { Snapshot, Turn, Conversation } from "../src/types.js";

function snapshot(n: number, text = ""): Snapshot {
  return {
    id: "resp_fixture",
    text,
    status: "in_progress",
    output: [],
    artifacts: [],
    error: null,
    pending: [],
    mediaWarnings: [],
    fal: {
      conversation_id: "chat",
      sequence_number: n,
      phase: "running",
      pending_input_ids: [],
      final_artifact_ids: [],
    },
  };
}
const turn: Turn = {
  id: "t",
  mode: "agent",
  prompt: "sample",
  references: [],
  key: "test-key",
};
function history(t: Turn): Conversation[] {
  return [{ id: "c", title: "c", updated: 1, turns: [t] }];
}
const image = (id: string): AgentArtifact => ({
  id,
  kind: "media",
  media_type: "image",
  type: "fal.artifact",
  revision: 1,
  files: [
    {
      url: "https://example.invalid/" + id,
      mime_type: "image/png",
      role: "output",
    },
  ],
});
function latch() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  return { wait, release };
}
test("same fixture, four overlapping reads become one SDK call and three joins per mode", async () => {
  for (const mode of ["agent", "model"] as const) {
    const metrics = createArtifactMetrics(() => 1);
    const scope = {};
    const flight = inFlight<number>(() => metrics.join(mode));
    const read = () => metrics.measure(mode, async () => 1);
    const calls = [1, 2, 3, 4];
    await Promise.all(calls.map(read));
    const before = metrics.snapshot(mode);
    await Promise.all(calls.map(() => flight.read(scope, "id", read)));
    const after = metrics.snapshot(mode);
    assert.equal(before.started, 4);
    assert.equal(after.started - before.started, 1);
    assert.equal(after.joined, 3);
    await flight.read(scope, "id", read);
    assert.equal(metrics.snapshot(mode).started, 6);
  }
});
test("isolate scope, identity and mode and never retain rejection or late results", async () => {
  const scope = {},
    a = inFlight<number>(),
    m = inFlight<number>();
  const first = latch(),
    second = latch();
  const old = a.read(scope, "a", async () => {
    await first.wait;
    return 1;
  });
  assert.equal(await a.read({}, "a", async () => 2), 2);
  assert.equal(await a.read(scope, "b", async () => 3), 3);
  assert.equal(await m.read(scope, "a", async () => 4), 4);
  a.forget(scope, "a");
  const fresh = a.read(scope, "a", async () => {
    await second.wait;
    return 5;
  });
  first.release();
  await old;
  assert.equal(
    a.read(scope, "a", async () => 6),
    fresh,
  );
  second.release();
  assert.equal(await fresh, 5);
  const fail = a.read(scope, "a", async () => {
    throw Error("synthetic");
  });
  await Promise.all([
    assert.rejects(fail),
    assert.rejects(a.read(scope, "a", async () => 7)),
  ]);
  assert.equal(await a.read(scope, "a", async () => 8), 8);
});
test("real Express routes share only pending artifact/result reads, refresh expired links and allow cancellation", async () => {
  const gate = latch();
  let reads = 0,
    results = 0,
    statuses = 0,
    fail = false;
  const expired = image("a");
  expired.files![0].url_expires_at = "2001-01-01T00:00:00Z";
  const active = {
    ...snapshot(1),
    output_text: "",
    pending_inputs: [],
    artifacts: [expired],
  };
  const client = {
    agent: {
      responses: {
        retrieve: async () => active,
        cancel: async () => ({ ...active, status: "cancelled", artifacts: [] }),
      },
      artifacts: {
        retrieve: async () => {
          reads++;
          await gate.wait;
          if (fail) throw Error("unavailable");
          return image("a");
        },
      },
    },
  };
  const queue = {
    status: async () => {
      statuses++;
      return { status: "COMPLETED", logs: [] };
    },
    result: async () => {
      results++;
      await gate.wait;
      return { data: { images: [{ url: "https://example.invalid/asset" }] } };
    },
  };
  const app = createApp(
    client as unknown as Parameters<typeof createApp>[0],
    { FAL_KEY: "synthetic" },
    () => queue as unknown as QueueClient,
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const root =
    "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api";
  const get = async (path: string) => (await fetch(root + path)).json();
  const path = "/responses/resp_fixture";
  const beforeA = artifactMetrics.snapshot("agent").joined,
    beforeM = artifactMetrics.snapshot("model").joined;
  try {
    const requests = Promise.all([
      get(path),
      get(path),
      get("/models/tasks/image/job"),
      get("/models/tasks/image/job"),
    ]);
    for (
      let i = 0;
      i < 200 &&
      (artifactMetrics.snapshot("agent").joined === beforeA ||
        artifactMetrics.snapshot("model").joined === beforeM);
      i++
    )
      await new Promise((r) => setTimeout(r, 5));
    const cancelled = await (
      await fetch(root + path + "/cancel", { method: "POST" })
    ).json();
    assert.equal(cancelled.status, "cancelled");
    gate.release();
    const [a, b, c, d] = await requests;
    assert.deepEqual(a, b);
    assert.deepEqual(c, d);
    assert.equal(reads, 1);
    assert.equal(results, 1);
    assert.equal(statuses, 2);
    assert.equal(a.artifacts[0].files[0].url_expires_at, undefined);
    assert.equal(
      reconcileSnapshot({ ...turn, snapshot: cancelled }, a).snapshot?.status,
      "cancelled",
    );
    fail = true;
    assert.equal((await get(path)).mediaWarnings.length, 1);
    fail = false;
    assert.equal((await get(path + "?refreshMedia=1")).mediaWarnings.length, 0);
    assert.equal(reads, 3);
    // Fresh metadata already carried by the snapshot requires no second read.
    const fresh = image("a");
    fresh.files![0].url_expires_at = "2099-01-01T00:00:00Z";
    active.artifacts = [fresh];
    assert.equal(
      (await get(path)).artifacts[0].files[0].url_expires_at,
      fresh.files![0].url_expires_at,
    );
    assert.equal(reads, 3);
    await get(path + "?refreshMedia=1");
    assert.equal(reads, 4);
  } finally {
    gate.release();
    server.closeAllConnections();
    server.close();
  }
});
const op: AgentOperation = {
  id: "op",
  type: "fal.operation",
  kind: "tool",
  name: "Image",
  status: "in_progress",
  artifact_ids: ["a"],
  error: null,
};
test("equal cursor changes operation, file, question, approval, usage and terminal outcome without mutating input", () => {
  const a = image("a"),
    b = image("b");
  const initial = { ...snapshot(4), output: [op, a, b], artifacts: [a, b] };
  const failed = {
    ...op,
    status: "failed" as const,
    error: { message: "denied", code: "403" },
  };
  const changed = image("a");
  changed.files![0].url += "?new";
  const approval = {
    id: "q",
    type: "fal.input_request" as const,
    kind: "approval" as const,
    status: "pending" as const,
    prompt: "Approve?",
    target: { item_id: "op", revision: 1 },
    accepted_answers: ["approve" as const],
  };
  const raw = {
    ...initial,
    output: [op, failed, b, changed, approval],
    pending: [approval],
    artifacts: [b, changed],
    usage: { input_tokens: 1 },
  };
  const original = structuredClone(raw);
  let t = reconcileSnapshot({ ...turn, snapshot: initial }, raw);
  const items = orderedOutput(t.snapshot!);
  assert.deepEqual(
    items.map((x) => x.id),
    ["op", "b", "a", "q"],
  );
  assert.equal(agentStatus(t.snapshot!, items).failed, 1);
  assert.equal(t.snapshot?.artifacts[1].files![0].url, changed.files![0].url);
  assert.equal(t.snapshot?.usage?.input_tokens, 1);
  const q = {
    ...approval,
    kind: "clarification" as const,
    questions: [
      {
        id: "q1",
        text: "Style?",
        options: [],
        multiple: false,
        allow_text: true,
      },
    ],
  };
  t = reconcileSnapshot(t, { ...raw, pending: [q] });
  assert.equal(t.snapshot?.pending[0].kind, "clarification");
  t = reconcileSnapshot(t, { ...snapshot(4), status: "completed" });
  assert.equal(orderedOutput(t.snapshot!).length, 4);
  assert.deepEqual(t.snapshot?.pending, []);
  assert.equal(reconcileSnapshot(t, snapshot(3)), t);
  assert.deepEqual(raw, original);
});
function storageFixture() {
  let data: string | null = null,
    fail = false,
    warnings = 0;
  const store = {
    getItem: () => data,
    setItem: (_key: string, value: string) => {
      if (fail) throw Error("quota");
      data = value;
    },
  };
  const writer = historyWriter(store, () => warnings++);
  return {
    writer,
    store,
    read: () => restoreHistory(data)[0]?.turns[0],
    quota: (on: boolean) => (fail = on),
    warnings: () => warnings,
  };
}
test("identical 8-frame replay compares full merges, display changes, history serialization and writes", () => {
  const frames = [
    snapshot(1),
    snapshot(1),
    snapshot(2),
    snapshot(2, "a"),
    snapshot(3, "ab"),
    snapshot(3, "ab"),
    snapshot(4, "abc"),
    { ...snapshot(5, "abc"), status: "completed" as const },
  ];
  const before = new ExecutionMetrics("agent"),
    after = new ExecutionMetrics("agent");
  let prior: Snapshot | undefined,
    t = turn;
  const { writer, read } = storageFixture();
  let serializations = 0,
    writes = 0;
  const baseline = storageFixture();
  for (const frame of frames) {
    before.reconciled();
    const merged = preserveDisplay(prior, frame);
    before.agent(frame, prior, merged);
    prior = merged;
    baseline.store.setItem(
      "fixture",
      JSON.stringify(history({ ...turn, snapshot: merged })),
    );
    serializations++;
    writes++;
    const next = reconcileSnapshot(t, frame, undefined, () =>
      after.reconciled(),
    );
    after.agent(frame, t.snapshot, next.snapshot);
    if (t !== next) writer.save(history(next), !progressOnly(t, next));
    assert.deepEqual(orderedOutput(next.snapshot!), orderedOutput(merged));
    assert.equal(next.snapshot?.fal.sequence_number, frame.fal.sequence_number);
    t = next;
  }
  assert.equal(before.summary().snapshots, 8);
  assert.equal(after.summary().snapshots, 8);
  assert.equal(before.summary().displayChanges, 5);
  assert.equal(after.summary().displayChanges, 5);
  assert.equal(before.summary().reconciliations, 8);
  assert.equal(after.summary().reconciliations, 5);
  assert.deepEqual([serializations, writes], [8, 8]);
  assert.deepEqual(writer.counts(), { serializations: 2, writes: 2 });
  assert.deepEqual(read(), baseline.read());
  assert.equal(writer.dirty(), false);
});
test("critical request, accepted identity and saved answer survive interruption with legacy schema", () => {
  const { writer, read } = storageFixture();
  const request = { ...turn, requestBody: requestBody(turn) };
  writer.save(history(request), true, true);
  assert.equal(requestBody(read()!), request.requestBody);
  const accepted = { ...request, acceptedId: "resp_fixture" };
  writer.save(history(accepted));
  assert.equal(recoveryAction(read()), "refresh");
  const first = { ...accepted, snapshot: snapshot(1) };
  writer.save(history(first));
  assert.equal(recoveryAction(read()), "resume");
  writer.save(history({ ...first, snapshot: snapshot(2, "partial") }), false);
  const saved = {
    ...first,
    savedAnswer: { responseId: "resp_fixture", body: "saved" },
  };
  assert.equal(progressOnly(first, saved), false);
  writer.save(history(saved), true, true);
  assert.deepEqual(read()?.savedAnswer, saved.savedAnswer);
  writer.save(history(saved));
  assert.equal(writer.counts().writes, 4);
  const legacy = { ...turn, mode: undefined };
  writer.save(history(legacy));
  assert.equal(requestBody(read()!), requestBody(legacy));
});
test("timer coalesces, switch and lifecycle flush the latest progress, teardown removes listeners", async () => {
  const { writer, read } = storageFixture();
  const page = new EventTarget(),
    doc = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  const detach = writer.listen(page as Window, doc as unknown as Document);
  const send = (prompt: string) =>
    writer.save(history({ ...turn, prompt }), false);
  send("one");
  send("two");
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(read()?.prompt, "two");
  send("switch");
  writer.flush();
  assert.equal(read()?.prompt, "switch");
  send("hidden");
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(read()?.prompt, "hidden");
  send("page");
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(read()?.prompt, "page");
  send("end");
  detach();
  assert.equal(read()?.prompt, "end");
  send("detached");
  page.dispatchEvent(new Event("pagehide"));
  assert.equal(read()?.prompt, "end");
  writer.flush();
});
test("quota failure fails closed and pending progress cannot overwrite another tab", () => {
  const { writer, store, quota, read, warnings } = storageFixture();
  writer.save(history(turn));
  quota(true);
  assert.throws(() =>
    writer.save(history({ ...turn, prompt: "never submit" }), true, true),
  );
  assert.equal(read()?.prompt, "sample");
  writer.save(history({ ...turn, prompt: "partial" }), false);
  writer.flush();
  assert.equal(warnings(), 1);
  quota(false);
  writer.flush();
  assert.equal(read()?.prompt, "partial");
  writer.save(history(turn), false);
  store.setItem("", JSON.stringify(history({ ...turn, prompt: "other tab" })));
  writer.flush();
  assert.equal(read()?.prompt, "other tab");
  assert.equal(writer.current(), false);
});
const task: ModelTask = {
  mode: "model",
  kind: "image",
  id: "job",
  status: "IN_QUEUE",
  artifacts: [],
  logs: [],
  model: "fal-ai/flux/schnell",
};
test("poll scheduling remains fixed through processing, visibility changes and cancellation until terminal", async () => {
  const run = async (legacy: boolean) => {
    const page = Object.assign(new EventTarget(), {
      visibilityState: "visible",
    });
    const original = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: page,
    });
    try {
      let clock = 0;
      const metrics = new ExecutionMetrics("model", () => clock);
      const events: ModelTask[] = [
        task,
        { ...task, status: "IN_PROGRESS", cancelRequested: true },
        { ...task, status: "COMPLETED" },
      ];
      const starts: number[] = [];
      const read = async () => {
        starts.push(clock);
        metrics.poll();
        return events.shift()!;
      };
      const sleep = async (ms: number) => {
        clock += ms;
        page.visibilityState = clock === 2000 ? "hidden" : "visible";
        page.dispatchEvent(new Event("visibilitychange"));
      };
      if (legacy) {
        let t = task;
        while (t.status !== "COMPLETED") {
          t = await read();
          if (t.status !== "COMPLETED") await sleep(2000);
        }
      } else await observeModel(task, read, () => clock, sleep);
      assert.equal(metrics.summary().queueMs, null);
      assert.equal(metrics.summary().polls, 3);
      return starts;
    } finally {
      if (original) Object.defineProperty(globalThis, "document", original);
      else Reflect.deleteProperty(globalThis, "document");
    }
  };
  assert.deepEqual(await run(true), [0, 2000, 4000]);
  assert.deepEqual(await run(false), [0, 2000, 4000]);
});
test("deadline and polling interruptions only resume observation of the existing ID", async () => {
  let clock = 0,
    reads = 0;
  await assert.rejects(
    observeModel(
      task,
      async (t) => {
        reads++;
        return t;
      },
      () => clock,
      async () => {
        clock += 900001;
      },
    ),
    /15 minutes/,
  );
  assert.equal(reads, 1);
  await assert.rejects(
    observeModel(task, async () => {
      throw Error("offline");
    }),
    /offline/,
  );
  const saved = {
    ...turn,
    mode: "model" as const,
    modelTask: task,
    modelSubmissionStarted: true,
  };
  assert.equal(modelSubmission(saved).body, undefined);
  assert.equal(recoveryAction(saved), "resume");
  await observeModel(saved.modelTask, async (t) => {
    assert.equal(t.id, "job");
    return { ...t, status: "COMPLETED" };
  });
});

test("rotating workspace access separates concurrent reads and a denied request cannot join", async () => {
  const gate = latch(),
    started = latch();
  let n = 0;
  const env = { FAL_KEY: "synthetic", APP_ACCESS_TOKEN: "first-fixture" };
  const client = {
    agent: {
      responses: {
        retrieve: async () => {
          n++;
          const value = n;
          if (n === 1) {
            started.release();
            await gate.wait;
          }
          return { ...snapshot(value), output_text: "", pending_inputs: [] };
        },
      },
    },
  };
  const app = createApp(
    client as unknown as Parameters<typeof createApp>[0],
    env,
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const get = (token: string) =>
    fetch(
      "http://127.0.0.1:" +
        (server.address() as AddressInfo).port +
        "/api/responses/resp_fixture",
      { headers: { Authorization: "Bearer " + token } },
    );
  try {
    const first = get("first-fixture");
    await started.wait;
    env.APP_ACCESS_TOKEN = "second-fixture";
    assert.equal((await get("first-fixture")).status, 401);
    const second = get("second-fixture");
    const timer = setTimeout(gate.release, 500);
    try {
      assert.equal((await (await second).json()).fal.sequence_number, 2);
    } finally {
      clearTimeout(timer);
      gate.release();
    }
    assert.equal((await (await first).json()).fal.sequence_number, 1);
    assert.equal(n, 2);
  } finally {
    gate.release();
    server.closeAllConnections();
    server.close();
  }
});
test("Model receipt and terminal state are immediate checkpoints and active polls can coalesce", () => {
  const { writer, read } = storageFixture();
  const start = {
    ...turn,
    mode: "model" as const,
    modelKind: "image" as const,
    modelSubmissionStarted: true,
  };
  const queued = { ...start, modelTask: task },
    running = {
      ...queued,
      modelTask: { ...task, status: "IN_PROGRESS" as const },
    },
    done = { ...queued, modelTask: { ...task, status: "COMPLETED" as const } };
  writer.save(history(start), true, true);
  for (const [a, b] of [
    [start, queued],
    [queued, running],
    [running, done],
  ] as const) {
    writer.save(history(b), !progressOnly(a, b));
    assert.equal(
      read()?.modelTask?.status,
      b === running ? "IN_QUEUE" : b.modelTask.status,
    );
  }
  assert.equal(read()?.modelTask?.id, task.id);
  assert.equal(writer.dirty(), false);
});
