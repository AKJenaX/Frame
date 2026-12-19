import type {
  AgentArtifact,
  AgentMessage,
  AgentOutputItem,
} from "@fal-ai/client";
import type { Snapshot } from "./types";

// Only compare projected display fields. Legacy artifact data and metadata
// can be large and are never used to render a card.
function sameSmall(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        sameSmall(Reflect.get(a, key), Reflect.get(b, key)),
    )
  );
}
function sameItem(a: AgentOutputItem, b: AgentOutputItem) {
  if (a === b) return true;
  if (a.type !== b.type || a.id !== b.id) return false;
  if (a.type === "fal.artifact" && b.type === "fal.artifact") {
    return (
      a.kind === b.kind &&
      a.revision === b.revision &&
      a.produced_by === b.produced_by &&
      a.media_type === b.media_type &&
      a.files?.length === b.files?.length &&
      (!a.files ||
        a.files.every((file, i) => {
          const other = b.files?.[i];
          return (
            other &&
            file.url === other.url &&
            file.role === other.role &&
            file.mime_type === other.mime_type &&
            file.url_expires_at === other.url_expires_at
          );
        }))
    );
  }
  if (a.type === "message" && b.type === "message") {
    return (
      a.status === b.status &&
      a.content.length === b.content.length &&
      a.content.every((part, i) => {
        const other = b.content[i];
        return part.type === "output_text"
          ? other.type === "output_text" && part.text === other.text
          : other.type === part.type &&
              part.id === other.id &&
              part.kind === other.kind &&
              part.revision === other.revision &&
              part.fallback_text === other.fallback_text;
      })
    );
  }
  return sameSmall(a, b);
}
function sameList(a: AgentOutputItem[], b: AgentOutputItem[]) {
  return (
    a === b || (a.length === b.length && a.every((v, i) => sameItem(v, b[i])))
  );
}
export function displayChanged(
  a: Snapshot | undefined,
  b: Snapshot,
  raw = false,
) {
  return (
    !a ||
    a.status !== b.status ||
    a.fal.phase !== b.fal.phase ||
    (raw ? a.text : (a.displayText ?? a.text)) !==
      (raw ? b.text : (b.displayText ?? b.text)) ||
    !sameList(
      raw ? a.output : (a.displayOutput ?? a.output),
      raw ? b.output : (b.displayOutput ?? b.output),
    ) ||
    !sameList(
      raw ? a.artifacts : (a.displayArtifacts ?? a.artifacts),
      raw ? b.artifacts : (b.displayArtifacts ?? b.artifacts),
    ) ||
    !sameSmall(a.pending, b.pending) ||
    !sameSmall(a.fal.pending_submission, b.fal.pending_submission) ||
    !sameSmall(a.error, b.error) ||
    !sameSmall(a.mediaWarnings ?? [], b.mediaWarnings ?? []) ||
    !sameSmall(a.usage, b.usage) ||
    !sameSmall(a.fal.model_usage, b.fal.model_usage)
  );
}
export function unchangedPayload(a: Snapshot, b: Snapshot) {
  return (
    !displayChanged(a, b, true) &&
    a.fal.conversation_id === b.fal.conversation_id &&
    sameSmall(a.fal.pending_input_ids, b.fal.pending_input_ids) &&
    sameSmall(a.fal.final_artifact_ids, b.fal.final_artifact_ids)
  );
}

// Incoming order wins. Omitted items keep their position before the next known
// neighbour, and matching IDs update in place rather than accumulating copies.
function mergeById<T extends { id: string }>(
  previous: T[],
  incoming: T[],
  merge: (old: T, next: T) => T = (_, next) => next,
): T[] {
  const old = new Map(previous.map((item) => [item.id, item]));
  const current = new Map<string, T>();
  for (const item of incoming)
    current.set(
      item.id,
      old.has(item.id) ? merge(old.get(item.id)!, item) : item,
    );
  // Group omitted runs by their next surviving neighbour in one pass.
  const before = new Map<string, T[]>(),
    seen = new Set<string>();
  let omitted: T[] = [];
  for (const item of previous) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (!current.has(item.id)) omitted.push(item);
    else if (omitted.length) {
      before.set(item.id, omitted);
      omitted = [];
    }
  }
  const result: T[] = [];
  for (const item of current.values()) {
    const group = before.get(item.id);
    if (group) result.push(...group);
    result.push(item);
  }
  result.push(...omitted);
  return result.length === incoming.length &&
    result.every((item, i) => item === incoming[i])
    ? incoming
    : result;
}

function mergeArtifact(old: AgentArtifact, next: AgentArtifact): AgentArtifact {
  return next.files?.length || !old.files?.length
    ? next
    : { ...next, files: old.files };
}

function mergeItem(
  old: AgentOutputItem,
  next: AgentOutputItem,
): AgentOutputItem {
  if (old.type === "fal.artifact" && next.type === "fal.artifact")
    return mergeArtifact(old, next);
  if (old.type !== "message" || next.type !== "message") return next;
  const parts = (message: AgentMessage) => {
    let textIndex = 0;
    return message.content.map((part) => ({
      id:
        part.type === "fal.block" ? `block:${part.id}` : `text:${textIndex++}`,
      part,
    }));
  };
  const incoming = parts(next);
  const merged = mergeById(parts(old), incoming, (before, after) =>
    after.part.type === "output_text" &&
    !after.part.text &&
    before.part.type === "output_text"
      ? before
      : after,
  );
  return merged === incoming
    ? next
    : { ...next, content: merged.map(({ part }) => part) };
}

export function preserveDisplay(
  previous: Snapshot | undefined,
  next: Snapshot,
): Snapshot {
  if (!previous) return next;
  const output = mergeById(
    previous.displayOutput || previous.output,
    next.output,
    mergeItem,
  );
  const artifacts = mergeById(
    previous.displayArtifacts || previous.artifacts,
    next.artifacts,
    mergeArtifact,
  );
  const mediaWarnings = [...(next.mediaWarnings || [])];
  const withFiles = new Set(
    artifacts.filter((a) => a.files?.length).map((a) => a.id),
  );
  const warned = new Set(mediaWarnings.map((w) => w.artifactId));
  for (const artifact of next.artifacts) {
    if (
      !artifact.files?.length &&
      withFiles.has(artifact.id) &&
      !warned.has(artifact.id)
    ) {
      warned.add(artifact.id);
      mediaWarnings.push({
        artifactId: artifact.id,
        message:
          "The latest artifact has no files. Previously received links are still shown and may be expired; refresh media links to check availability.",
      });
    }
  }
  const text = next.text || previous.displayText || previous.text;
  // Store extra presentation data only if a snapshot actually omitted content.
  return {
    ...next,
    mediaWarnings,
    displayOutput: output === next.output ? undefined : output,
    displayArtifacts: artifacts === next.artifacts ? undefined : artifacts,
    displayText: text === next.text ? undefined : text,
  };
}

// Storage is untrusted. Validate the fields consumed by rendering and reconciliation.
// Leave valid records intact so recovery never reconstructs a provider command.
function id(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}
function optionalText(value: unknown) {
  return value == null || typeof value === "string";
}
export function safeArtifact(a: AgentArtifact) {
  if (
    !id(a?.id) ||
    a.type !== "fal.artifact" ||
    !["media", "file", "data", "composition"].includes(a.kind) ||
    !optionalText(a.produced_by)
  )
    return;
  if (a.files === undefined) return a;
  if (!Array.isArray(a.files)) return;
  const files = a.files.filter(
    (f) =>
      id(f?.role) &&
      id(f.mime_type) &&
      id(f.url) &&
      optionalText(f.url_expires_at),
  );
  return files.length === a.files.length ? a : { ...a, files };
}

function validInput(q: Snapshot["pending"][number]) {
  if (
    !id(q?.id) ||
    q.type !== "fal.input_request" ||
    !["pending", "answered", "expired", "rejected", "cancelled"].includes(
      q.status,
    ) ||
    !optionalText(q.expires_at) ||
    typeof q.prompt !== "string"
  )
    return false;
  if (q.kind === "approval")
    return (
      id(q.target?.item_id) &&
      Number.isFinite(q.target.revision) &&
      Array.isArray(q.accepted_answers) &&
      q.accepted_answers.length > 0 &&
      q.accepted_answers.every((v) => v === "approve" || v === "reject")
    );
  return (
    q.kind === "clarification" &&
    Array.isArray(q.questions) &&
    q.questions.length > 0 &&
    q.questions.every(
      (item) =>
        id(item?.id) &&
        typeof item.text === "string" &&
        typeof item.multiple === "boolean" &&
        typeof item.allow_text === "boolean" &&
        Array.isArray(item.options) &&
        item.options.every(
          (o) =>
            id(o?.id) &&
            typeof o.label === "string" &&
            optionalText(o.description),
        ),
    )
  );
}

function safeItem(item: AgentOutputItem): AgentOutputItem | undefined {
  if (!id(item?.id) || !id(item.type)) return;
  switch (item.type) {
    case "fal.artifact":
      return safeArtifact(item);
    case "fal.input_request":
      return validInput(item) ? item : undefined;
    case "message": {
      if (!Array.isArray(item.content)) return;
      const content = item.content.filter((p) =>
        p?.type === "output_text"
          ? typeof p.text === "string"
          : id(p?.type) &&
            (p.type !== "fal.block" || id(p.id)) &&
            optionalText(p.fallback_text),
      );
      return content.length === item.content.length
        ? item
        : { ...item, content };
    }
    case "fal.operation": {
      const p = item.progress;
      if (
        !id(item.status) ||
        typeof item.name !== "string" ||
        !Array.isArray(item.artifact_ids) ||
        !item.artifact_ids.every(id) ||
        (item.error != null && typeof item.error.message !== "string") ||
        (p != null &&
          (!Number.isFinite(p.completed) ||
            (p.total !== undefined && !Number.isFinite(p.total)) ||
            !optionalText(p.message)))
      )
        return;
      return item;
    }
    default:
      return item; // Unknown blocks use the text-only fallback.
  }
}

export function cleanRecords<T>(
  list: T[],
  check: (value: T) => T | undefined,
): T[] {
  if (!Array.isArray(list)) return [];
  let cleaned: T[] | undefined;
  for (let i = 0; i < list.length; i++) {
    const value = check(list[i]);
    if (value === undefined || value !== list[i]) cleaned ??= list.slice(0, i);
    if (value !== undefined) cleaned?.push(value);
  }
  return cleaned ?? list;
}

export function cleanSnapshot(s: Snapshot): Snapshot {
  const output = cleanRecords(s.output, safeItem);
  const artifacts = cleanRecords(s.artifacts, safeArtifact);
  const pending = cleanRecords(s.pending, (q) =>
    validInput(q) && q.status === "pending" ? q : undefined,
  );
  const displayOutput =
    s.displayOutput === undefined
      ? undefined
      : cleanRecords(s.displayOutput, safeItem);
  const displayArtifacts =
    s.displayArtifacts === undefined
      ? undefined
      : cleanRecords(s.displayArtifacts, safeArtifact);
  const mediaWarnings =
    s.mediaWarnings === undefined
      ? undefined
      : cleanRecords(s.mediaWarnings, (w) =>
          id(w?.artifactId) && typeof w.message === "string" ? w : undefined,
        );
  const text = typeof s.text === "string" ? s.text : "";
  const displayText = optionalText(s.displayText) ? s.displayText : undefined;
  const error =
    s.error == null || typeof s.error.message === "string" ? s.error : null;
  if (
    output === s.output &&
    artifacts === s.artifacts &&
    pending === s.pending &&
    displayOutput === s.displayOutput &&
    displayArtifacts === s.displayArtifacts &&
    mediaWarnings === s.mediaWarnings &&
    text === s.text &&
    displayText === s.displayText &&
    error === s.error
  )
    return s;
  // Never let a damaged presentation cache mask authoritative output.
  return {
    ...s,
    output,
    artifacts,
    pending,
    mediaWarnings,
    text,
    displayText,
    error,
    displayOutput:
      displayOutput === s.displayOutput
        ? displayOutput
        : mergeById(displayOutput ?? [], output, mergeItem),
    displayArtifacts:
      displayArtifacts === s.displayArtifacts
        ? displayArtifacts
        : mergeById(displayArtifacts ?? [], artifacts, mergeArtifact),
  };
}

export function orderedOutput(snapshot: Snapshot): AgentOutputItem[] {
  snapshot = cleanSnapshot(snapshot);
  const items = new Map<string, AgentOutputItem>();
  const artifacts = new Map(
    (snapshot.displayArtifacts || snapshot.artifacts).map((artifact) => [
      artifact.id,
      artifact,
    ]),
  );
  for (const item of snapshot.displayOutput || snapshot.output) {
    items.set(
      item.id,
      item.type === "fal.artifact" ? artifacts.get(item.id) || item : item,
    );
  }
  const text = snapshot.displayText || snapshot.text;
  const hasText = [...items.values()].some(
    (item) =>
      item.type === "message" &&
      item.content.some((part) => part.type === "output_text" && !!part.text),
  );
  const result = [...items.values()];
  if (!hasText && text)
    result.unshift({
      id: "frame:aggregate-text",
      type: "message",
      role: "assistant",
      status: "completed",
      content: [{ type: "output_text", text, annotations: [] }],
    });
  for (const item of [...artifacts.values(), ...snapshot.pending]) {
    if (!items.has(item.id)) {
      result.push(item);
      items.set(item.id, item);
    }
  }
  return result;
}

export function agentStatus(snapshot: Snapshot, items: AgentOutputItem[]) {
  const state =
    snapshot.fal.phase === "waiting_for_input"
      ? "Your input is needed"
      : snapshot.status.replaceAll("_", " ");
  const failed = items.filter(
    (item) => item.type === "fal.operation" && item.status === "failed",
  ).length;
  if (!failed) return { label: state, failed };
  const hasImage = items.some(
    (item) =>
      item.type === "fal.artifact" &&
      item.files?.some(
        (file) =>
          file.role !== "thumbnail" && file.mime_type.startsWith("image/"),
      ),
  );
  const outcome = hasImage ? "Image link returned · " : "";
  return {
    label: `${state} · ${outcome}${failed} operation${failed === 1 ? "" : "s"} failed`,
    failed,
  };
}
