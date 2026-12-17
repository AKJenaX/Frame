import { command, answerCommand } from "./validation.js";
import { createHash } from "node:crypto";
import type { RequestHandler } from "express";

export type Mode = "agent" | "model";
export function permitted(
  mode: Mode,
  policy = process.env.FRAME_EXECUTION ?? "both",
) {
  return policy === "both" || policy === mode;
}
export function blocked(mode: Mode) {
  return {
    executionBlocked: true,
    error:
      (mode === "agent" ? "Agent SDK" : "Model API") +
      " execution is blocked by workspace policy. Contact the workspace owner. Existing tasks can still be checked or cancelled.",
  };
}

// Bind Agent mutation keys to a validated command, including the answer target.
// Keep only the digest and accepted ID, never the prompt or reference URLs.
export function agentGuard(allowed = () => permitted("agent")): RequestHandler {
  const receipts = new Map<
    string,
    { digest: string; pending: boolean; id?: string }
  >();
  return (req, res, next) => {
    if (!allowed()) {
      res.status(403).json(blocked("agent"));
      return;
    }
    const parsed = (req.params.id ? answerCommand : command).parse(req.body);
    res.locals.command = parsed;
    const key = parsed.key;
    const digest = createHash("sha256")
      .update(JSON.stringify([req.path, req.body]))
      .digest("hex");
    const old = receipts.get(key);
    if (old && old.digest !== digest) {
      res.status(409).json({
        error:
          "This key belongs to a different request. Recover the original request.",
      });
      return;
    }
    if (old?.pending || old?.id) {
      res.status(409).json({
        responseId: old.id,
        error: old.id
          ? "Already accepted. Recover the existing response."
          : "Submission in progress. Check the original tab before retrying.",
      });
      return;
    }
    if (!old && receipts.size >= 10000) {
      res.status(503).json({
        error: "Submission receipt limit reached. Contact the workspace owner.",
      });
      return;
    }
    const entry = old ?? { digest, pending: true };
    entry.pending = true;
    receipts.set(key, entry);
    res.locals.accept = (id: string) => {
      entry.id = id;
    };
    res.locals.finishMutation = () => {
      entry.pending = false;
    };
    next();
  };
}
