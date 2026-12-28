import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AgentArtifact,
  AgentInputRequest,
  AgentMessage,
  AgentOperation,
  AgentOutputItem,
} from "@fal-ai/client";
import type { Snapshot, Turn } from "../src/types.js";
import { historyPeriod, historyPreview } from "../src/HistoryPreview.js";
import { AgentOutput } from "../src/AgentOutput.js";
import { orderedOutput } from "../src/output.js";
import { reconcileSnapshot, restoreHistory } from "../src/recovery.js";
import { nearBottom, followAfterScroll } from "../src/scroll.js";

const message = (id: string, text: string): AgentMessage => ({
  id,
  type: "message",
  role: "assistant",
  status: "in_progress",
  content: [{ type: "output_text", text, annotations: [] }],
});
const operation: AgentOperation = {
  id: "operation",
  type: "fal.operation",
  kind: "generation",
  name: "Render city",
  status: "in_progress",
  artifact_ids: ["image"],
  progress: { completed: 1, total: 2, message: "Lighting pass" },
  error: null,
};
const artifact: AgentArtifact = {
  id: "image",
  type: "fal.artifact",
  kind: "media",
  revision: 1,
  files: [
    {
      role: "result",
      url: "https://example.com/city.png",
      mime_type: "image/png",
    },
  ],
};
const approval: AgentInputRequest = {
  id: "approval",
  type: "fal.input_request",
  kind: "approval",
  status: "pending",
  prompt: "Approve the city plan?",
  target: { item_id: operation.id, revision: 1 },
  accepted_answers: ["approve", "reject"],
};
const question: AgentInputRequest = {
  id: "question",
  type: "fal.input_request",
  kind: "clarification",
  status: "pending",
  prompt: "Choose the lighting",
  questions: [
    {
      id: "lighting",
      text: "Which lighting?",
      multiple: false,
      allow_text: true,
      options: [{ id: "golden", label: "Golden hour" }],
    },
  ],
};
function snapshot(output: AgentOutputItem[], sequence = 1): Snapshot {
  return {
    id: "response",
    status: "in_progress",
    fal: {
      conversation_id: "conversation",
      phase: "running",
      sequence_number: sequence,
      pending_input_ids: [],
      final_artifact_ids: [],
    },
    text: output
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content)
      .filter((part) => part.type === "output_text")
      .map((part) => part.text)
      .join(""),
    output,
    artifacts: output.filter((item) => item.type === "fal.artifact"),
    pending: [],
    error: null,
  };
}
const turn = (state: Snapshot): Turn => ({
  id: "turn",
  prompt: "City",
  references: [],
  key: crypto.randomUUID(),
  snapshot: state,
});
function render(state: Snapshot, disabled = false, observing = false) {
  return renderToStaticMarkup(
    createElement(AgentOutput, {
      snapshot: state,
      observing,
      inputDisabled: disabled,
      disabled: false,
      onAnswer: () => assert.fail("render must not answer"),
      onRefresh: () => assert.fail("render must not fetch"),
      onUseReference: () => assert.fail("render must not reuse"),
    }),
  );
}

test("mixed output preserves text, operation/progress, media and input sequence without aggregate duplicates", () => {
  const state = snapshot([
    message("intro", "First describe"),
    operation,
    artifact,
    question,
    message("end", "Then refine"),
  ]);
  state.pending = [question];
  state.fal.pending_input_ids = [question.id];
  const html = render(state);
  const positions = [
    "First describe",
    "Render city",
    "Lighting pass",
    "<img",
    "Choose the lighting",
    "Then refine",
  ].map((text) => html.indexOf(text));
  positions.forEach((position) => assert.ok(position >= 0));
  assert.deepEqual(
    positions,
    [...positions].sort((a, b) => a - b),
  );
  assert.equal(html.split("First describe").length - 1, 1);
  assert.equal(html.split("Then refine").length - 1, 1);
  assert.equal(html.split("<img").length - 1, 1);
  assert.equal(html.split("Refresh media links").length - 1, 1);
  assert.equal(html.split("Choose the lighting").length - 1, 1);
});

test("repeated snapshots update stable IDs and progress without accumulating content", () => {
  const first = turn(snapshot([message("text", "Draft"), operation, artifact]));
  const next = snapshot(
    [
      message("text", "Draft with fog"),
      {
        ...operation,
        progress: { completed: 2, total: 2, message: "Final pass" },
      },
      artifact,
    ],
    2,
  );
  let result = reconcileSnapshot(first, next);
  result = reconcileSnapshot(result, next);
  assert.deepEqual(
    orderedOutput(result.snapshot!).map((item) => item.id),
    ["text", "operation", "image"],
  );
  const html = render(result.snapshot!);
  assert.equal(html.split("Draft with fog").length - 1, 1);
  assert.match(html, /Final pass/);
  assert.doesNotMatch(html, /Lighting pass/);
  assert.equal(result.snapshot!.displayOutput, undefined);
  assert.match(
    render(snapshot([{ ...operation, progress: { completed: 1, total: 2 } }])),
    /1\/2 completed/,
  );
});

test("a completed snapshot can omit display content without erasing partial results or reviving input controls", () => {
  const partial = snapshot([
    message("text", "Visible partial city"),
    operation,
    artifact,
    approval,
  ]);
  partial.pending = [approval];
  partial.fal.pending_input_ids = [approval.id];
  const completed = snapshot([], 2);
  completed.status = "completed";
  completed.fal.phase = "finished";
  const result = reconcileSnapshot(turn(partial), completed).snapshot!;
  assert.deepEqual(result.output, []);
  assert.deepEqual(result.pending, []);
  assert.deepEqual(result.fal.pending_input_ids, []);
  const html = render(result, true);
  assert.match(html, /Visible partial city/);
  assert.match(html, /Last reported: /);
  assert.match(html, /city.png/);
  assert.match(html, /Approve the city plan/);
  assert.match(html, /no longer awaiting an answer/);
  assert.doesNotMatch(html, /Approve &amp; continue/);
  const restored = restoreHistory(
    JSON.stringify([
      { id: "c", title: "City", updated: 1, turns: [turn(result)] },
    ]),
  )[0].turns[0].snapshot!;
  assert.equal(render(restored, true), html);
});

test("message parts survive empty completion and retain new authoritative order without repeating text", () => {
  const first = turn(snapshot([message("text", "Partial text")]));
  const empty = { ...message("text", ""), status: "completed" as const };
  const next = snapshot([empty], 2);
  next.status = "completed";
  const result = reconcileSnapshot(first, next);
  assert.match(render(result.snapshot!), /Partial text/);
  assert.equal(result.snapshot!.output[0], empty);
  const reordered = snapshot([artifact, message("text", "Updated text")], 3);
  assert.deepEqual(
    orderedOutput(reconcileSnapshot(result, reordered).snapshot!).map(
      (item) => item.id,
    ),
    ["image", "text"],
  );
});

test("unknown blocks retain escaped fallback text at their message position", () => {
  const block = {
    type: "fal.block" as const,
    id: "future",
    kind: "future-kind",
    revision: 1,
    fallback_text: "Unknown plan <script>unsafe</script>",
    data: null,
  };
  const state = snapshot([
    {
      ...message("text", "Before block"),
      content: [
        message("x", "Before block").content[0],
        block,
        message("y", "After block").content[0],
      ],
    },
  ]);
  const html = render(state);
  assert.ok(html.indexOf("Before block") < html.indexOf("Unknown plan"));
  assert.ok(html.indexOf("Unknown plan") < html.indexOf("After block"));
  assert.match(html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  const future = {
    id: "new-output",
    type: "future.output",
    fallback_text: "Future output fallback",
  } as unknown as AgentOutputItem;
  assert.match(render(snapshot([future])), /Future output fallback/);
});

test("questions and approvals appear once in position with saved-answer and disabled controls preserved", () => {
  const state = snapshot([
    question,
    message("between", "Between inputs"),
    approval,
  ]);
  state.pending = [question, approval];
  const html = render(state, true);
  assert.ok(
    html.indexOf("Choose the lighting") < html.indexOf("Between inputs"),
  );
  assert.ok(
    html.indexOf("Between inputs") < html.indexOf("Approve the city plan"),
  );
  assert.equal(html.split("Approve the city plan").length - 1, 1);
  assert.match(html, /fieldset disabled/);
  assert.match(html, /disabled=""[^>]+class="primary"[^>]*>Approve/);
  const answered = snapshot([{ ...approval, status: "answered" }], 2);
  assert.match(render(answered), /Input answered/);
  assert.doesNotMatch(render(answered), /Approve &amp; continue/);
});

test("hydrated artifacts render in output position, and metadata-only legacy snapshots retain fallback content", () => {
  const state = snapshot([
    message("before", "Before media"),
    { ...artifact, files: undefined },
    message("after", "After media"),
  ]);
  state.artifacts = [
    {
      ...artifact,
      files: [
        { ...artifact.files![0], url: "https://example.com/refreshed.png" },
      ],
    },
  ];
  const html = render(state);
  assert.ok(html.indexOf("Before media") < html.indexOf("<img"));
  assert.ok(html.indexOf("<img") < html.indexOf("After media"));
  assert.match(html, /refreshed.png/);
  assert.doesNotMatch(html, /no available result files/);
  const legacy = {
    ...snapshot([]),
    text: "Legacy reply",
    artifacts: [artifact],
    pending: [question],
  };
  assert.match(render(legacy), /Legacy reply/);
  assert.match(render(legacy), /Choose the lighting/);
  assert.equal(render(legacy).split("<img").length - 1, 1);
});

test("workspace policy disables Agent clarification and approval without disabling refresh", () => {
  const state = snapshot([question, approval, artifact]);
  state.pending = [question, approval];
  const html = renderToStaticMarkup(
    createElement(AgentOutput, {
      snapshot: state,
      inputDisabled: false,
      disabled: false,
      agentAllowed: false,
      onAnswer: () => assert.fail("render must not answer"),
      onRefresh: () => assert.fail("render must not fetch"),
    }),
  );
  assert.match(html, /<button[^>]+disabled[^>]*>[^<]*Approve/);
  assert.match(html, /<button[^>]+disabled[^>]*>[^<]*Decline/);
  assert.match(html, /<button[^>]+disabled[^>]*>[^<]*Continue/);
  const refresh = html.match(/<button[^>]*>Refresh media links/);
  assert.ok(refresh);
  assert.doesNotMatch(refresh[0], /disabled/);
});

test("ordered input controls restore saved clarification and approval decisions", () => {
  const state = snapshot([question, approval]);
  state.pending = [question, approval];
  const props = {
    snapshot: state,
    inputDisabled: true,
    disabled: false,
    onAnswer: () => assert.fail("must not answer during rendering"),
    onRefresh: () => {},
  };
  const clarification = renderToStaticMarkup(
    createElement(AgentOutput, {
      ...props,
      saved: {
        key: "saved-key",
        input_request_id: question.id,
        answer: {
          kind: "answers",
          answers: [
            {
              question_id: "lighting",
              selected_option_ids: ["golden"],
              text: "Warm morning",
            },
          ],
        },
      },
    }),
  );
  assert.match(clarification, /checked=""/);
  assert.match(clarification, /value="Warm morning"/);
  const decision = renderToStaticMarkup(
    createElement(AgentOutput, {
      ...props,
      saved: {
        key: "saved-key",
        input_request_id: approval.id,
        answer: { kind: "approval", decision: "approve" },
      },
    }),
  );
  assert.match(decision, /Saved decision:.*approve/);
  assert.match(decision, /Check saved answer/);
});

test("partial failures retain operation and response error details without disturbing stale-snapshot guards", () => {
  const state = snapshot(
    [
      message("partial", "Useful partial reply"),
      {
        ...operation,
        status: "failed",
        error: { code: "provider", message: "Operation failed visibly" },
      },
      artifact,
    ],
    5,
  );
  state.status = "failed";
  state.error = { code: "provider", message: "Provider failure detail" };
  const original = turn(state);
  assert.equal(reconcileSnapshot(original, snapshot([], 4)), original);
  const html = render(state);
  assert.match(html, /Useful partial reply/);
  assert.match(html, /Operation failed visibly/);
  assert.match(html, /Provider failure detail/);
  assert.match(html, /city.png/);
});

test("completed artifacts with missing files keep previous links with a visible warning", () => {
  const next = snapshot([{ ...artifact, files: [] }], 2);
  next.status = "completed";
  const state = reconcileSnapshot(turn(snapshot([artifact])), next).snapshot!;
  assert.deepEqual(state.artifacts[0].files, []);
  const html = render(state);
  assert.match(html, /city.png/);
  assert.match(html, /Previously received links are still shown/);
});

test("scroll following handles near-bottom growth, deliberate upward movement and returning to bottom", () => {
  assert.equal(
    nearBottom({ scrollTop: 900, scrollHeight: 1600, clientHeight: 600 }),
    true,
  );
  assert.equal(
    nearBottom({ scrollTop: 300, scrollHeight: 1600, clientHeight: 600 }),
    false,
  );
  assert.equal(
    followAfterScroll(
      1000,
      { scrollTop: 950, scrollHeight: 1600, clientHeight: 600 },
      true,
    ),
    false,
  );
  assert.equal(
    followAfterScroll(
      300,
      { scrollTop: 300, scrollHeight: 2200, clientHeight: 600 },
      false,
    ),
    false,
  );
  assert.equal(
    followAfterScroll(
      300,
      { scrollTop: 1550, scrollHeight: 2200, clientHeight: 600 },
      false,
    ),
    true,
  );
  assert.equal(
    followAfterScroll(
      1000,
      { scrollTop: 1000, scrollHeight: 2400, clientHeight: 600 },
      true,
    ),
    true,
  );
  assert.equal(
    nearBottom({ scrollTop: -10, scrollHeight: 500, clientHeight: 844 }),
    true,
  );
});

test("mixed outcomes retain failed operations and the linked image after completion", () => {
  const failed: AgentOperation = {
    ...operation,
    id: "denied",
    artifact_ids: [],
    status: "failed",
    error: { code: "forbidden", message: "Access denied" },
  };
  const initial = snapshot([failed, { ...failed, id: "denied-2" }, operation]);
  const final = snapshot([{ ...operation, status: "completed" }, artifact], 2);
  final.status = "completed";
  const html = render(reconcileSnapshot(turn(initial), final).snapshot!);
  assert.match(html, /completed · Image link returned · 2 operations failed/);
  assert.equal(html.split("Access denied").length - 1, 2);
  assert.match(html, /Artifact image · Linked operation operation/);
  assert.match(
    html,
    /Refine this image[\s\S]*2 operations failed in this response/,
  );
  assert.doesNotMatch(
    render(snapshot([{ ...operation, status: "completed" }, artifact])),
    /result-warning/,
  );
  assert.match(html, /city.png/);
  assert.doesNotMatch(html, /image loaded/i);
  const unlinked = render(snapshot([failed, artifact]));
  assert.match(unlinked, /1 operation failed in this response/);
  assert.doesNotMatch(unlinked, /Linked operation|Produced by/);
  assert.doesNotMatch(render(snapshot([failed])), /Image link returned/);
  assert.match(
    render(snapshot([{ ...artifact, produced_by: "op-id" }])),
    /Produced by op-id/,
  );
});

test("generation motion requires an observed active operation and retains real progress", () => {
  const state = snapshot([operation]);
  const live = render(state, false, true);
  assert.match(live, /data-live="true"/);
  assert.match(live, /max="2" value="1"/);
  assert.match(live, /Lighting pass/);
  assert.match(live, /<summary>Operation ID<\/summary>/);
  assert.doesNotMatch(render(state), /data-live="true"/);
  assert.doesNotMatch(
    render({ ...state, status: "completed" }, false, true),
    /data-live="true"/,
  );
});

test("only one active generation surface, never over a returned result", () => {
  const ongoing = snapshot([operation, { ...operation, id: "second" }]);
  assert.equal(
    render(ongoing, false, true).match(/data-stage="true"/g)?.length,
    1,
  );
  assert.doesNotMatch(
    render(snapshot([operation, artifact]), false, true),
    /data-stage="true"/,
  );
  assert.doesNotMatch(render(ongoing), /class="exposure"/);
});
test("history picks recent usable images, preferring the provider thumbnail", () => {
  const thumb = {
    ...artifact.files![0],
    role: "thumbnail" as const,
    url: "https://example.com/small.jpg",
  };
  const withPreview = { ...artifact, files: [...artifact.files!, thumb] };
  const unusable = {
    ...artifact,
    files: [
      { ...thumb, url_expires_at: "2001-01-01T00:00:00Z" },
      { ...thumb, url: "http://example.com/unsafe" },
    ],
  };
  const chat = {
    id: "c",
    title: "Sketch",
    updated: 0,
    turns: [turn(snapshot([withPreview])), turn(snapshot([unusable]))],
  };
  assert.equal(historyPreview(chat), thumb.url);
  assert.equal(
    historyPreview({ ...chat, turns: chat.turns.slice(1) }),
    undefined,
  );
  assert.equal(
    historyPreview({ ...chat, turns: [turn(snapshot([artifact]))] }),
    artifact.files![0].url,
  );
});
test("history sections use local dates across month boundaries", () => {
  const now = new Date(2026, 0, 1, 0, 1);
  assert.equal(historyPeriod(now.getTime(), now), "Today");
  assert.equal(
    historyPeriod(new Date(2025, 11, 31, 23, 59).getTime(), now),
    "Yesterday",
  );
  assert.equal(
    historyPeriod(new Date(2025, 11, 27).getTime(), now),
    "Past week",
  );
  assert.equal(historyPeriod(0, now), "Earlier");
});

test("settled request groups its images once and retains interleaved narrative", () => {
  const another = {
    ...artifact,
    id: "evening",
    files: [
      {
        role: "result",
        url: "https://example.com/evening.png",
        mime_type: "image/png",
      },
    ],
  } satisfies AgentArtifact;
  const state = snapshot([
    artifact,
    message("between", "An alternate direction"),
    another,
  ]);
  const live = render(state);
  assert.equal(live.match(/class="request-results"/g)?.length, 2);
  assert.ok(live.indexOf("city.png") < live.indexOf("An alternate direction"));
  assert.ok(
    live.indexOf("An alternate direction") < live.indexOf("evening.png"),
  );

  const completed = render({ ...state, status: "completed" });
  assert.equal(completed.match(/class="request-results"/g)?.length, 1);
  assert.match(completed, /2 results/);
  assert.equal(completed.match(/class="image-preview"/g)?.length, 1);
  assert.equal(completed.match(/Refine this image/g)?.length, 1);
  assert.match(completed, /aria-label="Preview image in studio" disabled/);
  assert.match(completed, /aria-label="Select Image 1" aria-pressed="true"/);
  assert.match(completed, /aria-label="Select Image 2" aria-pressed="false"/);

  assert.match(completed, /Artifact image/);
  assert.match(completed, /Artifact evening/);
  assert.match(completed, /An alternate direction/);
});
