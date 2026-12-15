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
  modelRequestBody,
  modelSubmission,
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
const turn = (): Turn => ({
  ...command(),
  mode: "model",
  modelKind: "image",
  id: "turn",
});
const image = {
  images: [
    { url: "https://fixtures.invalid/image.jpeg", content_type: "image/jpeg" },
  ],
};

test("model command validates prompt, model selection, UUID and strict text-only references", () => {
  assert.equal(modelCommand.parse(command()).kind, "image");
  for (const patch of [
    { prompt: " " },
    { prompt: "x".repeat(2001) },
    { kind: "other" },
    { key: "bad" },
    { references: [{ url: "https://fixtures.invalid/ref.png" }] },
    { previousId: "agent-response" },
  ])
    assert.equal(
      modelCommand.safeParse({ ...command(), ...patch }).success,
      false,
    );
  assert.equal(
    modelCommand.safeParse({ ...command(), kind: "video" }).success,
    true,
  );
});
test("image normalization preserves provider URLs and identifies Model API source", () => {
  const files = normalizeModelResult("image", "request", image);
  assert.equal(files[0].files?.[0].url, image.images[0].url);
  assert.equal(files[0].metadata?.source, "fal Model API");
  assert.equal(files[0].media_type, "image");
});
test("video normalization handles documented absent MIME and preserves the video URL", () => {
  const file = normalizeModelResult("video", "request", {
    video: { url: "https://fixtures.invalid/video.mp4" },
  })[0];
  assert.equal(file.files?.[0].mime_type, "video/mp4");
  assert.equal(file.media_type, "video");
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
  run: (base: string, calls: string[]) => Promise<void>,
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
  const queue = {
    submit: async (model: string, options: { input: unknown }) => {
      calls.push(`submit:${model}`);
      assert.ok(options.input);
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
      return {
        data:
          model === MODEL_IDS.image
            ? image
            : { video: { url: "https://fixtures.invalid/result.mp4" } },
      };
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
test("image and video lifecycle exposes actual status, logs and normalized files", async () => {
  await fixture(async (base, calls) => {
    for (const kind of ["image", "video"] as const) {
      const task = await (
        await post(base, "/models", { ...command(), kind })
      ).json();
      const path = taskPath({ ...turn(), modelTask: task });
      const result = await (await fetch(base + path)).json();
      assert.equal(result.mode, "model");
      assert.equal(result.status, "COMPLETED");
      assert.equal(result.artifacts[0].media_type, kind);
      assert.deepEqual(result.logs, ["Synthetic provider progress"]);
      assert.equal(unresolved({ ...turn(), modelTask: result }), false);
    }
    assert.ok(!calls.includes("agent"));
  });
});
test("cancellation reports only requested because alpha.4 discards provider confirmation", async () => {
  await fixture(async (base, calls) => {
    const response = await post(
      base,
      "/models/tasks/video/synthetic-request/cancel",
      {},
    );
    const data = await response.json();
    assert.equal(data.cancelRequested, true);
    assert.equal(data.status, undefined);
    assert.match(data.message, /may still finish/);
    assert.deepEqual(calls, [`cancel:${MODEL_IDS.video}`]);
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
        await fetch(base + "/models/tasks/video/synthetic-request")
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
      assert.equal((await post(base, "/models", body)).status, 504);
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
