import { permitted } from "./execution.js";
import type { RequestHandler } from "express";
import { sharedAccess } from "./access.js";

// Configuration inspection only: this handler must never call fal.
export function createHealthHandler(env: () => NodeJS.ProcessEnv): RequestHandler {
  return (req, res) => {
    const config = env();
    const shared = sharedAccess(
      { host: config.HOST, production: config.NODE_ENV === "production" },
      req.socket.remoteAddress || "",
      req.headers.host || "",
      !!(req.headers.forwarded || Object.keys(req.headers).some((h) => h.startsWith("x-forwarded-"))),
    );
    const blocked = shared && !config.APP_ACCESS_TOKEN?.trim();
    res.json({
      execution: {
        agent: permitted("agent", config.FRAME_EXECUTION ?? "both"),
        model: permitted("model", config.FRAME_EXECUTION ?? "both"),
      },
      configured: !!config.FAL_KEY?.trim() && !blocked,
      protected: !!config.APP_ACCESS_TOKEN || shared,
      agentAuthorization: "unverified",
      ...(blocked ? { error: "Shared access is disabled until the server owner configures APP_ACCESS_TOKEN." } : {}),
    });
  };
}
