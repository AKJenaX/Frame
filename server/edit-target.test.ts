import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "./app.js";
import { MODEL_IDS } from "./model-contract.js";
import { modelRequestBody } from "../src/model.js";
import { requestBody } from "../src/recovery.js";
import { refinementTargetIndex, referenceInputs } from "../src/references.js";
import type { Reference, Turn } from "../src/types.js";

test("new edits send the chosen base first through both real routes with fake provider clients", async () => {
  const agentCalls: { input: unknown; options: unknown }[] = [];
  const modelCalls: { model: string; input: unknown }[] = [];
  const client = {
    agent: {
      responses: {
        create: async (input: unknown, options: unknown) => {
          agentCalls.push({ input, options });
          return {
            id: "local-result",
            status: "completed",
            output: [],
            output_text: "",
            artifacts: [],
            pending_inputs: [],
            usage: null,
            error: null,
            fal: {
              sequence_number: 1,
              phase: "completed",
              pending_input_ids: [],
              final_artifact_ids: [],
            },
          };
        },
      },
    },
  } as unknown as Parameters<typeof createApp>[0];
  const queueFactory = (() => ({
    submit: async (model: string, { input }: { input: unknown }) => {
      modelCalls.push({ model, input });
      return { request_id: "local-model" };
    },
  })) as unknown as NonNullable<Parameters<typeof createApp>[2]>;
  const app = createApp(
    client,
    { FAL_KEY: "fixture", FRAME_EXECUTION: "both" },
    queueFactory,
  );
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const post = (path: string, body: string) =>
    fetch(origin + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

  const references: Reference[] = ["previous", "selected", "lighting"].map(
    (name) => ({
      name,
      url: "https://example.invalid/" + name + ".png",
      mime: "image/png",
      source: "generated",
    }),
  );
  const [previous, selected, lighting] = references;
  const turn: Turn = {
    id: "turn",
    key: crypto.randomUUID(),
    prompt: "Warm the lighting.",
    references,
    editTargetIndex: refinementTargetIndex(references, selected.url),
  };
  const expectedPrompt =
    "Edit the first attached image as the base image. Use all other attachments only as supporting references.\n\nEdit brief:\nWarm the lighting.";
  try {
    const agentBody = requestBody({
      ...turn,
      mode: "agent",
      previousId: "local-previous",
      references: referenceInputs(references),
    });
    assert.equal(JSON.parse(agentBody).editTargetIndex, 1);
    assert.equal((await post("/api/responses", agentBody)).status, 200);
    assert.deepEqual(agentCalls, [
      {
        input: {
          input: [
            {
              role: "user",
              content: [
                { type: "input_text", text: expectedPrompt },
                ...[selected, previous, lighting].map(({ url }) => ({
                  type: "input_image",
                  image_url: url,
                })),
              ],
            },
          ],
          previous_response_id: "local-previous",
          fal: { on_ambiguity: "ask" },
        },
        options: { idempotencyKey: turn.key },
      },
    ]);

    for (const kind of ["nano-banana-edit", "gpt-image-edit"] as const) {
      const modelTurn = {
        ...turn,
        mode: "model" as const,
        modelKind: kind,
        key: crypto.randomUUID(),
      };
      const body = modelRequestBody(modelTurn);
      assert.equal(JSON.parse(body).editTargetIndex, 1);
      assert.equal((await post("/api/models", body)).status, 200);
      assert.equal((await post("/api/models", body)).status, 200);
      assert.equal(
        (
          await post(
            "/api/models",
            JSON.stringify({ ...JSON.parse(body), editTargetIndex: 0 }),
          )
        ).status,
        409,
      );
      assert.deepEqual(modelCalls.at(-1), {
        model: MODEL_IDS[kind],
        input: {
          prompt: expectedPrompt,
          image_urls: [selected.url, previous.url, lighting.url],
          num_images: 1,
          output_format: "png",
        },
      });
      assert.equal(
        modelRequestBody({
          ...modelTurn,
          editTargetIndex: 0,
          requestBody: body,
        }),
        body,
      );
    }
    assert.equal(modelCalls.length, 2);
    assert.deepEqual(
      references.map(({ name }) => name),
      ["previous", "selected", "lighting"],
    );

    const invalid = {
      ...JSON.parse(agentBody),
      key: crypto.randomUUID(),
      editTargetIndex: 9,
    };
    assert.equal(
      (await post("/api/responses", JSON.stringify(invalid))).status,
      400,
    );
    assert.equal(
      (
        await post(
          "/api/responses",
          JSON.stringify({
            ...invalid,
            editTargetIndex: 0,
            references: [
              { url: "https://example.invalid/ref.mp4", mime: "video/mp4" },
            ],
          }),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await post(
          "/api/models",
          JSON.stringify({
            ...invalid,
            kind: "gpt-image-edit",
            previousId: undefined,
          }),
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await post(
          "/api/models",
          JSON.stringify({
            ...invalid,
            kind: "image",
            references: [],
            editTargetIndex: 0,
            previousId: undefined,
          }),
        )
      ).status,
      400,
    );
    assert.equal(agentCalls.length, 1);
    assert.equal(modelCalls.length, 2);
    assert.equal(
      requestBody({ ...turn, editTargetIndex: 0, requestBody: agentBody }),
      agentBody,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
