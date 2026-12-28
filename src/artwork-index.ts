import { orderedOutput, safeArtifact } from "./output";
import type { Turn, Snapshot } from "./types";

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

export type Artwork = {
  key: string;
  request: number;
  number: number;
  prompt: string;
  name: string;
  file: NonNullable<Snapshot["artifacts"][number]["files"]>[number];
  sources: string[];
};

export function artworkKey(turnId: string, artifactId: string, slot: number) {
  return JSON.stringify([turnId, artifactId, slot]);
}

// Only match an explicit generated reference to its exact earlier file.
// Request order alone doesn't imply that an image is a revision.
export function artworkIndex(turns: Turn[]) {
  const images: Artwork[] = [];
  const requests = new Map<number, Artwork[]>();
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
            sources: [...sources],
          });
        });
    }
    requests.set(index + 1, current);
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
