import { orderedOutput, safeArtifact } from "./output";
import type { Turn, Snapshot } from "./types";
import { isEditingModel, isModelKind } from "./model";
import { referenceLabel } from "./references";

export function turnArtifacts(turn: Turn) {
  return (
    turn.modelTask?.artifacts ??
    (turn.snapshot
      ? orderedOutput(turn.snapshot).filter(
          (item) => item.type === "fal.artifact",
        )
      : [])
  );
}

type ArtworkFile = NonNullable<Snapshot["artifacts"][number]["files"]>[number];

export type EditSource = {
  name: string;
  file: ArtworkFile;
  artworkKey?: string;
  request?: number;
};

export type Artwork = {
  key: string;
  request: number;
  number: number;
  prompt: string;
  name: string;
  file: ArtworkFile;
  editSource?: EditSource;
  sources: string[];
};

export function artworkKey(turnId: string, artifactId: string, slot: number) {
  return JSON.stringify([turnId, artifactId, slot]);
}

function editSource(
  turn: Turn,
  requests: Map<number, Artwork[]>,
  byKey: Map<string, Artwork>,
): EditSource | undefined {
  const kind = turn.modelTask?.kind ?? turn.modelKind;
  const singleDirectEdit =
    turn.mode === "model" &&
    isModelKind(kind) &&
    isEditingModel(kind) &&
    turn.references.length === 1;
  const index = turn.editTargetIndex ?? (singleDirectEdit ? 0 : undefined);
  if (index === undefined || !Number.isSafeInteger(index) || index < 0) return;
  const ref = turn.references[index];
  if (!ref?.mime.startsWith("image/") || !URL.canParse(ref.url)) return;
  const url = new URL(ref.url);
  if (url.protocol !== "https:" || url.username || url.password) return;

  // Only explicit targets establish lineage. A supporting reference alone
  // cannot establish which image the provider was asked to edit.
  if (ref.source === "generated") {
    const saved =
      typeof turn.editSourceKey === "string"
        ? byKey.get(turn.editSourceKey)
        : undefined;
    const match = saved?.request === ref.sourceRequest ? saved : undefined;
    const candidates = ref.sourceRequest
      ? requests
          .get(ref.sourceRequest)
          ?.filter((item) => item.file.url === ref.url)
      : undefined;
    const source =
      match ?? (candidates?.length === 1 ? candidates[0] : undefined);
    if (source)
      return {
        name: source.name,
        request: source.request,
        artworkKey: source.key,
        file: source.file,
      };
  }
  return {
    name: referenceLabel(ref),
    file: {
      url: ref.url,
      mime_type: ref.mime,
      role: "result",
      url_expires_at: ref.url_expires_at,
    },
  };
}

// Only match an explicit generated reference to its exact earlier file.
// Request order alone doesn't imply that an image is a revision.
export function artworkIndex(turns: Turn[]) {
  const images: Artwork[] = [];
  const requests = new Map<number, Artwork[]>();
  const byKey = new Map<string, Artwork>();
  turns.forEach((turn, index) => {
    const sources = new Set<string>();
    for (const ref of turn.references) {
      if (ref.source !== "generated" || !ref.sourceRequest) continue;
      const matches = requests
        .get(ref.sourceRequest)
        ?.filter((item) => item.file.url === ref.url);
      if (matches?.length === 1) sources.add(matches[0].key);
    }
    const current: Artwork[] = [];
    const source = editSource(turn, requests, byKey);
    const artifacts = turnArtifacts(turn);
    if (!Array.isArray(artifacts)) return;
    for (const artifact of artifacts) {
      safeArtifact(artifact)
        ?.files?.filter((f) => f.role !== "thumbnail")
        .forEach((file, slot) => {
          if (!file.mime_type.startsWith("image/")) return;
          current.push({
            key: artworkKey(turn.id, artifact.id, slot),
            request: index + 1,
            number: current.length + 1,
            prompt: turn.prompt,
            name: "Image " + (current.length + 1),
            file,
            editSource: source,
            sources: [...sources],
          });
        });
    }
    requests.set(index + 1, current);
    for (const item of current) byKey.set(item.key, item);
    images.push(...current);
  });
  return images;
}

export function findArtwork(items: Artwork[], query: string) {
  const term = query.trim().toLowerCase();
  return items.filter((item) =>
    ("request " + item.request + " " + item.prompt)
      .toLowerCase()
      .includes(term),
  );
}

export function artworkVersions(items: Artwork[], current: Artwork) {
  const byKey = new Map(items.map((item) => [item.key, item]));
  const children = new Map<string, Artwork[]>();
  for (const item of items) {
    const parent = item.editSource?.artworkKey;
    if (!parent) continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(item);
    children.set(parent, siblings);
  }
  let root = current;
  while (root.editSource?.artworkKey) {
    const parent = byKey.get(root.editSource.artworkKey);
    if (!parent || parent.request >= root.request) break;
    root = parent;
  }
  const related = new Set<string>();
  const pending = [root];
  while (pending.length) {
    const item = pending.pop()!;
    if (related.has(item.key)) continue;
    related.add(item.key);
    pending.push(...(children.get(item.key) ?? []));
  }
  return items.filter((item) => related.has(item.key));
}
