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
  // A workspace has one accepted identity. Rotate its opaque read scope if
  // the authorization configuration changes during the lifetime of this app.
  let previous: AccessConfig | undefined;
  let scope = {};
  return (req, res, next) => {
    const c = config();
    const rejected =
      req.path === "/upload"
        ? { uploadRejected: true }
        : req.method === "POST" && /^\/models\/?$/.test(req.path)
          ? { modelSubmissionRejected: true }
          : {};
    const shared = sharedAccess(
      c,
      req.socket.remoteAddress || "",
      req.headers.host || "",
      !!(
        req.headers.forwarded ||
        Object.keys(req.headers).some((h) => h.startsWith("x-forwarded-"))
      ),
    );
    if (!res.locals.reviewerAuthenticated && shared && !c.token?.trim()) {
      res.status(503).json({
        ...rejected,
        error:
          "Shared access is disabled. The server owner must configure APP_ACCESS_TOKEN before enabling fal operations.",
      });
      return;
    }
    if (
      !res.locals.reviewerAuthenticated &&
      c.token &&
      req.headers.authorization !== `Bearer ${c.token}`
    ) {
      res.status(401).json({
        ...rejected,
        error: "Enter the workspace access token to continue.",
      });
      return;
    }
    if (!c.key?.trim()) {
      res.status(503).json({
        ...rejected,
        error:
          "Live generation is not connected. Add FAL_KEY to the server .env and restart. Explore the sample conversation in the meantime.",
      });
      return;
    }
    if (c.token !== previous?.token || c.key !== previous?.key) scope = {};
    previous = c;
    res.locals.readScope = scope;
    next();
  };
}
