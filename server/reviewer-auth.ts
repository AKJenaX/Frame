import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { Router, urlencoded } from "express";
import type { Response } from "express";
import { loopback } from "./access.js";

const lifetime = 8 * 60 * 60 * 1000;
const windowMs = 60_000;
const maxAttempts = 8;
const maxSessions = 32;

function credentials(env: NodeJS.ProcessEnv) {
  const fields = /^([0-9a-f]{32}):([0-9a-f]{128})$/i.exec(
    env.REVIEWER_PASSWORD_HASH ?? "",
  );
  if (!fields || !env.REVIEWER_USERNAME?.trim()) return;
  try {
    const origin = new URL(env.REVIEWER_ORIGIN ?? "");
    if (
      origin.href !== origin.origin + "/" ||
      origin.username ||
      origin.password ||
      (origin.protocol !== "https:" &&
        (env.NODE_ENV === "production" ||
          origin.protocol !== "http:" ||
          !loopback(origin.hostname)))
    )
      return;
    return {
      origin,
      username: env.REVIEWER_USERNAME,
      salt: Buffer.from(fields[1], "hex"),
      hash: Buffer.from(fields[2], "hex"),
    };
  } catch {
    return;
  }
}

function loginPage(res: Response, status = 200, error = "") {
  res.set({
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
  });
  return res
    .status(status)
    .type("html")
    .send(
      '<!doctype html><html lang="en"><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        "<title>Reviewer login · Frame</title>" +
        "<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#141315;color:#f9ede6;font:1rem system-ui}main{width:min(24rem,calc(100% - 4rem));margin:1rem;padding:1.5rem;border:1px solid #50423b;border-radius:1rem;background:#201c1c}h1{margin-top:0}label,input,button{display:block;width:100%;box-sizing:border-box}input,button{margin:.4rem 0 1rem;padding:.75rem;border:1px solid #8e776c;border-radius:.5rem;font:inherit}input{color:inherit;background:#171515}button{background:#f0c2a7;color:#211613;cursor:pointer}button:focus-visible,input:focus-visible{outline:2px solid #ffd2b4;outline-offset:3px}p{color:#ffd2b4}</style>" +
        "<main><h1>Frame reviewer login</h1>" +
        (error ? '<p role="alert">' + error + "</p>" : "") +
        '<form method="post" action="/login"><label>Login ID<input name="username" autocomplete="username" required maxlength="128"></label>' +
        '<label>Password<input type="password" name="password" autocomplete="current-password" required maxlength="256"></label>' +
        '<button type="submit">Log in</button></form></main></html>',
    );
}

function verify(password: string, salt: Buffer, hash: Buffer) {
  return new Promise<boolean>((resolve, reject) => {
    scrypt(
      password,
      salt,
      hash.length,
      { N: 32768, r: 8, p: 3, maxmem: 64 << 20 },
      (error, derived) => {
        if (error) reject(error);
        else resolve(timingSafeEqual(derived, hash));
      },
    );
  });
}

/** Single-instance reviewer workspace. Sessions expire and a restart revokes them. */
export function createReviewerAuth(env: NodeJS.ProcessEnv, now = Date.now) {
  if (
    env.NODE_ENV !== "production" &&
    env.REVIEWER_ORIGIN === undefined &&
    env.REVIEWER_USERNAME === undefined &&
    env.REVIEWER_PASSWORD_HASH === undefined
  )
    return;

  const router = Router();
  const config = credentials(env);
  if (!config) {
    router.use((_req, res) => {
      res
        .set("Cache-Control", "no-store")
        .status(503)
        .type("text")
        .send(
          "Reviewer login is unavailable. Ask the workspace owner to check the server configuration.",
        );
    });
    return { router, configured: false };
  }

  const secure = config.origin.protocol === "https:";
  const cookieName = secure ? "__Host-frame-reviewer" : "frame-reviewer";
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: "strict" as const,
    path: "/",
  };
  const sessions = new Map<string, number>();
  let windowEnds = 0;
  let attempts = 0;
  let verifying = false;

  function sweep() {
    for (const [id, expiry] of sessions)
      if (expiry <= now()) sessions.delete(id);
  }

  function session(cookie: string | undefined) {
    const token = cookie
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(cookieName + "="))
      ?.slice(cookieName.length + 1);
    sweep();
    return token && sessions.has(token) ? token : undefined;
  }

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method !== "GET" &&
      req.method !== "HEAD" &&
      req.get("Origin") !== config.origin.origin
    ) {
      res
        .status(403)
        .json({ error: "Submit this request from the Frame studio." });
      return;
    }
    next();
  });
  router.get("/login", (req, res) => {
    if (session(req.headers.cookie)) res.redirect(303, "/");
    else loginPage(res);
  });
  router.post(
    "/login",
    urlencoded({ extended: false, limit: "4kb", parameterLimit: 2 }),
    async (req, res) => {
      if (now() >= windowEnds) {
        windowEnds = now() + windowMs;
        attempts = 0;
      }
      if (attempts >= maxAttempts || verifying) {
        res.set(
          "Retry-After",
          String(Math.max(1, Math.ceil((windowEnds - now()) / 1000))),
        );
        loginPage(res, 429, "Too many login attempts. Try again shortly.");
        return;
      }
      const { username, password } = req.body ?? {};
      attempts++;
      if (
        typeof username !== "string" ||
        username.length > 128 ||
        typeof password !== "string" ||
        password.length > 256
      ) {
        loginPage(res, 401, "Invalid login ID or password.");
        return;
      }

      verifying = true;
      try {
        if (
          !(await verify(password, config.salt, config.hash)) ||
          username !== config.username
        ) {
          loginPage(res, 401, "Invalid login ID or password.");
          return;
        }
        const previous = session(req.headers.cookie);
        if (previous) sessions.delete(previous);
        if (sessions.size >= maxSessions) {
          loginPage(
            res,
            503,
            "The reviewer workspace has too many open sessions. Log out of another session or try again later.",
          );
          return;
        }
        const id = randomBytes(32).toString("base64url");
        sessions.set(id, now() + lifetime);
        attempts = 0;
        res
          .cookie(cookieName, id, { ...cookieOptions, maxAge: lifetime })
          .redirect(303, "/");
      } catch {
        loginPage(res, 503, "Reviewer login is temporarily unavailable.");
      } finally {
        verifying = false;
      }
    },
  );
  router.use("/login", (_req, res) => {
    res.sendStatus(405);
  });
  router.post("/logout", (req, res) => {
    const id = session(req.headers.cookie);
    if (id) sessions.delete(id);
    res.clearCookie(cookieName, cookieOptions).redirect(303, "/login");
  });
  router.use((req, res, next) => {
    if (session(req.headers.cookie)) {
      res.locals.reviewerAuthenticated = true;
      next();
    } else if (req.path === "/api" || req.path.startsWith("/api/")) {
      // Preserve the existing client's confirmed rejection handling.
      res.status(401).json({
        error: "Your reviewer session has expired. Reload to log in.",
        ...(req.method === "POST" && /^\/api\/models\/?$/.test(req.path)
          ? { modelSubmissionRejected: true }
          : {}),
        ...(req.method === "POST" && /^\/api\/upload\/?$/.test(req.path)
          ? { uploadRejected: true }
          : {}),
      });
    } else if (req.method === "GET" || req.method === "HEAD") {
      res.redirect(303, "/login");
    } else {
      res.sendStatus(401);
    }
  });
  router.use(
    (
      error: { status?: number },
      _req: import("express").Request,
      res: Response,
      _next: import("express").NextFunction,
    ) => {
      loginPage(res, error.status === 413 ? 413 : 400, "Invalid login form.");
    },
  );
  return { router, configured: true };
}
