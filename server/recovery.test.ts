import { orderedOutput } from "../src/output.js";
import { historyPreview } from "../src/HistoryPreview.js";
import { taskPath, modelSubmission } from "../src/model.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  active,
  unresolved,
  requestBody,
  savedAnswer,
  answerSummary,
  recoveryAction,
  observationPaused,
  reconcileSnapshot,
  restoredAnswers,
  restoreHistory,
  mediaIssue,
} from "../src/recovery.js";
import type { Turn, Snapshot } from "../src/types.js";

const snapshot = (sequence = 1): Snapshot => ({
  id: "resp_original",
  status: "in_progress",
  fal: {
    conversation_id: "conversation_original",
    phase: "running",
    sequence_number: sequence,
    pending_input_ids: [],
    final_artifact_ids: [],
  },
  text: "",
  artifacts: [],
  pending: [],
  output: [],
  error: null,
});
const turn = (): Turn => ({
  id: "turn_original",
  prompt: "A blue mug",
  references: [{ url: "https://example.com/mug.png", mime: "image/png" }],
  previousId: "resp_previous",
  key: crypto.randomUUID(),
});
const body = JSON.stringify({
  key: crypto.randomUUID(),
  input_request_id: "question_original",
  answer: {
    kind: "answers",
    answers: [
      { question_id: "q1", selected_option_ids: ["warm"], text: "Warm light" },
    ],
  },
});

test("reload before the first snapshot exposes exact replay and blocks a new follow-up", () => {
  const original = turn();
  original.requestBody = requestBody(original);
  const chats = restoreHistory(
    JSON.stringify([
      { id: "chat", title: "Mug", updated: 1, turns: [original] },
    ]),
  );
  const restored = chats[0].turns[0];
  assert.equal(recoveryAction(restored), "retry");
  assert.equal(unresolved(restored), true);
  assert.equal(requestBody(restored), original.requestBody);
  const request = JSON.parse(requestBody(restored));
  assert.equal(request.key, original.key);
  assert.equal(request.previousId, original.previousId);
  assert.deepEqual(request.references, original.references);
  // An edited display field must not change an uncertain wire command.
  restored.prompt = "A red mug";
  restored.key = crypto.randomUUID();
  assert.equal(requestBody(restored), original.requestBody);
});
test("lost acknowledgements keep the same request bytes and key across retries", () => {
  const original = turn();
  const first = requestBody(original);
  const afterFailure = JSON.parse(
    JSON.stringify({
      ...original,
      requestBody: first,
      error: "Network disconnected",
    }),
  );
  assert.equal(requestBody(afterFailure), first);
  assert.equal(JSON.parse(requestBody(afterFailure)).key, original.key);
  assert.throws(() => requestBody({ ...turn(), key: "" }));
});
test("legacy commands retain their saved key; accepted work only resumes observation", () => {
  const original = turn();
  assert.equal(
    requestBody(original),
    requestBody(JSON.parse(JSON.stringify(original))),
  );
  const accepted = { ...original, snapshot: snapshot() };
  assert.equal(recoveryAction(accepted), "resume");
  assert.equal(accepted.snapshot.id, "resp_original");
});
test("pending_submission is stopped and offers exact answer replay, including after browser restart", () => {
  const s = snapshot();
  s.fal.pending_submission = {
    input_request_id: "question_original",
    action: "retry_input",
    error: { code: "resume_failed", message: "Unavailable" },
  };
  const original = {
    ...turn(),
    snapshot: s,
    savedAnswer: { responseId: s.id, body },
  };
  const restored = restoreHistory(
    JSON.stringify([{ id: "c", title: "t", turns: [original] }]),
  )[0].turns[0];
  assert.equal(active(restored.snapshot), false);
  assert.equal(recoveryAction(restored), "answer");
  assert.equal(restored.savedAnswer!.body, body);
  assert.deepEqual(restoredAnswers(savedAnswer(restored)), {
    q1: { ids: ["warm"], text: "Warm light" },
  });
  assert.equal(
    recoveryAction({ ...restored, savedAnswer: undefined }),
    "refresh",
  );
});
test("legacy session answers migrate without replacing the decision or key", () => {
  const s = snapshot();
  s.fal.pending_submission = {
    input_request_id: "question_original",
    action: "retry_input",
    error: { code: "failed", message: "failed" },
  };
  const restored = restoreHistory(
    JSON.stringify([
      { id: "c", title: "t", turns: [{ ...turn(), snapshot: s }] },
    ]),
    (key) =>
      key === "frame.answer.resp_original.question_original" ? body : null,
  );
  assert.equal(restored[0].turns[0].savedAnswer!.body, body);
});
test("saved answers remain inspectable without pending questions; corrupt answers never get replaced", () => {
  const original = {
    ...turn(),
    snapshot: snapshot(),
    savedAnswer: { responseId: "resp_original", body },
  };
  assert.match(answerSummary(original), /Warm light/);
  const corrupt = {
    ...original,
    savedAnswer: {
      responseId: "resp_original",
      body: JSON.stringify({
        key: "original",
        input_request_id: "q",
        answer: { kind: "answers" },
      }),
    },
  };
  assert.equal(savedAnswer(corrupt), undefined);
  assert.equal(recoveryAction(corrupt), "refresh");
  assert.match(answerSummary(corrupt), /unavailable or unreadable/);
});
test("only acknowledged or definitively rejected answers clear recovery state", () => {
  const s = snapshot();
  const original = {
    ...turn(),
    snapshot: s,
    savedAnswer: { responseId: s.id, body },
  };
  assert.ok(
    reconcileSnapshot(original, snapshot(2)).savedAnswer,
    "Uncertain acknowledgement must retain the command",
  );
  const pending = snapshot(2);
  pending.fal.pending_submission = {
    input_request_id: "question_original",
    action: "retry_input",
    error: { code: "failed", message: "failed" },
  };
  assert.ok(
    reconcileSnapshot(original, pending, 409).savedAnswer,
    "A saved submission still needs exact replay",
  );
  assert.equal(
    reconcileSnapshot(original, snapshot(2), 409).savedAnswer,
    undefined,
    "Stale rejection plus fresh state allows a current answer",
  );
  const acknowledged = snapshot(2);
  acknowledged.output = [
    {
      id: "question_original",
      type: "fal.input_request",
      kind: "approval",
      status: "answered",
      prompt: "Approve?",
      target: { item_id: "x", revision: 1 },
      accepted_answers: ["approve", "reject"],
    },
  ];
  assert.equal(
    reconcileSnapshot(original, acknowledged).savedAnswer,
    undefined,
  );
});
test("late observer snapshots cannot overwrite a returned cancellation snapshot", () => {
  const cancelled = snapshot(5);
  cancelled.status = "cancelled";
  cancelled.fal.phase = "finished";
  const original = { ...turn(), snapshot: cancelled, cancelRequested: true };
  assert.equal(reconcileSnapshot(original, snapshot(4)), original);
  assert.equal(
    reconcileSnapshot(original, { ...snapshot(6), id: "resp_different" }),
    original,
  );
  assert.equal(active(cancelled), false);
});
test("media links report expiration and unsafe/missing URLs instead of silently disappearing", () => {
  assert.match(
    mediaIssue(
      {
        url: "https://example.com/image",
        url_expires_at: "2020-01-01T00:00:00Z",
      },
      Date.parse("2026-01-01"),
    )!,
    /expired/,
  );
  assert.match(mediaIssue({ url: "javascript:alert(1)" })!, /HTTPS/);
  assert.match(mediaIssue({ url: "" })!, /invalid/);
  assert.equal(mediaIssue({ url: "https://example.com/video.mp4" }), undefined);
});
test("malformed stored history cannot crash conversation selection", () => {
  assert.deepEqual(restoreHistory("{}"), []);
  assert.deepEqual(restoreHistory("invalid"), []);
});
test("one malformed conversation cannot erase valid stored conversations", () => {
  const good = { id: "good", title: "Original", updated: 1, turns: [turn()] };
  const bad = {
    id: "bad",
    title: "Corrupt",
    updated: 1,
    turns: [{ ...turn(), snapshot: { id: "broken" } }],
  };
  const restored = restoreHistory(JSON.stringify([bad, good]));
  assert.deepEqual(
    restored.map((c) => c.id),
    ["good"],
  );
  assert.equal(restored[0].turns[0].key, good.turns[0].key);
});
test("a damaged turn cannot hide a valid sibling or its own accepted identity", () => {
  const accepted = { ...turn(), acceptedId: "resp_accept" };
  const damagedAgent = {
    ...turn(),
    id: "damaged-agent",
    references: null,
    snapshot: { id: "resp_damaged" },
  };
  const damagedModel = {
    ...turn(),
    id: "damaged-model",
    mode: "model",
    modelTask: { id: "queued-id", kind: "image" },
  };
  const [chat] = restoreHistory(
    JSON.stringify([
      {
        id: "chat",
        title: "Mixed history",
        turns: [accepted, null, damagedAgent, damagedModel],
      },
    ]),
  );
  assert.deepEqual(
    chat.turns.map((t) => recoveryAction(t)),
    ["refresh", "refresh", "refresh"],
  );
  assert.deepEqual(
    chat.turns.map((t) => t.acceptedId ?? t.modelTask?.id),
    ["resp_accept", "resp_damaged", "queued-id"],
  );
  assert.equal(chat.turns[0].key, accepted.key);
});

test("preventing Agent execution redirects saved answer recovery to a read", () => {
  const state = snapshot();
  const original = {
    ...turn(),
    snapshot: state,
    savedAnswer: { responseId: state.id, body },
  };
  assert.equal(recoveryAction(original), "answer");
  assert.equal(recoveryAction(original, false), "refresh");
  const waiting = snapshot();
  waiting.fal.phase = "waiting_for_input";
  waiting.pending = [{ id: "question_original" } as never];
  assert.equal(
    recoveryAction({ ...turn(), snapshot: waiting }, false),
    "refresh",
  );
  assert.equal(
    recoveryAction({ ...turn(), acceptedId: state.id }, false),
    "refresh",
  );
  assert.equal(recoveryAction({ ...turn(), snapshot: state }, false), "resume");
});

test("unavailable legacy session storage preserves current history and saved commands", () => {
  const pending = snapshot();
  pending.pending = [{ id: "question" } as never];
  const original = {
    ...turn(),
    snapshot: pending,
    requestBody: "exact original body",
  };
  const restored = restoreHistory(
    JSON.stringify([
      { id: "chat", title: "Keep", updated: 1, turns: [original] },
    ]),
    () => {
      throw new Error("blocked storage");
    },
  );
  assert.equal(restored[0].turns[0].requestBody, "exact original body");
  assert.equal(restored[0].turns[0].key, original.key);
});

function restoreNested(...turns: unknown[]) {
  return restoreHistory(
    JSON.stringify([{ id: "history", title: "Saved", updated: 1, turns }]),
  )[0].turns;
}
const artwork = {
  id: "art",
  type: "fal.artifact",
  kind: "media",
  revision: 1,
  files: [
    null,
    { url: "https://example.com/broken", mime_type: {} },
    {
      role: "output",
      url: "https://example.com/ok.png",
      mime_type: "image/png",
    },
  ],
};
test("malformed nested Agent output keeps valid text, files, and the existing response", () => {
  const damaged = {
    ...snapshot(),
    output: [
      null,
      {},
      { type: "fal.operation", id: "bad", artifact_ids: null },
      {
        type: "message",
        id: "m",
        content: [
          null,
          { type: "output_text", text: {} },
          { type: "output_text", text: "Still here" },
        ],
      },
    ],
    artifacts: [null, { ...artwork, files: {} }, artwork],
    displayOutput: [null],
    displayArtifacts: [null],
    mediaWarnings: [null],
  };
  const original = { ...turn(), snapshot: damaged, acceptedId: damaged.id };
  const [restored] = restoreNested(original);
  assert.equal(restored.snapshot?.id, damaged.id);
  assert.equal(restored.acceptedId, damaged.id);
  assert.equal(taskPath(restored), "/responses/resp_original");
  assert.ok(["refresh", "resume"].includes(recoveryAction(restored)!));
  for (const state of [damaged as unknown as Snapshot, restored.snapshot!]) {
    const items = orderedOutput(state);
    assert.deepEqual(
      items.map((i) => i.id),
      ["m", "art"],
    );
    assert.deepEqual(items[0].type === "message" && items[0].content, [
      { type: "output_text", text: "Still here" },
    ]);
    assert.equal(
      historyPreview({
        id: "c",
        title: "t",
        updated: 1,
        turns: [{ ...turn(), snapshot: state }],
      }),
      "https://example.com/ok.png",
    );
  }
});
test("damaged waiting inputs offer refresh without rendering invalid decisions", () => {
  const base = {
    type: "fal.input_request",
    status: "pending",
    prompt: "Which?",
    id: "q",
  };
  const broken = [
    null,
    {
      ...base,
      kind: "approval",
      target: { item_id: "op", revision: 1 },
      accepted_answers: [{}],
    },
    { ...base, kind: "approval", target: null, accepted_answers: ["approve"] },
    { ...base, kind: "clarification", questions: [null] },
    {
      ...base,
      kind: "clarification",
      questions: [
        {
          id: "a",
          text: "?",
          allow_text: true,
          multiple: false,
          options: [null],
        },
      ],
    },
  ];
  const s = snapshot();
  const [restored] = restoreNested({
    ...turn(),
    snapshot: {
      ...s,
      fal: { ...s.fal, phase: "waiting_for_input" },
      output: broken,
      pending: broken,
    },
  });
  assert.deepEqual(restored.snapshot?.pending, []);
  assert.deepEqual(orderedOutput(restored.snapshot!), []);
  assert.equal(recoveryAction(restored), "refresh");
  assert.equal(taskPath(restored), "/responses/resp_original");
});
test("corrupt Model media retains its task and never builds a new submission", () => {
  const modelTask = {
    id: "queued-id",
    kind: "image",
    model: "fal-ai/flux/schnell",
    status: "COMPLETED",
    logs: [],
    artifacts: [artwork, { ...artwork, files: 42 }, null],
  };
  const [restored] = restoreNested({ ...turn(), mode: "model", modelTask });
  assert.equal(restored.modelTask?.artifacts[0].files?.length, 1);
  assert.equal(taskPath(restored), "/models/tasks/image/queued-id");
  assert.equal(recoveryAction(restored), "refresh");
  assert.deepEqual(modelSubmission(restored), { path: taskPath(restored) });
  assert.equal(
    historyPreview({
      id: "c",
      title: "t",
      updated: 1,
      turns: [
        { ...restored, modelTask: modelTask as unknown as Turn["modelTask"] },
      ],
    }),
    "https://example.com/ok.png",
  );
});

test("damaged display caches keep valid siblings and never redirect accepted IDs", () => {
  const approval = {
    id: "approve",
    type: "fal.input_request",
    kind: "approval",
    status: "pending",
    prompt: "Proceed?",
    target: { item_id: "op", revision: 1 },
    accepted_answers: ["approve"],
  };
  const s = {
    ...snapshot(),
    displayArtifacts: [null, artwork],
    pending: [null, approval],
    displayOutput: [null, approval],
  };
  const [a, b] = restoreNested(
    { ...turn(), snapshot: s },
    {
      ...turn(),
      id: "another",
      acceptedId: "resp_saved",
      snapshot: { ...s, id: "" },
    },
  );
  assert.deepEqual(a.snapshot?.pending, [approval]);
  assert.deepEqual(
    orderedOutput(a.snapshot!).map((item) => item.id),
    ["approve", "art"],
  );
  assert.equal(b.acceptedId, "resp_saved");
  assert.equal(b.snapshot, undefined);
  assert.equal(recoveryAction(b), "refresh");
});

test("paused observation keeps recovery on an existing task", () => {
  const agent: Turn = { ...turn(), snapshot: snapshot() };
  assert.equal(observationPaused(agent), true);
  assert.equal(recoveryAction(agent), "resume");
  assert.equal(observationPaused({ ...agent, cancelRequested: true }), false);
  assert.equal(
    observationPaused({
      ...agent,
      snapshot: { ...agent.snapshot!, status: "completed" },
    }),
    false,
  );
  assert.equal(
    observationPaused({
      ...agent,
      snapshot: {
        ...agent.snapshot!,
        fal: { ...agent.snapshot!.fal, phase: "waiting_for_input" },
      },
    }),
    false,
  );
  assert.equal(
    observationPaused({ ...turn(), acceptedId: agent.snapshot!.id }),
    false,
  );
  const model: Turn = {
    ...turn(),
    mode: "model",
    modelTask: {
      id: "known",
      kind: "image",
      model: "fal-ai/flux/schnell",
      mode: "model",
      status: "IN_QUEUE",
      logs: [],
      artifacts: [],
    },
  };
  assert.equal(observationPaused(model), true);
  assert.deepEqual(modelSubmission(model), {
    path: "/models/tasks/image/known",
  });
  assert.equal(
    observationPaused({
      ...model,
      modelTask: { ...model.modelTask!, status: "COMPLETED" },
    }),
    false,
  );
});
