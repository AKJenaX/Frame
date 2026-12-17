import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { AgentResponse, QueueClient } from "@fal-ai/client";
import { createApp } from "./app.js";
import { MODEL_IDS } from "./model-contract.js";
import { normalizeUsage, projectAgent, progressLog } from "./projection.js";
import {
  acceptedSnapshot,
  createSubmissionGate,
  referenceCount,
  selection,
  usageLabel,
} from "../src/execution.js";
import {
  reconcileSnapshot,
  recoveryAction,
  restoreHistory,
  requestBody,
} from "../src/recovery.js";
import type { Snapshot, Turn } from "../src/types.js";

const base: AgentResponse & { output_text: string; pending_inputs: [] } = {
  id: "resp_demo",
  status: "in_progress",
  output: [],
  usage: null,
  error: null,
  output_text: "",
  pending_inputs: [],
  fal: {
    conversation_id: "chat",
    phase: "running",
    sequence_number: 1,
    pending_input_ids: [],
    final_artifact_ids: [],
  },
};
const turn: Turn = {
  id: "turn",
  prompt: "sample",
  key: crypto.randomUUID(),
  references: [],
};
const snapshot: Snapshot = projectAgent(base, []);
const command = JSON.parse(requestBody(turn));
async function fixture(
  policy: string,
  run: (
    call: (path: string, body?: unknown) => Promise<Response>,
    calls: string[],
    env: NodeJS.ProcessEnv,
  ) => Promise<void>,
) {
  const calls: string[] = [];
  const env = { FRAME_EXECUTION: policy, FAL_KEY: "synthetic" };
  const client = {
    agent: {
      responses: {
        create: async ({ input }: any) => {
          calls.push("create");
          const prompt = input[0].content[0].text;
          if (prompt === "deny") throw { status: 403 };
          if (prompt === "lost") throw { status: 502, responseId: base.id };
          if (prompt === "unknown") throw { status: 502 };
          return {
            ...base,
            artifacts: prompt === "broken" ? [{ id: "artifact" }] : [],
          };
        },
        retrieve: async () => {
          calls.push("retrieve");
          if (calls.at(-2) === "create") throw { status: 502 };
          return { ...base, artifacts: [] };
        },
        answer: async () => {
          calls.push("answer");
          return { ...base, artifacts: [] };
        },
        cancel: async () => {
          calls.push("cancel");
          return { ...base, status: "cancelled", artifacts: [] };
        },
        async *stream() {
          calls.push("stream");
          yield { ...base, artifacts: [] };
        },
      },
      artifacts: {
        retrieve: async () => {
          calls.push("artifact");
          return null;
        },
      },
    },
  };
  const app = createApp(
    client as unknown as Parameters<typeof createApp>[0],
    env,
    () =>
      ({
        submit: async (model: string) => {
          calls.push(model);
          return { request_id: "id" };
        },
      }) as unknown as QueueClient,
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin =
    "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api";
  try {
    await run(
      (path, body) =>
        fetch(
          origin + path,
          body
            ? {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              }
            : {},
        ),
      calls,
      env,
    );
  } finally {
    server.closeAllConnections();
    server.close();
  }
}
test("policy blocks Agent creation and answer before SDK, permits read, stream and cancel", () =>
  fixture("model", async (call, calls) => {
    assert.equal((await call("/responses", command)).status, 403);
    assert.equal((await call("/responses/resp_demo/answer", {})).status, 403);
    assert.deepEqual(calls, []);
    assert.equal(
      (await call("/responses/resp_demo?refreshMedia=1")).status,
      200,
    );
    await (await call("/responses/resp_demo/stream")).text();
    assert.equal(
      (await (await call("/responses/resp_demo/cancel", {})).json()).status,
      "cancelled",
    );
    assert.deepEqual(calls, ["retrieve", "stream", "cancel"]);
  }));
test("model permission guards new submission, allows receipt lookup and rejects unknown kinds", () =>
  fixture("agent", async (call, calls, env) => {
    const body = { ...command, kind: "image" };
    assert.equal((await call("/models", body)).status, 403);
    for (const kind of ["video", "unknown", "fal-ai/minimax/video-01"])
      assert.equal((await call("/models", { ...body, kind })).status, 400);
    assert.deepEqual(calls, []);
    env.FRAME_EXECUTION = "both";
    assert.equal((await call("/models", body)).status, 200);
    env.FRAME_EXECUTION = "invalid";
    assert.equal((await call("/models/submissions/" + body.key)).status, 200);
    assert.equal((await call("/responses", command)).status, 403);
    assert.deepEqual(calls, ["fal-ai/flux/schnell"]);
  }));
test("Agent denial never falls back, different body cannot reuse mutation key", () =>
  fixture("both", async (call, calls) => {
    const denied = await call("/responses", { ...command, prompt: "deny" });
    assert.equal((await denied.json()).agentAuthorization, "failed");
    assert.equal((await call("/responses", command)).status, 409);
    assert.deepEqual(calls, ["create"]);
  }));
test("acceptance checkpoint survives interrupted body before first snapshot and exact replay returns ID", () =>
  fixture("both", async (call, calls) => {
    const body = { ...command, prompt: "broken" };
    let saved: Turn = {
      ...turn,
      mode: "agent",
      requestBody: JSON.stringify(body),
    };
    await assert.rejects(
      acceptedSnapshot(await call("/responses", body), (id) => {
        saved = { ...saved, acceptedId: id };
      }),
    );
    assert.equal(saved.acceptedId, base.id);
    assert.equal(recoveryAction(saved), "refresh");
    assert.equal(
      (await (await call("/responses", body)).json()).responseId,
      base.id,
    );
    assert.equal((await call("/responses/" + saved.acceptedId)).status, 200);
    assert.deepEqual(calls, ["create", "artifact", "retrieve"]);
  }));
test("accepted error and failed retrieval survive reload without another creation", () =>
  fixture("both", async (call, calls) => {
    const body = { ...command, prompt: "lost" };
    const { responseId } = await (await call("/responses", body)).json();
    assert.equal(responseId, base.id);
    const saved = {
      ...turn,
      acceptedId: responseId,
      requestBody: JSON.stringify(body),
    };
    assert.equal((await call("/responses/" + responseId)).status, 502);
    const restored = restoreHistory(
      JSON.stringify([{ id: "c", title: "c", turns: [saved] }]),
    )[0].turns[0];
    assert.equal(recoveryAction(restored), "refresh");
    assert.equal(requestBody(restored), JSON.stringify(body));
    assert.equal(
      reconcileSnapshot(restored, { ...snapshot, id: "wrong" }),
      restored,
    );
    assert.equal((await call("/responses/" + responseId)).status, 200);
    assert.deepEqual(calls, ["create", "retrieve", "retrieve"]);
  }));
test("unknown outcome has no automatic replacement submission", () =>
  fixture("both", async (call, calls) => {
    const result = await call("/responses", { ...command, prompt: "unknown" });
    assert.equal(result.status, 502);
    assert.equal((await result.json()).responseId, undefined);
    assert.deepEqual(calls, ["create"]);
  }));
test("restore explicit and legacy identities without guessing ambiguous modes", () => {
  assert.deepEqual(selection({ ...turn, mode: "agent" }), { mode: "agent" });
  assert.deepEqual(selection({ ...turn, snapshot }), { mode: "agent" });
  for (const kind of Object.keys(MODEL_IDS) as (keyof typeof MODEL_IDS)[])
    assert.deepEqual(selection({ ...turn, mode: "model", modelKind: kind }), {
      mode: "model",
      kind,
    });
  assert.equal(selection(turn), undefined);
  assert.equal(selection({ ...turn, mode: "model" }), undefined);
  assert.equal(selection({ ...turn, snapshot, modelKind: "image" }), undefined);
  assert.equal(
    selection({ ...turn, mode: "model", modelKind: "video" }),
    undefined,
  );
  assert.equal(referenceCount([]), "0 references");
  assert.equal(
    referenceCount([{ url: "https://example.invalid", mime: "image/png" }]),
    "1 reference",
  );
});
test("response and conversation tokens remain separate, missing and null costs are unavailable", () => {
  assert.equal(normalizeUsage(null), null);
  assert.equal(normalizeUsage(undefined), undefined);
  assert.equal(usageLabel(snapshot), "Settled cost unavailable");
  const s = projectAgent(
    {
      ...base,
      usage: {
        input_tokens: 5,
        output_tokens: 0,
        cost: { currency: "USD", estimated: 1.1, reserved: 2, settled: null },
      },
      fal: {
        ...base.fal,
        model_usage: { scope: "conversation_model", input_tokens: 3 },
      },
    },
    [],
  );
  assert.equal(s.usage?.cost?.settled, null);
  const label = usageLabel(s);
  assert.match(label, /Estimated 1.1 USD/);
  assert.match(label, /Reserved 2 USD/);
  assert.match(label, /Response input 5 tokens/);
  assert.match(label, /Conversation model input 3 tokens/);
  assert.doesNotMatch(label, /8 tokens/);
  assert.match(label, /output 0 tokens/);
  assert.match(label, /Settled cost unavailable/);
  for (const settled of [0, 0.02])
    assert.ok(
      usageLabel({
        ...s,
        usage: { cost: { currency: "USD", settled } },
      }).includes("Settled " + settled + " USD"),
    );
});
test("invalid usage fields, missing currency and invented totals are excluded", () => {
  const raw = {
    input_tokens: -2,
    output_tokens: 1.5,
    total_tokens: 20,
    cost: { estimated: 4 },
  };
  assert.equal(
    JSON.stringify(normalizeUsage(raw as unknown as AgentResponse["usage"])),
    "{}",
  );
  const cost = normalizeUsage({
    cost: { currency: "USD", estimated: NaN, reserved: Infinity, settled: -2 },
  })?.cost;
  assert.equal(JSON.stringify(cost), '{"currency":"USD"}');
});
test("projection keeps failures, links and prompts but removes hidden metadata and sensitive provider strings", () => {
  const fake = "Authorization: Bearer sk-synthetic";
  const signed = "https://example.invalid/?signature=private";
  const artifact = {
    id: "a",
    revision: 1 as const,
    type: "fal.artifact" as const,
    kind: "media" as const,
    produced_by: "op",
    metadata: { hidden: fake },
    data: signed,
  };
  const raw = {
    ...base,
    fal: {
      ...base.fal,
      activities: [{ arguments: "internal tool payload", output: fake }],
    },
    usage: { input_tokens: 3, raw: fake },
    output: [
      artifact,
      {
        type: "fal.operation",
        kind: "generate",
        name: "Image",
        id: "op",
        status: "failed",
        artifact_ids: ["a"],
        error: { code: "denied", message: signed },
      },
      {
        type: "message",
        id: "m",
        role: "assistant",
        status: "completed",
        content: [
          { type: "output_text", text: "Visible", annotations: [fake] },
        ],
      },
    ],
    error: { code: "denied", message: fake },
  };
  const projected = projectAgent(raw as unknown as typeof base, [artifact]);
  const text = JSON.stringify(projected);
  assert.doesNotMatch(
    text,
    /synthetic|signature|internal tool|activities|arguments|hidden/,
  );
  assert.match(text, /failed/);
  assert.match(text, /produced_by/);
  assert.match(text, /Visible/);
  for (const secret of [fake, signed, "FAL_KEY=synthetic", "sk-synthetic"])
    assert.doesNotMatch(progressLog(secret), /synthetic|private/);
});
for (const action of [
  "double click",
  "Enter and click",
  "rapid repeated interactions",
  "second tab restoring pending work",
]) {
  test(action + " permits one execution", async () => {
    let held = false,
      calls = 0;
    const locks = {
      request: async (
        _name: string,
        _opts: unknown,
        fn: (x: unknown) => Promise<boolean>,
      ) => {
        if (held) return fn(null);
        held = true;
        try {
          return await fn({});
        } finally {
          held = false;
        }
      },
    } as unknown as LockManager;
    const first = createSubmissionGate(),
      second = action.includes("tab") ? createSubmissionGate() : first;
    const submit = async () => {
      calls++;
      await Promise.resolve();
    };
    const results = await Promise.all([
      first(submit, locks, {} as Storage),
      second(submit, locks, {} as Storage),
      second(submit, locks, {} as Storage),
    ]);
    assert.deepEqual(results, [true, false, false]);
    assert.equal(calls, 1);
  });
}

test("approved answers stay on the existing Agent and conflict on changed decision", () =>
  fixture("agent", async (call, calls) => {
    const path = "/responses/resp_demo/answer",
      body = {
        key: crypto.randomUUID(),
        input_request_id: "q",
        answer: { kind: "approval", decision: "approve" },
      };
    assert.equal((await call(path, body)).status, 200);
    assert.equal(
      (
        await call(path, {
          ...body,
          answer: { ...body.answer, decision: "reject" },
        })
      ).status,
      409,
    );
    assert.deepEqual(calls, ["answer"]);
  }));
test("lease fallback coordinates tabs and releases after interruption", async () => {
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, val: string) => map.set(key, val),
    removeItem: (key: string) => map.delete(key),
  };
  const a = createSubmissionGate(),
    b = createSubmissionGate();
  let calls = 0;
  await assert.rejects(
    a(
      async () => {
        assert.equal(
          await b(
            async () => {
              calls++;
            },
            undefined,
            storage,
          ),
          false,
        );
        throw new Error("interrupted");
      },
      undefined,
      storage,
    ),
  );
  assert.equal(
    await b(
      async () => {
        calls++;
      },
      undefined,
      storage,
    ),
    true,
  );
  assert.equal(calls, 1);
});
test("a later snapshot omitting usage retains previously reported values without accumulating tokens", () => {
  const old = {
    ...snapshot,
    usage: { input_tokens: 4 },
    fal: {
      ...snapshot.fal,
      model_usage: { scope: "conversation_model" as const, output_tokens: 2 },
    },
  };
  const next = reconcileSnapshot(
    { ...turn, snapshot: old },
    { ...snapshot, usage: undefined },
  );
  assert.equal(next.snapshot?.usage?.input_tokens, 4);
  assert.equal(next.snapshot?.fal.model_usage?.output_tokens, 2);
  assert.equal(reconcileSnapshot(next, snapshot).snapshot?.usage, null);
});
