import type { RequestHandler } from "express";
type AccessConfig = {
  host?: string;
  token?: string;
  key?: string;
  production?: boolean;
};
export function loopback(host: string) {
  return [
    "localhost",
    "127.0.0.1",
    "::1",
    "[::1]",
    "::ffff:127.0.0.1",
  ].includes(host.toLowerCase());
}
export function sharedAccess(
  config: AccessConfig,
  remote: string,
  host: string,
  forwarded: boolean,
) {
  let hostname = "";
  try {
    hostname = new URL(`http://${host}`).hostname;
  } catch {
    /* Treat unknown hosts as shared. */
  }
  return (
    !!config.production ||
    !loopback(config.host || "127.0.0.1") ||
    !loopback(remote) ||
    !loopback(hostname) ||
    forwarded
  );
}
export function createAccessMiddleware(
  config: () => AccessConfig,
): RequestHandler {
  return (req, res, next) => {
    const c = config();
    const shared = sharedAccess(
      c,
      req.socket.remoteAddress || "",
      req.headers.host || "",
      !!(
        req.headers.forwarded ||
        Object.keys(req.headers).some((h) => h.startsWith("x-forwarded-"))
      ),
    );
    if (shared && !c.token?.trim()) {
      res.status(503).json({
        error:
          "Shared access is disabled. The server owner must configure APP_ACCESS_TOKEN before enabling fal operations.",
      });
      return;
    }
    if (c.token && req.headers.authorization !== `Bearer ${c.token}`) {
      res
        .status(401)
        .json({ error: "Enter the workspace access token to continue." });
      return;
    }
    if (!c.key?.trim()) {
      res.status(503).json({
        error:
          "Live generation is not connected. Add FAL_KEY to the server .env and restart. Explore the sample conversation in the meantime.",
      });
      return;
    }
    next();
  };
}
