import { Router } from "express";
import { createFalClient } from "@fal-ai/client";
import type { AgentArtifact, QueueClient } from "@fal-ai/client";
import { z } from "zod";
import { MODEL_IDS } from "./model-contract.js";
import type { ModelKind, ModelTask } from "./model-contract.js";
import { upstreamFailure, type FailureContext } from "./errors.js";

export const modelCommand = z
  .object({
    key: z.uuid(),
    prompt: z.string().trim().min(1).max(2000),
    kind: z.enum(["image", "video"]),
    references: z.array(z.never()).max(0).default([]),
  })
  .strict();

export class ModelError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
// The pinned SDK hard-codes retries for queue.submit. A fresh client per submit
// prevents a second POST reaching the network, even after a retryable HTTP error.
// Agent client configuration is untouched.
export function modelQueue(fetcher: typeof fetch = fetch): QueueClient {
  let posted = false;
  let firstFailure: { status: number } | undefined;
  return createFalClient({
    credentials: () => process.env.FAL_KEY || "",
    fetch: async (url, init) => {
      if (init?.method?.toUpperCase() === "POST") {
        if (posted)
          throw (
            firstFailure ||
            new ModelError(
              409,
              "Submission outcome is uncertain. No second submission was sent.",
            )
          );
        posted = true;
      }
      try {
        const response = await fetcher(url, init);
        if (!response.ok && init?.method?.toUpperCase() === "POST")
          firstFailure = { status: response.status };
        return response;
      } catch (error) {
        if (init?.method?.toUpperCase() === "POST")
          firstFailure = { status: 502 };
        throw error;
      }
    },
  }).queue;
}

export async function bounded<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  ms: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new ModelError(
              504,
              "Model API connection timed out. The job may still run; recover its existing ID. Do not resubmit.",
            ),
          );
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeModelResult(
  kind: ModelKind,
  id: string,
  data: unknown,
): AgentArtifact[] {
  const file = z.object({
    url: z.url().refine((u) => u.startsWith("https://")),
    content_type: z.string().optional(),
  });
  const parsed =
    kind === "image"
      ? z.object({ images: z.array(file).min(1).max(4) }).parse(data).images
      : [z.object({ video: file }).parse(data).video];
  return parsed.map((f, index) => {
    const mime =
      f.content_type || (kind === "image" ? "image/jpeg" : "video/mp4");
    if (
      !(
        kind === "image"
          ? ["image/jpeg", "image/png", "image/webp"]
          : ["video/mp4", "video/webm"]
      ).includes(mime)
    )
      throw new ModelError(
        502,
        "The model returned an unsupported media type.",
      );
    return {
      id: `model:${id}:${index}`,
      type: "fal.artifact",
      kind: "media",
      media_type: kind,
      revision: 1,
      metadata: { source: "fal Model API", model: MODEL_IDS[kind] },
      files: [{ role: "output", url: f.url, mime_type: mime }],
    };
  });
}

export function modelFailure(
  error: unknown,
  operation: FailureContext["operation"] = "submit",
) {
  if (error instanceof ModelError)
    return { status: error.status, error: error.message };
  return upstreamFailure(error, { source: "model", operation });
}

export function createModelRouter(
  queueFactory: () => QueueClient = modelQueue,
  timeoutMs = 30000,
) {
  const router = Router();
  // Process-local receipts: browser recovery only looks these up, never POSTs again.
  // No eviction: at capacity refuse new submissions rather than forget paid work.
  const receipts = new Map<
    string,
    { body: string; task: Promise<ModelTask> }
  >();
  const params = z.object({
    kind: z.enum(["image", "video"]),
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/),
  });
  const cancellations = new Set<string>();
  const handle =
    (
      fn: (
        req: import("express").Request,
        res: import("express").Response,
      ) => Promise<unknown>,
    ) =>
    async (req: import("express").Request, res: import("express").Response) => {
      try {
        await fn(req, res);
      } catch (e) {
        const failure =
          e instanceof z.ZodError
            ? {
                status: 400,
                error:
                  "Invalid Model API input or request identity. Use a prompt of 1–2000 characters and no references.",
              }
            : modelFailure(
                e,
                req.path.endsWith("/cancel")
                  ? "cancel"
                  : req.path.startsWith("/tasks/")
                    ? "status"
                    : "submit",
              );
        res.status(failure.status).json({
          error: failure.error,
          ...("diagnostic" in failure
            ? { diagnostic: failure.diagnostic }
            : {}),
        });
      }
    };
  router.post(
    "/",
    handle(async (req, res) => {
      const command = modelCommand.parse(req.body),
        body = JSON.stringify(command);
      let receipt = receipts.get(command.key);
      if (receipt && receipt.body !== body)
        throw new ModelError(
          409,
          "This saved submission key belongs to a different request.",
        );
      if (!receipt) {
        if (receipts.size >= 1000)
          throw new ModelError(
            503,
            "Model submission receipt capacity reached. Recover existing tasks; contact the operator before restarting.",
          );
        const queue = queueFactory();
        const task = bounded(
          (signal) =>
            queue.submit(MODEL_IDS[command.kind], {
              input:
                command.kind === "image"
                  ? {
                      prompt: command.prompt,
                      image_size: "landscape_16_9",
                      num_images: 1,
                      output_format: "jpeg",
                      enable_safety_checker: true,
                    }
                  : { prompt: command.prompt, prompt_optimizer: true },
              abortSignal: signal,
            }),
          timeoutMs,
        ).then((result) => ({
          mode: "model" as const,
          id: result.request_id,
          kind: command.kind,
          model: MODEL_IDS[command.kind],
          status: "IN_QUEUE" as const,
          queuePosition: result.queue_position,
          logs: [],
          artifacts: [],
        }));
        receipt = { body, task };
        receipts.set(command.key, receipt);
      }
      res.json(await receipt.task);
    }),
  );
  router.get(
    "/submissions/:key",
    handle(async (req, res) => {
      const key = z.uuid().parse(req.params.key),
        receipt = receipts.get(key);
      if (!receipt)
        throw new ModelError(
          410,
          "No submission receipt is available in this server process. The outcome is unknown; no generation was retried. Check fal request history before starting a new request.",
        );
      res.json(await receipt.task);
    }),
  );
  async function read(kind: ModelKind, id: string): Promise<ModelTask> {
    const queue = queueFactory();
    const status = await bounded(
      (signal) =>
        queue.status(MODEL_IDS[kind], {
          requestId: id,
          logs: true,
          abortSignal: signal,
        }),
      timeoutMs,
    );
    let artifacts: AgentArtifact[] = [];
    let error: ModelTask["error"];
    if (status.status === "COMPLETED") {
      try {
        const result = await bounded(
          (signal) =>
            queue.result(MODEL_IDS[kind], {
              requestId: id,
              abortSignal: signal,
            }),
          timeoutMs,
        );
        try {
          artifacts = normalizeModelResult(kind, id, result.data);
        } catch (e) {
          if (e instanceof ModelError) throw e;
          throw new ModelError(
            502,
            "The completed model result has missing or invalid media. Refresh this existing task; no replacement generation was started.",
          );
        }
      } catch (e) {
        const failure = modelFailure(e, "result");
        error = {
          status: failure.status,
          message: failure.error,
          ...("diagnostic" in failure
            ? { diagnostic: failure.diagnostic }
            : {}),
        };
      }
    }
    return {
      mode: "model",
      id,
      kind,
      model: MODEL_IDS[kind],
      status: status.status,
      queuePosition:
        status.status === "IN_QUEUE" ? status.queue_position : undefined,
      logs:
        "logs" in status
          ? status.logs.slice(-30).map((log) => log.message)
          : [],
      artifacts,
      cancelRequested: cancellations.has(`${kind}:${id}`),
      error,
    };
  }
  router.get(
    "/tasks/:kind/:id",
    handle(async (req, res) => {
      const { kind, id } = params.parse(req.params);
      res.json(await read(kind, id));
    }),
  );
  router.post(
    "/tasks/:kind/:id/cancel",
    handle(async (req, res) => {
      const { kind, id } = params.parse(req.params);
      await bounded(
        (signal) =>
          queueFactory().cancel(MODEL_IDS[kind], {
            requestId: id,
            abortSignal: signal,
          }),
        timeoutMs,
      );
      cancellations.add(`${kind}:${id}`);
      // alpha.4 discards cancellation HTTP status/body (200 vs 202).
      // A void SDK return cannot prove cancellation completed.
      res.json({
        cancelRequested: true,
        message:
          "Cancellation requested. This SDK cannot confirm whether a running job stopped; it may still finish and incur charges.",
      });
    }),
  );
  return router;
}
