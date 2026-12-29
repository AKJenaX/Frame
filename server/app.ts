import {
  SubmissionReceipts, ReceiptStorageError, receiptUnknown, type ReceiptStore,
} from "./submission-receipts.js";
import { prepareEditInput } from "./edit-target.js";
import { inFlight } from "./in-flight.js";
import { artifactMetrics } from "./metrics.js";
import express from "express";
import type { createFalClient } from "@fal-ai/client";
import { z } from "zod";
import path from "node:path";
import {
  command,
  answerCommand,
  uploadCommand,
  decodeUpload,
  InputError,
} from "./validation.js";
import { createAccessMiddleware } from "./access.js";
import { createReviewerAuth } from "./reviewer-auth.js";
import { createHealthHandler } from "./health.js";
import { createModelRouter } from "./models.js";
import { upstreamFailure, agentOperation } from "./errors.js";

import { agentGuard, permitted } from "./execution.js";
import { projectAgent } from "./projection.js";

export function createApp(
  client: ReturnType<typeof createFalClient>,
  env: NodeJS.ProcessEnv,
  queueFactory?: Parameters<typeof createModelRouter>[0],
  receipts: ReceiptStore = new SubmissionReceipts(),
) {
  const app = express();
  const guard = agentGuard(
    () => permitted("agent", env.FRAME_EXECUTION ?? "both"),
    receipts,
  );
  const agent = client.agent;
  const responses =
    inFlight<Awaited<ReturnType<typeof agent.responses.retrieve>>>();
  const files = inFlight<Awaited<ReturnType<typeof agent.artifacts.retrieve>>>(
    () => artifactMetrics.join("agent"),
  );
  app.disable("x-powered-by");
  // The login renderer replaces this CSP with its per-response nonce policy.
  // Only fal media hosts can be downloaded for campaign export. API calls stay local.
  app.use((_req, res, next) => {
    res.set({
      "Content-Security-Policy": [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "connect-src 'self' https://fal.media https://*.fal.media",
        "img-src 'self' https:",
        "media-src 'self' https:",
        "font-src 'self'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      // Keep Origin on same-origin login/logout POSTs, omit external referrers.
      "Referrer-Policy": "same-origin",
    });
    next();
  });
  // Both the public login and protected studio use this single Vite asset.
  app.get("/favicon.svg", (_req, res) =>
    res.sendFile(path.resolve("dist/favicon.svg")),
  );
  const reviewer = createReviewerAuth(env);
  app.get(
    "/api/health",
    createHealthHandler(() => env, reviewer?.configured),
  );
  if (reviewer) app.use(reviewer.router);
  // Check access before parsing potentially large, unauthenticated upload bodies.
  app.use(
    "/api",
    createAccessMiddleware(() => ({
      host: env.HOST,
      token: env.APP_ACCESS_TOKEN,
      key: env.FAL_KEY,
      production: env.NODE_ENV === "production",
    })),
  );
  app.use("/api", express.json({ limit: "16mb" }));
  app.use(
    "/api/models",
    createModelRouter(
      queueFactory,
      30000,
      () => permitted("model", env.FRAME_EXECUTION ?? "both"),
      receipts,
    ),
  );

  // Explicitly copy SDK getters: JSON.stringify(response) omits derived views.
  async function view(
    scope: object,
    r: Awaited<ReturnType<typeof agent.responses.retrieve>>,
    refreshMedia = false,
  ) {
    const mediaWarnings: { artifactId: string; message: string }[] = [];
    const artifacts = await Promise.all(
      r.artifacts.map(async (artifact) => {
        const expired = artifact.files?.some(
          (f) => f.url_expires_at && Date.parse(f.url_expires_at) <= Date.now(),
        );
        if (artifact.files?.length && !expired && !refreshMedia)
          return artifact;
        try {
          return await files.read(
            scope,
            JSON.stringify([r.id, artifact.id, artifact.revision]),
            () =>
              artifactMetrics.measure("agent", () =>
                agent.artifacts.retrieve(artifact.id),
              ),
          );
        } catch {
          mediaWarnings.push({
            artifactId: artifact.id,
            message:
              "fal could not refresh this artifact. Its files may be expired or unavailable. No new generation was started.",
          });
          return artifact;
        } // Keep partial results if an artifact has expired.
      }),
    );
    return { ...projectAgent(r, artifacts), mediaWarnings };
  }
  const idSchema = z.string().min(1).max(200);
  app.post("/api/responses", guard, async (req, res, next) => {
    try {
      const body: z.infer<typeof command> = res.locals.command;
      const edit = prepareEditInput(
        body.prompt,
        body.references,
        body.editTargetIndex,
      );
      const content = [
        { type: "input_text" as const, text: edit.prompt },
        ...edit.references.map((ref) =>
          ref.mime.startsWith("image/")
            ? { type: "input_image" as const, image_url: ref.url }
            : {
                type: "input_file" as const,
                file_url: ref.url,
                mime_type: ref.mime,
              },
        ),
      ];
      const r = await agent.responses.create(
        {
          input: [{ role: "user", content }],
          ...(body.previousId ? { previous_response_id: body.previousId } : {}),
          fal: { on_ambiguity: "ask" },
        },
        { idempotencyKey: body.key },
      );
      // Checkpoint acceptance before any artifact reads. Flush the ID even if
      // the body is subsequently interrupted or an artifact is slow.
      await res.locals.accept(r.id);
      res.setHeader("X-Frame-Response-Id", r.id);
      res.setHeader("Content-Type", "application/json");
      res.flushHeaders();
      res.end(JSON.stringify(await view(res.locals.readScope, r)));
    } catch (e) {
      if (res.headersSent) res.end();
      else next(e);
    }
  });
  app.get("/api/responses/submissions/:key", async (req, res) => {
    const key = z.uuid().parse(req.params.key);
    const outcome = (await receipts.get("agent", key))?.outcome;
    if (outcome?.type === "agent") {
      res.json({ responseId: outcome.responseId });
    } else {
      res.status(410).json({ error: receiptUnknown });
    }
  });
  app.get("/api/responses/:id", async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      res.json(
        await view(
          res.locals.readScope,
          await responses.read(res.locals.readScope, id, () =>
            agent.responses.retrieve(id),
          ),
          req.query.refreshMedia === "1",
        ),
      );
    } catch (e) {
      next(e);
    }
  });
  app.get("/api/responses/:id/stream", async (req, res) => {
    const controller = new AbortController();
    res.setHeader("Content-Type", "application/x-ndjson");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    res.on("close", () => controller.abort());
    const heartbeat = setInterval(() => {
      if (!res.destroyed) res.write("\n");
    }, 15000);
    try {
      for await (const r of agent.responses.stream(
        idSchema.parse(req.params.id),
        { signal: controller.signal },
      )) {
        if (res.destroyed) break;
        res.write(JSON.stringify(await view(res.locals.readScope, r)) + "\n");
      }
    } catch (e) {
      if (!controller.signal.aborted)
        res.write(
          JSON.stringify({
            streamError:
              upstreamFailure(e, { source: "agent", operation: "stream" })
                .error +
              " Use Resume to observe this existing task without generating again.",
            diagnostic: upstreamFailure(e, {
              source: "agent",
              operation: "stream",
            }).diagnostic,
          }) + "\n",
        );
    } finally {
      clearInterval(heartbeat);
      res.end();
    }
  });
  app.post("/api/responses/:id/cancel", async (req, res, next) => {
    try {
      const id = idSchema.parse(req.params.id);
      responses.forget(res.locals.readScope, id);
      const cancelled = await agent.responses.cancel(id);
      responses.forget(res.locals.readScope, id);
      res.json(await view(res.locals.readScope, cancelled));
    } catch (e) {
      next(e);
    }
  });
  app.post("/api/responses/:id/answer", guard, async (req, res, next) => {
    try {
      const body: z.infer<typeof answerCommand> = res.locals.command;
      const id = idSchema.parse(req.params.id);
      responses.forget(res.locals.readScope, id);
      const answered = await agent.responses.answer(
        id,
        {
          input_request_id: body.input_request_id,
          answer: body.answer,
        },
        { idempotencyKey: body.key },
      );
      await res.locals.accept(answered.id);
      responses.forget(res.locals.readScope, id);
      res.json(await view(res.locals.readScope, answered));
    } catch (e) {
      next(e);
    }
  });
  // Random, non-authorizing scope marker. Access middleware rotates readScope
  // on workspace changes. No credential or file information is encoded here.
  const uploadScopes = new WeakMap<object, string>();
  function uploadScope(scope: object) {
    let id = uploadScopes.get(scope);
    if (!id) {
      id = crypto.randomUUID();
      uploadScopes.set(scope, id);
    }
    return id;
  }
  app.get("/api/upload/session", (_req, res) => {
    res
      .set("Cache-Control", "no-store")
      .json({ scope: uploadScope(res.locals.readScope) });
  });
  app.post("/api/upload", async (req, res, next) => {
    try {
      const b = uploadCommand.parse(req.body);
      const bytes = decodeUpload(b.data, b.mime);
      res.locals.storageStarted = true;
      const url = await client.storage.upload(
        new File([bytes], b.name, { type: b.mime }),
      );
      res
        .set("Cache-Control", "no-store")
        .json({ url, mime: b.mime, scope: uploadScope(res.locals.readScope) });
    } catch (e) {
      next(e);
    }
  });
  app.use(
    async (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (_req.path === "/api/upload" && res.locals.storageStarted) {
        const failure = upstreamFailure(err, {
          source: "upload",
          operation: "upload",
        });
        res
          .status(failure.status)
          .json({
            uploadUncertain: true,
            error:
              "Storage did not confirm this upload. Check the original upload before trying again.",
            diagnostic: failure.diagnostic,
          });
        return;
      }
      if (err instanceof ReceiptStorageError) {
        res.status(503).json({ error: err.message });
        return;
      }
      const rejected =
        _req.path === "/api/upload" ? { uploadRejected: true } : {};
      if (err instanceof InputError) {
        res.status(err.status).json({ ...rejected, error: err.message });
        return;
      }
      if (err instanceof z.ZodError) {
        res
          .status(400)
          .json({
            ...rejected,
            error: err.issues.map((i) => i.message).join(" "),
          });
        return;
      }
      const failure = upstreamFailure(err, agentOperation(_req.path));
      const responseId =
        typeof err === "object" &&
        err &&
        "responseId" in err &&
        typeof err.responseId === "string" &&
        /^(resp_[a-zA-Z0-9_-]{1,190}|[0-9a-f-]{36})$/i.test(err.responseId)
          ? err.responseId
          : undefined;
      if (responseId && res.locals.accept) {
        try {
          await res.locals.accept(responseId);
        } catch (receiptError) {
          if (!(receiptError instanceof ReceiptStorageError)) throw receiptError;
          res.status(503).json({ error: receiptError.message, responseId });
          return;
        }
      }
      res.status(failure.status).json({
        ...rejected,
        ...(failure.status === 403 && _req.path.startsWith("/api/responses")
          ? { agentAuthorization: "failed" }
          : {}),
        responseId,
        diagnostic: failure.diagnostic,
        error:
          failure.status === 413
            ? "The request body is too large. Reference files must be 10 MB or smaller."
            : failure.status === 400
              ? "The request is invalid. Check the input or refresh this task before retrying."
              : failure.status === 409
                ? "This task or input has changed. Refresh its current state before retrying."
                : failure.status === 410 || failure.status === 404
                  ? "This task is unavailable or no longer retained by fal. No replacement generation was started."
                  : failure.status === 422
                    ? "fal rejected this input. Refresh the task and review the current question."
                    : failure.error,
      });
    },
  );
  app.use(express.static(path.resolve("dist")));
  app.get("/{*path}", (_req, res) =>
    res.sendFile(path.resolve("dist/index.html")),
  );
  return app;
}
