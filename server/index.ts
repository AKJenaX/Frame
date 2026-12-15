import "dotenv/config";
import express from "express";
import { createFalClient } from "@fal-ai/client";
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
import { createHealthHandler } from "./health.js";
import { createModelRouter } from "./models.js";
import { upstreamFailure, agentOperation } from "./errors.js";

const app = express();
const client = createFalClient({
  credentials: () => process.env.FAL_KEY || "",
});
const agent = client.agent;
app.disable("x-powered-by");
app.get(
  "/api/health",
  createHealthHandler(() => process.env),
);
// Check access before parsing potentially large, unauthenticated upload bodies.
app.use(
  "/api",
  createAccessMiddleware(() => ({
    host: process.env.HOST,
    token: process.env.APP_ACCESS_TOKEN,
    key: process.env.FAL_KEY,
    production: process.env.NODE_ENV === "production",
  })),
);
app.use("/api", express.json({ limit: "16mb" }));
app.use("/api/models", createModelRouter());

// Explicitly copy SDK getters: JSON.stringify(response) omits derived views.
async function view(
  r: Awaited<ReturnType<typeof agent.responses.retrieve>>,
  refreshMedia = false,
) {
  const mediaWarnings: { artifactId: string; message: string }[] = [];
  const artifacts = await Promise.all(
    r.artifacts.map(async (artifact) => {
      const expired = artifact.files?.some(
        (f) => f.url_expires_at && Date.parse(f.url_expires_at) <= Date.now(),
      );
      if (artifact.files?.length && !expired && !refreshMedia) return artifact;
      try {
        return await agent.artifacts.retrieve(artifact.id);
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
  return {
    id: r.id,
    status: r.status,
    fal: r.fal,
    output: r.output,
    text: r.output_text,
    artifacts,
    pending: r.pending_inputs,
    error: r.error,
    mediaWarnings,
  };
}
const idSchema = z.string().min(1).max(200);
app.post("/api/responses", async (req, res, next) => {
  try {
    const body = command.parse(req.body);
    const content = [
      { type: "input_text" as const, text: body.prompt },
      ...body.references.map((ref) =>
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
    res.json(await view(r));
  } catch (e) {
    next(e);
  }
});
app.get("/api/responses/:id", async (req, res, next) => {
  try {
    res.json(
      await view(
        await agent.responses.retrieve(idSchema.parse(req.params.id)),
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
      res.write(JSON.stringify(await view(r)) + "\n");
    }
  } catch (e) {
    if (!controller.signal.aborted)
      res.write(
        JSON.stringify({
          streamError:
            upstreamFailure(e, { source: "agent", operation: "stream" }).error +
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
    res.json(
      await view(await agent.responses.cancel(idSchema.parse(req.params.id))),
    );
  } catch (e) {
    next(e);
  }
});
app.post("/api/responses/:id/answer", async (req, res, next) => {
  try {
    const body = answerCommand.parse(req.body);
    res.json(
      await view(
        await agent.responses.answer(
          idSchema.parse(req.params.id),
          {
            input_request_id: body.input_request_id,
            answer: body.answer,
          },
          { idempotencyKey: body.key },
        ),
      ),
    );
  } catch (e) {
    next(e);
  }
});
app.post("/api/upload", async (req, res, next) => {
  try {
    const b = uploadCommand.parse(req.body);
    const bytes = decodeUpload(b.data, b.mime);
    const url = await client.storage.upload(
      new File([bytes], b.name, { type: b.mime }),
    );
    res.json({ url, mime: b.mime });
  } catch (e) {
    next(e);
  }
});
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    if (err instanceof InputError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof z.ZodError) {
      res
        .status(400)
        .json({ error: err.issues.map((i) => i.message).join(" ") });
      return;
    }
    const failure = upstreamFailure(err, agentOperation(_req.path));
    res.status(failure.status).json({
      ...(failure.status === 403 && _req.path.startsWith("/api/responses")
        ? { agentAuthorization: "failed" }
        : {}),
      ...(typeof err === "object" &&
      err !== null &&
      "responseId" in err &&
      typeof err.responseId === "string" &&
      /^(resp_[a-zA-Z0-9_-]{1,190}|[0-9a-f-]{36})$/i.test(err.responseId)
        ? { responseId: err.responseId }
        : {}),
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
const port = Number(process.env.PORT || 3001);
app.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log(`Frame API: http://127.0.0.1:${port}`),
);
