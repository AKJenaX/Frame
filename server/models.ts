import {
  SubmissionReceipts, ReceiptStorageError, submissionDigest, receiptUnknown, type ReceiptStore,
} from "./submission-receipts.js";
import { prepareEditInput, validEditTarget } from "./edit-target.js";
import { inFlight } from "./in-flight.js";
import { artifactMetrics } from "./metrics.js";
import { blocked, permitted } from "./execution.js";
import { progressLog } from "./projection.js";
import { Router } from "express";
import { createFalClient } from "@fal-ai/client";
import type { AgentArtifact, QueueClient } from "@fal-ai/client";
import { z } from "zod";
import { MODEL_IDS, isModelKind, isEditingModel } from "./model-contract.js";
import type { ModelKind, ModelTask } from "./model-contract.js";
import { reference } from "./validation.js";
import { upstreamFailure, type FailureContext } from "./errors.js";

const modelKindSchema = z.custom<ModelKind>(isModelKind);
const imageReference = reference.refine(({ mime }) =>
  mime.startsWith("image/"),
);

export const modelCommand = z
  .object({
    key: z.uuid(),
    prompt: z.string().trim().min(1).max(2000),
    kind: modelKindSchema,
    references: z.array(imageReference).max(4).default([]),
    editTargetIndex: z.number().int().nonnegative().optional(),
  })
  .strict()
  .refine(
    ({ kind, references }) => isEditingModel(kind) === references.length > 0,
  )
  .refine(
    ({ references, editTargetIndex }) =>
      validEditTarget(references, editTargetIndex),
    {
      path: ["editTargetIndex"],
      message: "The edit target must be an attached image.",
    },
  );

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
  const parsed = z
    .object({ images: z.array(file).min(1).max(4) })
    .parse(data).images;
  return parsed.map((f, index) => {
    const mime =
      f.content_type ||
      (kind === "image" || kind === "flux-dev" ? "image/jpeg" : "image/png");
    if (!["image/jpeg", "image/png", "image/webp"].includes(mime))
      throw new ModelError(
        502,
        "The model returned an unsupported media type.",
      );
    return {
      id: `model:${id}:${index}`,
      type: "fal.artifact",
      kind: "media",
      media_type: "image",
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
  allowed = () => permitted("model"),
  receipts: ReceiptStore = new SubmissionReceipts(),
) {
  const router = Router();
  const results = inFlight<AgentArtifact[]>(() =>
    artifactMetrics.join("model"),
  );
  const params = z.object({
    kind: modelKindSchema,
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
          e instanceof ReceiptStorageError
            ? { status: 503, error: e.message }
            : e instanceof z.ZodError
            ? {
                status: 400,
                error:
                  "Invalid Model API input or request identity. Choose an allowed model and a prompt of 1–2000 characters. Image editing needs 1–4 HTTPS image references. Text-to-image takes no references.",
              }
            : modelFailure(
                e,
                req.path.endsWith("/cancel")
                  ? "cancel"
                  : req.path.startsWith("/tasks/")
                    ? "status"
                    : "submit",
              );
        // Only submission failures and recorded submission receipts can establish
        // rejection. Missing receipts and uncertain transport failures cannot.
        const submission =
          req.path === "/" ||
          (req.path.startsWith("/submissions/") && !(e instanceof z.ZodError));
        const rejected =
          submission && [400, 401, 402, 403, 413, 422].includes(failure.status);
        res.status(failure.status).json({
          ...(rejected ? { modelSubmissionRejected: true } : {}),
          error: failure.error,
          ...("diagnostic" in failure
            ? { diagnostic: failure.diagnostic }
            : {}),
        });
      }
    };
  async function respondFromReceipt(res: import("express").Response, key: string) {
    const receipt = await receipts.get("model", key);
    const outcome = receipt?.outcome;
    if (outcome?.type === "model") {
      res.json({
        mode: "model",
        id: outcome.id,
        kind: outcome.kind,
        model: MODEL_IDS[outcome.kind],
        status: "IN_QUEUE",
        queuePosition: outcome.queuePosition,
        logs: [],
        artifacts: [],
      });
      return;
    }
    if (outcome?.type === "failure") {
      const { status, error, diagnostic } = outcome.failure;
      res.status(status).json({
        ...([400, 401, 402, 403, 413, 422].includes(status)
          ? { modelSubmissionRejected: true }
          : {}),
        error,
        diagnostic,
      });
      return;
    }
    res.status(receipt ? 409 : 410).json({ error: receiptUnknown });
  }

  router.post(
    "/",
    handle(async (req, res) => {
      const command = modelCommand.parse(req.body);
      const digest = submissionDigest(command);
      async function replay() {
        const existing = await receipts.get("model", command.key);
        if (!existing) return false;
        if (existing.digest !== digest)
          throw new ModelError(409, "This saved submission key belongs to a different request.");
        await respondFromReceipt(res, command.key);
        return true;
      }
      if (await replay()) return;
      if (!allowed()) {
        res.status(403).json({ ...blocked("model"), modelSubmissionRejected: true });
        return;
      }
      const input = prepareEditInput(command.prompt, command.references, command.editTargetIndex);
      if (!(await receipts.claim("model", command.key, digest))) {
        if (!(await replay())) res.status(503).json({
          error: "Submission receipt capacity reached. Recover existing tasks and contact the workspace owner.",
          modelSubmissionRejected: true,
        });
        return;
      }
      let result;
      try {
        const queue = queueFactory();
        result = await bounded(
          (signal) =>
            queue.submit(MODEL_IDS[command.kind], {
              input: {
                prompt: input.prompt,
                num_images: 1,
                ...(command.kind === "image" || command.kind === "flux-dev"
                  ? {
                      image_size: "landscape_16_9",
                      output_format: "jpeg",
                      enable_safety_checker: true,
                    }
                  : { output_format: "png" }),
                ...(isEditingModel(command.kind)
                  ? { image_urls: input.references.map(({ url }) => url) }
                  : {}),
              },
              abortSignal: signal,
            }),
          timeoutMs,
        );
      } catch (error) {
        await receipts.complete("model", command.key, { type: "failure", failure: modelFailure(error, "submit") });
        await respondFromReceipt(res, command.key);
        return;
      }
      if (typeof result.request_id !== "string" || !/^[a-zA-Z0-9_-]{1,200}$/.test(result.request_id))
        throw new ModelError(502, receiptUnknown);
      await receipts.complete("model", command.key, {
        type: "model",
        id: result.request_id,
        kind: command.kind,
        queuePosition: Number.isFinite(result.queue_position) ? result.queue_position : undefined,
      });
      await respondFromReceipt(res, command.key);
    }),
  );
  router.get(
    "/submissions/:key",
    handle(async (req, res) => {
      await respondFromReceipt(res, z.uuid().parse(req.params.key));
    }),
  );
  async function read(
    scope: object,
    kind: ModelKind,
    id: string,
  ): Promise<ModelTask> {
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
        artifacts = await results.read(
          scope,
          JSON.stringify([kind, id]),
          async () => {
            const result = await artifactMetrics.measure("model", () =>
              bounded(
                (signal) =>
                  queue.result(MODEL_IDS[kind], {
                    requestId: id,
                    abortSignal: signal,
                  }),
                timeoutMs,
              ),
            );
            try {
              return normalizeModelResult(kind, id, result.data);
            } catch (e) {
              if (e instanceof ModelError) throw e;
              throw new ModelError(
                502,
                "The completed model result has missing or invalid media. Refresh this existing task; no replacement generation was started.",
              );
            }
          },
        );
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
          ? status.logs.slice(-30).map((log) => progressLog(log.message))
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
      res.json(await read(res.locals.readScope ?? router, kind, id));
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
