import assert from "node:assert/strict";
import { test } from "node:test";
import { createArtifactMetrics } from "./metrics.js";
import {
  ExecutionMetrics,
  duration,
  execution,
  localMeasurements,
  imageMounted,
  imageEnded,
} from "../src/execution-metrics.js";
import type { Snapshot } from "../src/types.js";
import type { ModelTask } from "./model-contract.js";
const base: Snapshot = {
  id: "resp",
  status: "in_progress",
  text: "",
  pending: [],
  output: [],
  artifacts: [],
  error: null,
  fal: {
    sequence_number: 1,
    phase: "running",
    conversation_id: "conversation",
    pending_input_ids: [],
    final_artifact_ids: [],
  },
};
const task: ModelTask = {
  id: "job",
  status: "IN_QUEUE",
  kind: "image",
  model: "fal-ai/flux/schnell",
  logs: [],
  artifacts: [],
  mode: "model",
};
function fixture(mode: "agent" | "model" = "agent") {
  let time = 0;
  return {
    row: new ExecutionMetrics(mode, () => time),
    at: (ms: number) => {
      time = ms;
    },
  };
}
test("monotonic intervals retain zero and fractional values, reject missing, backwards or invalid boundaries", () => {
  assert.equal(duration(0, 0), 0);
  assert.equal(duration(5, 6.25), 1.25);
  for (const d of [
    duration(undefined, 3),
    duration(4),
    duration(10, 9),
    duration(Infinity, Infinity),
    duration(1, NaN),
  ])
    assert.equal(d, null);
  const { row, at } = fixture();
  row.accepted();
  at(20);
  row.submit();
  assert.equal(row.summary().submissionMs, null);
  assert.equal(row.summary().terminalMs, null);
});
test("Agent separates acceptance, snapshot cadence, content, operation, text and terminal outcome", async () => {
  const { row, at } = fixture();
  row.submit();
  at(5);
  row.accepted();
  at(7);
  row.accepted();
  const op: Snapshot = {
    ...base,
    output: [
      {
        id: "op",
        type: "fal.operation",
        kind: "tool",
        name: "Synthetic",
        artifact_ids: [],
        status: "in_progress",
        error: null,
      },
    ],
  };
  const message = { ...op, text: "reply" };
  const final = { ...message, status: "completed" as const };
  await row.observe(async () => {
    at(10);
    row.agent(base, undefined, base);
    at(20);
    row.agent({ ...base }, base, structuredClone(base));
    at(30);
    row.agent(op, base, op);
    at(40);
    row.agent(message, op, message);
    at(50);
    row.agent(final, message, final);
    at(60);
    row.agent(final, final, final);
  });
  const m = row.summary();
  assert.equal(m.accepted, 1);
  assert.equal(m.submissionMs, 5);
  assert.equal(m.firstSnapshotMs, 10);
  assert.equal(m.firstContentMs, 30);
  assert.equal(m.firstOperationMs, 30);
  assert.equal(m.firstTextMs, 40);
  assert.equal(m.snapshots, 6);
  assert.equal(m.displayChanges, 4);
  assert.equal(m.meanSnapshotIntervalMs, 10);
  assert.equal(m.observationMs, 53);
  assert.equal(m.completed, 1);
  assert.equal(m.terminalMs, 50);
});
test("stale or cursor-only snapshots do not inflate content, failures or display changes", () => {
  const { row } = fixture();
  row.submit();
  const cursor = { ...base, fal: { ...base.fal, sequence_number: 2 } };
  row.agent(cursor, base, cursor);
  row.agent({ ...base, text: "stale", status: "failed" }, cursor, undefined);
  const m = row.summary();
  assert.equal(m.snapshots, 2);
  assert.equal(m.failed, 0);
  assert.equal(m.displayChanges, 0);
  assert.equal(m.firstContentMs, null);
});
test("interrupted stream accounts for observation time, recovery counted once on first valid snapshot", async () => {
  const { row, at } = fixture();
  row.submit();
  row.accepted();
  await assert.rejects(
    row.observe(async () => {
      at(9);
      throw Error("interrupted");
    }),
  );
  row.failure("retrieval");
  row.beginRecovery();
  row.endRecovery();
  row.beginRecovery();
  row.agent(base, undefined, base);
  row.agent(base, base, base);
  row.endRecovery();
  assert.equal(row.summary().observationMs, 9);
  assert.equal(row.summary().retrieval, 1);
  assert.equal(row.summary().recoveryAttempts, 2);
  assert.equal(row.summary().successfulRecoveries, 1);
  assert.equal(row.summary().failed, 0);
});
test("generation failure is separate from unknown outcomes, rejections and cancellation requests", () => {
  const { row } = fixture();
  row.failure("unknown");
  row.failure("rejected");
  row.cancel();
  const failed = { ...base, status: "failed" as const };
  row.agent(failed, base, failed);
  row.agent(failed, failed, failed);
  const m = row.summary();
  assert.equal(m.failed, 1);
  assert.equal(m.unknown, 1);
  assert.equal(m.rejected, 1);
  assert.equal(m.cancellationRequests, 1);
  assert.equal(m.cancelled, 0);
  const cancelled = fixture().row;
  const end = { ...base, status: "cancelled" as const };
  cancelled.cancel();
  cancelled.agent(end, base, end);
  assert.equal(cancelled.summary().cancelled, 1);
  assert.equal(cancelled.summary().failed, 0);
});
test("Model poll start intervals exclude gaps between observation sessions and never imply queue wait", () => {
  const { row, at } = fixture("model");
  row.submit();
  at(8);
  row.accepted();
  row.model(task);
  row.beginPolling();
  at(10);
  row.poll();
  assert.equal(row.summary().meanPollIntervalMs, null);
  at(2010);
  row.poll();
  at(2400);
  row.model({ ...task, status: "IN_PROGRESS" });
  at(5010);
  row.poll();
  row.beginPolling();
  at(9000);
  row.poll();
  at(9500);
  row.model({ ...task, status: "COMPLETED" });
  const m = row.summary();
  assert.equal(m.submissions, 1);
  assert.equal(m.submissionMs, 8);
  assert.equal(m.polls, 4);
  assert.equal(m.meanPollIntervalMs, 2500);
  assert.equal(m.queueMs, null);
  assert.equal(m.processingObservedMs, 2400);
  assert.equal(m.completed, 1);
  assert.equal(m.terminalMs, 9500);
});
test("only synthetic paired provider timestamps support queue duration", () => {
  const { row } = fixture("model");
  row.queueTiming(4);
  row.queueTiming(9, 4);
  assert.equal(row.summary().queueMs, null);
  row.queueTiming(700, 825);
  assert.equal(row.summary().queueMs, 125);
});
test("Model cancellation, result retrieval failure and confirmed terminal signals remain distinct", () => {
  const { row } = fixture("model");
  row.cancel();
  row.failure("cancel");
  assert.equal(row.summary().cancelled, 0);
  row.model({
    ...task,
    status: "COMPLETED",
    error: { status: 502, message: "no result" },
  });
  assert.equal(row.summary().retrieval, 1);
  assert.equal(row.summary().completed, 1);
  assert.equal(row.summary().failed, 0);
  for (const status of ["failed", "cancelled"] as const) {
    const metrics = fixture("model").row;
    metrics.terminal(status);
    metrics.terminal(status);
    assert.equal(metrics.summary()[status], 1);
  }
});
test("Model recovery and same-key Agent replay use separate observations and no duplicate acceptance", () => {
  const { row, at } = fixture();
  row.submit();
  row.failure("unknown");
  at(500);
  row.submit();
  at(509);
  row.accepted();
  assert.equal(row.summary().submissionMs, 9);
  assert.equal(row.summary().submissions, 2);
  assert.equal(row.summary().accepted, 1);
  const model = fixture("model").row;
  model.beginRecovery();
  model.model(task);
  model.model(task);
  assert.equal(model.summary().successfulRecoveries, 1);
  assert.equal(model.summary().submissionMs, null);
});
test("image event durations count attempts independently from unique result slots", () => {
  const { row, at } = fixture();
  const first = row.image("a");
  at(5);
  first(false);
  first(true);
  const retry = row.image("a");
  at(20);
  retry(true);
  retry(true);
  const other = row.image("b");
  at(30);
  other(true);
  row.image("a")(true);
  const m = row.summary();
  assert.equal(m.imageStarts, 4);
  assert.equal(m.imageLoads, 3);
  assert.equal(m.imageFailures, 1);
  assert.equal(m.loadedAssets, 2);
  assert.equal(m.meanImageMs, 7.5);
  assert.equal(m.meanSuccessfulImageMs, 25 / 3);
  assert.equal(m.failed, 0);
});
test("rerenders and duplicate load events issue no image request or DOM property reads", () => {
  const turn = { id: "local", mode: "model" as const };
  const node = new Proxy(
    {},
    {
      get() {
        throw Error("DOM read");
      },
      set() {
        throw Error("DOM write");
      },
    },
  );
  imageMounted(node, turn, "a");
  imageMounted(null, turn, "a");
  imageMounted(node, turn, "a");
  imageEnded(node, true);
  imageEnded(node, false);
  const m = execution(turn).summary();
  assert.equal(m.imageStarts, 1);
  assert.equal(m.loadedAssets, 1);
  assert.equal(m.imageFailures, 0);
});
test("artifact SDK read timers preserve return and error identities and separate execution modes", async () => {
  let clock = 0;
  const metrics = createArtifactMetrics(() => clock);
  const payload = { data: "private" };
  assert.equal(
    await metrics.measure("agent", async () => {
      clock = 12;
      return payload;
    }),
    payload,
  );
  const error = new Error("sensitive");
  await assert.rejects(
    metrics.measure("model", async () => {
      clock = 21;
      throw error;
    }),
    (e) => e === error,
  );
  assert.equal(metrics.snapshot("agent").averageMs, 12);
  assert.equal(metrics.snapshot("agent").failed, 0);
  assert.equal(metrics.snapshot("model").averageMs, 9);
  assert.equal(metrics.snapshot("model").failed, 1);
  assert.doesNotMatch(JSON.stringify(metrics.snapshot("agent")), /private/);
});
test("metrics are bounded and cannot serialize conversation or provider fields", () => {
  const secret =
    "fake prompt https://example.invalid/?signature=private Authorization: Bearer fake FAL_KEY=fixture data:image/png;base64,ACAB";
  for (let i = 0; i < 110; i++) execution({ id: "local-" + i, mode: "agent" });
  const row = execution({ id: "local-private", mode: "agent" });
  const dirty = {
    ...base,
    text: secret,
    raw: { body: secret },
    error: { code: "bad", message: secret },
  };
  row.agent(dirty, undefined, dirty);
  row.image("slot")(true);
  const summaries = localMeasurements();
  assert.equal(summaries.length, 100);
  assert.doesNotMatch(
    JSON.stringify(summaries),
    /private|example|Authorization|FAL_KEY|prompt|base64|ACAB|local-|signature|raw/,
  );
  for (const record of summaries)
    for (const [key, value] of Object.entries(record))
      if (key !== "mode")
        assert.ok(value === null || typeof value === "number");
});
