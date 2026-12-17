import type { Reference, Turn, Snapshot } from "./types";
import { isModelKind, MODEL_IDS, type ModelKind } from "./model";

export type Selection = { mode: "agent" } | { mode: "model"; kind: ModelKind };
export function selection(t?: Turn): Selection | undefined {
  if (!t) return;
  const kind = t.modelKind ?? t.modelTask?.kind;
  const model =
    t.mode === "model" || !!t.modelTask || !!kind || t.modelSubmissionStarted;
  const agent = t.mode === "agent" || !!t.snapshot || !!t.acceptedId;
  if (model && agent) return;
  if (
    model &&
    isModelKind(kind) &&
    (!t.modelTask ||
      (t.modelTask.kind === kind &&
        (!t.modelTask.model || t.modelTask.model === MODEL_IDS[kind])))
  )
    return { mode: "model", kind };
  if (agent) return { mode: "agent" };
}

export function referenceCount(refs: Reference[]) {
  const images = refs.filter((r) => r.mime.startsWith("image/")).length;
  return (
    refs.length +
    " reference" +
    (refs.length === 1 ? "" : "s") +
    (refs.length !== images ? " (" + images + " images)" : "")
  );
}
export function usageLabel(s: Snapshot) {
  const u = s.usage,
    c = u?.cost,
    model = s.fal.model_usage;
  const parts: string[] = [];
  for (const key of ["estimated", "reserved", "settled"] as const) {
    const n = c?.[key];
    if (
      typeof n === "number" &&
      Number.isFinite(n) &&
      n >= 0 &&
      c?.currency === "USD"
    )
      parts.push(key[0].toUpperCase() + key.slice(1) + " " + n + " USD");
    else if (key === "settled") parts.push("Settled cost unavailable");
  }
  for (const [label, v] of [
    ["Response", u],
    ["Conversation model", model],
  ] as const) {
    if (v?.input_tokens != null)
      parts.push(label + " input " + v.input_tokens + " tokens");
    if (v?.output_tokens != null)
      parts.push(label + " output " + v.output_tokens + " tokens");
  }
  return parts.join(" · ");
}

// A workspace lock also covers two tabs creating different UUIDs for the same
// draft. Never queue a second click behind a potentially billable request.
export function createSubmissionGate() {
  let occupied = false;
  return async (
    work: () => Promise<void>,
    locks: Pick<LockManager, "request"> | undefined,
    storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  ) => {
    if (occupied) return false;
    occupied = true;
    const name = "frame.submission.v1";
    try {
      if (locks)
        return await locks.request(
          name,
          { ifAvailable: true },
          async (lock) => {
            if (!lock) return false;
            await work();
            return true;
          },
        );
      // Best effort only in browsers without Web Locks. A stale lease expires.
      const owner = crypto.randomUUID();
      const read = () => JSON.parse(storage.getItem(name) || "{}");
      if (read().until > Date.now()) return false;
      const renew = () =>
        storage.setItem(
          name,
          JSON.stringify({ owner, until: Date.now() + 60000 }),
        );
      renew();
      if (read().owner !== owner) return false;
      const heartbeat = setInterval(() => {
        if (read().owner === owner) renew();
      }, 15000);
      try {
        await work();
        return true;
      } finally {
        clearInterval(heartbeat);
        if (read().owner === owner) storage.removeItem(name);
      }
    } finally {
      occupied = false;
    }
  };
}

export async function acceptedSnapshot(
  response: Response,
  checkpoint: (id: string) => void,
) {
  const id = response.headers.get("X-Frame-Response-Id");
  if (id) checkpoint(id);
  const snapshot: Snapshot = await response.json();
  if (!snapshot.id || (id && id !== snapshot.id))
    throw new Error("Unexpected response identity. Recover the saved task.");
  if (!id) checkpoint(snapshot.id);
  return snapshot;
}
