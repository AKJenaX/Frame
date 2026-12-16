import type {
  AgentArtifact,
  AgentMessage,
  AgentOutputItem,
} from "@fal-ai/client";
import type { Snapshot } from "./types";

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
  const result = [...current.values()];
  previous.forEach((item, index) => {
    if (current.has(item.id)) return;
    const nextId = previous
      .slice(index + 1)
      .find((candidate) => result.some((next) => next.id === candidate.id))?.id;
    const position = nextId
      ? result.findIndex((next) => next.id === nextId)
      : result.length;
    result.splice(position, 0, item);
    current.set(item.id, item);
  });
  return result;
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
  return {
    ...next,
    content: mergeById(parts(old), parts(next), (before, after) =>
      after.part.type === "output_text" &&
      !after.part.text &&
      before.part.type === "output_text"
        ? before
        : after,
    ).map(({ part }) => part),
  };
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
  for (const artifact of next.artifacts) {
    if (
      !artifact.files?.length &&
      artifacts.find((item) => item.id === artifact.id)?.files?.length &&
      !mediaWarnings.some((warning) => warning.artifactId === artifact.id)
    ) {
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
    displayOutput:
      JSON.stringify(output) === JSON.stringify(next.output)
        ? undefined
        : output,
    displayArtifacts:
      JSON.stringify(artifacts) === JSON.stringify(next.artifacts)
        ? undefined
        : artifacts,
    displayText: text === next.text ? undefined : text,
  };
}

export function orderedOutput(snapshot: Snapshot): AgentOutputItem[] {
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
