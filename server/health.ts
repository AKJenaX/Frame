import { permitted } from "./execution.js";
import type { RequestHandler } from "express";
import { sharedAccess } from "./access.js";

// Configuration inspection only: this handler must never call fal.
export function createHealthHandler(
  env: () => NodeJS.ProcessEnv,
  reviewerLogin?: boolean,
): RequestHandler {
  return (req, res) => {
    const config = env();
    const shared = sharedAccess(
      { host: config.HOST, production: config.NODE_ENV === "production" },
      req.socket.remoteAddress || "",
      req.headers.host || "",
      !!(
        req.headers.forwarded ||
        Object.keys(req.headers).some((h) => h.startsWith("x-forwarded-"))
      ),
    );
    const blocked =
      reviewerLogin === false ||
      (reviewerLogin === undefined &&
        shared &&
        !config.APP_ACCESS_TOKEN?.trim());
    res.set("Cache-Control", "no-store").json({
      ...(reviewerLogin !== undefined ? { reviewerLogin } : {}),
      execution: {
        agent: permitted("agent", config.FRAME_EXECUTION ?? "both"),
        model: permitted("model", config.FRAME_EXECUTION ?? "both"),
      },
      configured: !!config.FAL_KEY?.trim() && !blocked,
      protected:
        reviewerLogin !== undefined || !!config.APP_ACCESS_TOKEN || shared,
      agentAuthorization: "unverified",
      ...(blocked
        ? {
            error:
              reviewerLogin === false
                ? "Reviewer login is unavailable. Ask the workspace owner to check configuration."
                : "Shared access is disabled until the server owner configures APP_ACCESS_TOKEN.",
          }
        : {}),
    });
  };
}
