import { command, answerCommand } from "./validation.js";
import {
  SubmissionReceipts,
  submissionDigest,
  receiptUnknown,
  ReceiptStorageError,
  type ReceiptStore,
} from "./submission-receipts.js";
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
export function agentGuard(
  allowed = () => permitted("agent"),
  receipts: ReceiptStore = new SubmissionReceipts(),
): RequestHandler {
  return async (req, res, next) => {
    if (!allowed()) {
      res.status(403).json(blocked("agent"));
      return;
    }
    const parsed = (req.params.id ? answerCommand : command).parse(req.body);
    res.locals.command = parsed;
    const key = parsed.key;
    const digest = submissionDigest([req.path, req.body]);
    if (!(await receipts.claim("agent", key, digest))) {
      const receipt = await receipts.get("agent", key);
      if (!receipt) {
        res.status(503).json({
          error:
            "Submission receipt capacity reached. Recover existing tasks and contact the workspace owner.",
        });
      } else if (receipt.digest !== digest) {
        res.status(409).json({
          error:
            "This key belongs to a different request. Recover the original request.",
        });
      } else {
        const responseId =
          receipt.outcome?.type === "agent"
            ? receipt.outcome.responseId
            : undefined;
        res.status(409).json({
          responseId,
          error: responseId
            ? "Already accepted. Recover the existing response."
            : receiptUnknown,
        });
      }
      return;
    }
    res.locals.accept = async (responseId: string) => {
      if (
        typeof responseId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,200}$/.test(responseId)
      )
        throw new ReceiptStorageError();
      await receipts.complete("agent", key, { type: "agent", responseId });
    };
    next();
  };
}
