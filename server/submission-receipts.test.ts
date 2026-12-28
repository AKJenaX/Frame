import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "./app.js";
import {
  persistentSubmissionReceipts,
  submissionDigest,
  SubmissionReceipts,
} from "./submission-receipts.js";

test("receipt claims and accepted IDs survive reopening the database", async () => {
  const directory = mkdtempSync(join(tmpdir(), "frame-receipts-"));
  const file = join(directory, "receipts.sqlite");
  const command = { key: crypto.randomUUID(), prompt: "private brief" };
  try {
    const first = new SubmissionReceipts(file);
    try {
      assert.equal(
        first.claim("agent", command.key, submissionDigest(command)),
        true,
      );
      const other = new SubmissionReceipts(file);
      try {
        assert.equal(
          other.claim("agent", command.key, submissionDigest(command)),
          false,
        );
        assert.equal(other.get("agent", command.key)?.outcome, undefined);
      } finally {
        other.close();
      }
    } finally {
      first.close();
    }

    const reopened = new SubmissionReceipts(file);
    try {
      assert.equal(
        reopened.claim("agent", command.key, submissionDigest(command)),
        false,
      );
      assert.equal(reopened.get("agent", command.key)?.outcome, undefined);
      assert.doesNotMatch(
        JSON.stringify(reopened.get("agent", command.key)),
        /private brief/,
      );
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("new app instance recovers receipts without repeating a provider submission", async () => {
  const directory = mkdtempSync(join(tmpdir(), "frame-restart-"));
  const file = join(directory, "receipts.sqlite");
  const agentBody = {
    key: crypto.randomUUID(),
    prompt: "Private prompt",
    references: [],
  };
  const modelBody = { ...agentBody, key: crypto.randomUUID(), kind: "image" };
  const unknownBody = {
    ...agentBody,
    key: crypto.randomUUID(),
    prompt: "Lose the reply",
  };
  const rejectedBody = {
    ...modelBody,
    key: crypto.randomUUID(),
    prompt: "Reject the request",
  };
  const fake = {
    id: "resp_local_saved",
    status: "completed",
    output: [],
    output_text: "",
    pending_inputs: [],
    artifacts: [],
    usage: null,
    error: null,
    fal: {
      sequence_number: 1,
      phase: "completed",
      pending_input_ids: [],
      final_artifact_ids: [],
    },
  };
  let agentCalls = 0;
  let modelCalls = 0;
  const client = {
    agent: {
      responses: {
        create: async ({
          input,
        }: {
          input: { content: { text: string }[] }[];
        }) => {
          agentCalls++;
          if (input[0].content[0].text === unknownBody.prompt)
            throw { status: 502 };
          return fake;
        },
        retrieve: async () => fake,
      },
    },
  } as unknown as Parameters<typeof createApp>[0];
  const queue = (() => ({
    submit: async (
      _model: string,
      { input }: { input: { prompt: string } },
    ) => {
      modelCalls++;
      if (input.prompt === rejectedBody.prompt)
        throw {
          status: 403,
          body: { detail: "insufficient credits, private provider text" },
        };
      return { request_id: "local-model-id", queue_position: 2 };
    },
  })) as unknown as NonNullable<Parameters<typeof createApp>[2]>;

  async function withApp(
    store: SubmissionReceipts,
    check: (
      call: (path: string, body?: unknown) => Promise<Response>,
    ) => Promise<void>,
    policy = "both",
  ) {
    const server = createApp(
      client,
      { FAL_KEY: "test-only", FRAME_EXECUTION: policy },
      queue,
      store,
    ).listen(0, "127.0.0.1");
    await once(server, "listening");
    const origin =
      "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api";
    try {
      await check((path, body) =>
        fetch(
          origin + path,
          body === undefined
            ? {}
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
              },
        ),
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      store.close();
    }
  }

  try {
    await withApp(new SubmissionReceipts(file), async (call) => {
      assert.equal(
        (await call("/responses", agentBody)).headers.get(
          "X-Frame-Response-Id",
        ),
        fake.id,
      );
      assert.equal((await call("/models", modelBody)).status, 200);
      assert.equal((await call("/responses", unknownBody)).status, 502);
      assert.equal((await call("/models", rejectedBody)).status, 403);
    });
    await withApp(
      new SubmissionReceipts(file),
      async (call) => {
        assert.deepEqual(
          await (await call("/responses/submissions/" + agentBody.key)).json(),
          { responseId: fake.id },
        );
        assert.equal((await call("/responses/" + fake.id)).status, 200);
        const model = await (
          await call("/models/submissions/" + modelBody.key)
        ).json();
        assert.equal(model.id, "local-model-id");
        assert.equal(model.kind, "image");
        assert.equal(model.queuePosition, 2);
        assert.equal(
          (await call("/responses/submissions/" + unknownBody.key)).status,
          410,
        );
        const rejected = await call("/models/submissions/" + rejectedBody.key);
        assert.equal(rejected.status, 403);
        const details = await rejected.json();
        assert.equal(details.modelSubmissionRejected, true);
        assert.equal(details.diagnostic.category, "credits");
        assert.doesNotMatch(JSON.stringify(details), /private provider text/);
      },
      "none",
    );
    await withApp(new SubmissionReceipts(file), async (call) => {
      const duplicate = await call("/responses", agentBody);
      assert.equal(duplicate.status, 409);
      assert.equal((await duplicate.json()).responseId, fake.id);
      assert.equal((await call("/responses", unknownBody)).status, 409);
      assert.equal((await call("/models", modelBody)).status, 200);
      assert.equal(
        (await call("/models", { ...modelBody, prompt: "Different" })).status,
        409,
      );
    });
    await withApp(
      persistentSubmissionReceipts({ NODE_ENV: "production" }),
      async (call) => {
        assert.equal(
          (await call("/responses", { ...agentBody, key: crypto.randomUUID() }))
            .status,
          503,
        );
        assert.equal(
          (await call("/models", { ...modelBody, key: crypto.randomUUID() }))
            .status,
          503,
        );
      },
    );
    assert.equal(agentCalls, 2);
    assert.equal(modelCalls, 2);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
