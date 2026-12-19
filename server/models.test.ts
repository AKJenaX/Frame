import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import type { QueueClient } from "@fal-ai/client";
import {
  bounded,
  createModelRouter,
  modelCommand,
  modelFailure,
  modelQueue,
  normalizeModelResult,
} from "./models.js";
import {
  MODEL_IDS,
  isModelKind,
  isEditingModel,
  modelRequestBody,
  modelSubmission,
  modelCorrection,
  preserveModelArtifacts,
  taskPath,
} from "../src/model.js";
import {
  recoveryAction,
  requestBody,
  restoreHistory,
  unresolved,
} from "../src/recovery.js";
import type { Turn } from "../src/types.js";

const command = () => ({
  key: crypto.randomUUID(),
  kind: "image",
  prompt: "Synthetic fixture, never generated",
  references: [],
});
const editReference = {
  url: "https://fixtures.invalid/reference.png",
  mime: "image/png" as const,
};
const turn = (): Turn => ({
  ...command(),
  mode: "model",
  modelKind: "image",
  id: "turn",
});
test("a confirmed rejection restores the edit draft and cannot replay the old submission", () => {
  const rejected: Turn = {
    ...turn(),
    modelKind: "nano-banana-edit",
    references: [editReference],
    modelSubmissionStarted: true,
    modelSubmissionRejected: true,
    error: "Rejected",
  };
  const [restored] = restoreHistory(
    JSON.stringify([{ id: "chat", title: "Edit", turns: [rejected] }]),
  )[0].turns;
  assert.equal(unresolved(restored), false);
  assert.equal(recoveryAction(restored), undefined);
  assert.throws(() => modelSubmission(restored), /new submission/);
  assert.deepEqual(modelCorrection(restored), {
    prompt: rejected.prompt,
    references: [editReference],
    kind: "nano-banana-edit",
  });
  const uncertain = { ...restored, modelSubmissionRejected: undefined };
  assert.equal(modelCorrection(uncertain), undefined);
  assert.equal(unresolved(uncertain), true);
  assert.equal(modelSubmission(uncertain).body, undefined);
});

const image = {
  images: [
    { url: "https://fixtures.invalid/image.jpeg", content_type: "image/jpeg" },
  ],
};

test("a failed refresh keeps the previous result and the new retrieval error", () => {
  const task = {
    mode: "model",
    id: "existing-task",
    kind: "image",
    model: MODEL_IDS.image,
    status: "COMPLETED",
    logs: [],
    artifacts: normalizeModelResult("image", "existing-task", image),
  } as const;
  const previous = { ...task, logs: [] };
  const failed = {
    ...previous,
    artifacts: [],
    error: { status: 502, message: "Result unavailable" },
  };
  assert.deepEqual(preserveModelArtifacts(previous, failed), {
    ...failed,
    artifacts: previous.artifacts,
  });
  const unrelated = { ...failed, id: "different-task" };
  assert.equal(preserveModelArtifacts(previous, unrelated), unrelated);
  assert.equal(preserveModelArtifacts(previous, previous), previous);
});

test("model command validates prompt, model selection, UUID and strict text-only references", () => {
  assert.equal(modelCommand.parse(command()).kind, "image");
  for (const patch of [
    { prompt: " " },
    { prompt: "x".repeat(2001) },
    { kind: "other" },
    { kind: "video" },
    { kind: "constructor" },
    { key: "bad" },
    { references: [{ url: "https://fixtures.invalid/ref.png" }] },
    { previousId: "agent-response" },
  ])
    assert.equal(
      modelCommand.safeParse({ ...command(), ...patch }).success,
      false,
    );
  for (const kind of ["nano-banana-edit", "gpt-image-edit"]) {
    assert.ok(
      modelCommand.safeParse({
        ...command(),
        kind,
        references: [editReference],
      }).success,
    );
    for (const references of [
      [],
      [{ ...editReference, mime: "video/mp4" }],
      [{ ...editReference, url: "http://fixtures.invalid/ref.png" }],
      Array(5).fill(editReference),
    ]) {
      assert.equal(
        modelCommand.safeParse({ ...command(), kind, references }).success,
        false,
      );
    }
  }
});
test("image normalization preserves provider URLs and identifies Model API source", () => {
  const files = normalizeModelResult("image", "request", image);
  assert.equal(files[0].files?.[0].url, image.images[0].url);
  assert.equal(files[0].metadata?.source, "fal Model API");
  assert.equal(files[0].media_type, "image");
});
test("edited image normalization uses the model output format when MIME is absent", () => {
  const file = normalizeModelResult("gpt-image-edit", "request", {
    images: [editReference],
  })[0];
  assert.equal(file.files?.[0].mime_type, "image/png");
  assert.equal(file.metadata?.model, "openai/gpt-image-2/edit");
});
test("missing, insecure and wrong-type model media are visible errors", () => {
  for (const data of [
    {},
    { images: [] },
    { images: [{ url: "javascript:alert(1)" }] },
    {
      images: [
        { url: "https://fixtures.invalid/image", content_type: "text/html" },
      ],
    },
  ])
    assert.throws(() => normalizeModelResult("image", "id", data));
});
test("upstream auth, credits, limits and network failures map safely without Agent claims", () => {
  for (const status of [401, 402, 403, 404, 422, 429, 500]) {
    const result = modelFailure({
      status,
      message: "DO-NOT-EXPOSE upstream payload",
    });
    assert.equal(result.status, status);
    assert.ok(!result.error.includes("DO-NOT-EXPOSE"));
  }
  assert.match(modelFailure({ status: 403 }).error, /access was forbidden/);
  assert.equal(modelFailure(new Error("network")).status, 502);
});
test("connection timeout aborts observation without cancelling or resubmitting a paid task", async () => {
  let signal: AbortSignal | undefined;
  await assert.rejects(
    bounded((s) => {
      signal = s;
      return new Promise(() => {});
    }, 5),
    /timed out/,
  );
  assert.equal(signal?.aborted, true);
});
test("Model API recovery after dispatch uses GET-only receipt lookup, including reload", () => {
  const t = turn();
  assert.equal(modelSubmission(t).path, "/models");
  assert.equal(JSON.parse(modelSubmission(t).body!).key, t.key);
  const saved = {
    ...t,
    modelSubmissionStarted: true,
    requestBody: modelRequestBody(t),
  };
  const restored = restoreHistory(
    JSON.stringify([
      { id: "chat", title: "Model", updated: 1, turns: [saved] },
    ]),
  )[0].turns[0];
  assert.equal(modelSubmission(restored).body, undefined);
  assert.equal(modelSubmission(restored).path, `/models/submissions/${t.key}`);
  assert.equal(recoveryAction(restored), "retry");
  assert.equal(unresolved(restored), true);
});
test("Agent command body and default recovery remain separate and backwards compatible", () => {
  const t = {
    ...turn(),
    mode: undefined,
    modelKind: undefined,
    previousId: "agent-existing",
  };
  assert.deepEqual(JSON.parse(requestBody(t)), {
    prompt: t.prompt,
    key: t.key,
    references: [],
    previousId: "agent-existing",
  });
  assert.equal(recoveryAction(t), "retry");
  assert.throws(() => modelSubmission(t), /Agent requests/);
  assert.throws(() =>
    modelRequestBody({
      ...turn(),
      references: [
        { url: "https://fixtures.invalid/a.png", mime: "image/png" },
      ],
    }),
  );
});

test("HTTP submission and receipt recovery retain safe credit diagnostics on 403 without another POST", async () => {
  await fixture(
    async (base, calls) => {
      const body = command();
      for (const response of [
        await post(base, "/models", body),
        await fetch(base + `/models/submissions/${body.key}`),
      ]) {
        assert.equal(response.status, 403);
        const data = await response.json();
        assert.equal(data.modelSubmissionRejected, true);
        assert.equal(data.diagnostic.category, "credits");
        assert.equal(data.diagnostic.operation, "submit");
        assert.equal(data.diagnostic.httpStatus, 403);
        assert.doesNotMatch(JSON.stringify(data), /SYNTHETIC_PRIVATE/);
      }
      assert.deepEqual(calls, [`submit:${MODEL_IDS.image}`]);
    },
    403,
    30000,
    {
      failureBody: {
        detail: "User is locked. Reason: Exhausted balance. SYNTHETIC_PRIVATE",
      },
    },
  );
});

async function fixture(
  run: (base: string, calls: string[], inputs: unknown[]) => Promise<void>,
  failure?: number,
  timeout = 30000,
  behavior: {
    resultFailure?: number;
    hangSubmit?: boolean;
    status?: "IN_QUEUE" | "IN_PROGRESS";
    failureBody?: unknown;
  } = {},
) {
  const calls: string[] = [];
  const inputs: unknown[] = [];
  const queue = {
    submit: async (model: string, options: { input: unknown }) => {
      calls.push(`submit:${model}`);
      inputs.push(options.input);
      if (failure) throw { status: failure, body: behavior.failureBody };
      if (behavior.hangSubmit) return new Promise(() => {});
      return {
        request_id: "synthetic-request",
        status: "IN_QUEUE",
        queue_position: 2,
      };
    },
    status: async (model: string) => {
      calls.push(`status:${model}`);
      return {
        request_id: "synthetic-request",
        status: behavior.status || "COMPLETED",
        queue_position: 3,
        logs: [{ message: "Synthetic provider progress" }],
      };
    },
    result: async (model: string) => {
      calls.push(`result:${model}`);
      if (behavior.resultFailure) throw { status: behavior.resultFailure };
      return { data: image };
    },
    cancel: async (model: string) => {
      calls.push(`cancel:${model}`);
    },
  } as unknown as QueueClient;
  const app = express();
  app.use(express.json());
  app.use(
    "/models",
    createModelRouter(() => queue, timeout),
  );
  app.post("/responses", (_req, res) => {
    calls.push("agent");
    res.json({ id: "agent-unchanged" });
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    await run(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      calls,
      inputs,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
}
const post = (base: string, path: string, body: unknown) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("queue service submits once, reuses its receipt, rejects changed body and never calls Agent", async () => {
  await fixture(async (base, calls) => {
    const body = command();
    assert.equal((await post(base, "/models", body)).status, 200);
    assert.equal((await post(base, "/models", body)).status, 200);
    assert.equal(
      (await fetch(base + `/models/submissions/${body.key}`)).status,
      200,
    );
    assert.equal(
      (await post(base, "/models", { ...body, prompt: "changed" })).status,
      409,
    );
    assert.deepEqual(calls, [`submit:${MODEL_IDS.image}`]);
    assert.equal((await post(base, "/responses", {})).status, 200);
    assert.equal(calls.at(-1), "agent");
  });
});
test("unknown receipt refuses replay and validation prevents upstream calls", async () => {
  await fixture(async (base, calls) => {
    assert.equal(
      (await fetch(base + `/models/submissions/${crypto.randomUUID()}`)).status,
      410,
    );
    assert.equal(
      (
        await post(base, "/models", {
          ...command(),
          references: ["unsupported"],
        })
      ).status,
      400,
    );
    assert.deepEqual(calls, []);
  });
});
test("all six allowed endpoints submit the correct input and use the same endpoint for status and result", async () => {
  assert.deepEqual(Object.values(MODEL_IDS), [
    "fal-ai/flux/schnell",
    "fal-ai/flux/dev",
    "google/nano-banana-2.1",
    "openai/gpt-image-2",
    "google/nano-banana-2.1/edit",
    "openai/gpt-image-2/edit",
  ]);
  await fixture(async (base, calls, inputs) => {
    for (const kind of Object.keys(MODEL_IDS).filter(isModelKind)) {
      const references = isEditingModel(kind) ? [editReference] : [];
      const body = { ...command(), kind, references };
      const response = await post(base, "/models", body);
      assert.equal(response.status, 200);
      const task = await response.json();
      const result = await (
        await fetch(base + taskPath({ ...turn(), modelTask: task }))
      ).json();
      assert.equal(result.mode, "model");
      assert.equal(result.status, "COMPLETED");
      assert.equal(result.artifacts[0].media_type, "image");
      assert.deepEqual(result.logs, ["Synthetic provider progress"]);
      assert.equal(unresolved({ ...turn(), modelTask: result }), false);
      const expectedOptions =
        kind === "image" || kind === "flux-dev"
          ? {
              image_size: "landscape_16_9",
              output_format: "jpeg",
              enable_safety_checker: true,
            }
          : { output_format: "png" };
      assert.deepEqual(inputs.at(-1), {
        prompt: body.prompt,
        num_images: 1,
        ...expectedOptions,
        ...(references.length ? { image_urls: [editReference.url] } : {}),
      });
      assert.deepEqual(
        calls.slice(-3),
        ["submit", "status", "result"].map(
          (operation) => operation + ":" + MODEL_IDS[kind],
        ),
      );
    }
  });
});
test("retired video is rejected by submit, status and cancel without invoking the queue", async () => {
  await fixture(async (base, calls) => {
    assert.equal(
      (await post(base, "/models", { ...command(), kind: "video" })).status,
      400,
    );
    assert.equal(
      (await fetch(base + "/models/tasks/video/synthetic-request")).status,
      400,
    );
    assert.equal(
      (await post(base, "/models/tasks/video/synthetic-request/cancel", {}))
        .status,
      400,
    );
    assert.deepEqual(calls, []);
  });
  const archived = { ...turn(), modelKind: "video" as const };
  assert.equal(recoveryAction(archived), undefined);
  assert.throws(() => modelSubmission(archived), /allowed/);
});
test("cancellation reports only requested because alpha.4 discards provider confirmation", async () => {
  await fixture(async (base, calls) => {
    const response = await post(
      base,
      "/models/tasks/gpt-image-edit/synthetic-request/cancel",
      {},
    );
    const data = await response.json();
    assert.equal(data.cancelRequested, true);
    assert.equal(data.status, undefined);
    assert.match(data.message, /may still finish/);
    assert.deepEqual(calls, [`cancel:${MODEL_IDS["gpt-image-edit"]}`]);
  });
});
test("upstream 403 is Model-specific, retained by receipt and never triggers Agent fallback", async () => {
  await fixture(async (base, calls) => {
    const body = command();
    const response = await post(base, "/models", body);
    const data = await response.json();
    assert.equal(response.status, 403);
    assert.equal(data.agentAuthorization, undefined);
    assert.equal(
      (await fetch(base + `/models/submissions/${body.key}`)).status,
      403,
    );
    assert.deepEqual(calls, [`submit:${MODEL_IDS.image}`]);
  }, 403);
});
test("pinned SDK submit retries cannot send a second POST", async () => {
  let posts = 0;
  const queue = modelQueue(async () => {
    posts++;
    return new Response(JSON.stringify({ detail: "synthetic 503" }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    });
  });
  // Synthetic fetch ignores all headers; no credential is printed or sent upstream.
  await assert.rejects(
    queue.submit(MODEL_IDS.image, { input: { prompt: "fixture" } }),
    (error: unknown) => (error as { status?: number }).status === 503,
  );
  assert.equal(posts, 1);
});
test("queued and running states are provider states, with no premature result fetch", async () => {
  for (const status of ["IN_QUEUE", "IN_PROGRESS"] as const)
    await fixture(
      async (base, calls) => {
        const response = await (
          await fetch(base + "/models/tasks/image/synthetic-request")
        ).json();
        assert.equal(response.status, status);
        assert.equal(
          response.queuePosition,
          status === "IN_QUEUE" ? 3 : undefined,
        );
        assert.deepEqual(calls, [`status:${MODEL_IDS.image}`]);
      },
      undefined,
      30000,
      { status },
    );
});
test("completed queue status retains result/credit errors instead of claiming success", async () => {
  await fixture(
    async (base) => {
      const task = await (
        await fetch(base + "/models/tasks/gpt-image-edit/synthetic-request")
      ).json();
      assert.equal(task.status, "COMPLETED");
      assert.equal(task.error.status, 402);
      assert.equal(task.artifacts.length, 0);
      assert.equal(recoveryAction({ ...turn(), modelTask: task }), "refresh");
      assert.equal(unresolved({ ...turn(), modelTask: task }), true);
    },
    undefined,
    30000,
    { resultFailure: 402 },
  );
});
test("timed-out submission retains uncertain receipt and cannot cause another submit", async () => {
  await fixture(
    async (base, calls) => {
      const body = command();
      const first = await post(base, "/models", body);
      assert.equal(first.status, 504);
      assert.equal((await first.json()).modelSubmissionRejected, undefined);
      assert.equal(
        (await fetch(base + `/models/submissions/${body.key}`)).status,
        504,
      );
      assert.equal((await post(base, "/models", body)).status, 504);
      assert.deepEqual(calls, [`submit:${MODEL_IDS.image}`]);
    },
    undefined,
    5,
    { hangSubmit: true },
  );
});
