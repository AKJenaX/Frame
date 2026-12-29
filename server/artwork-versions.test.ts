import assert from "node:assert/strict";
import test from "node:test";
import {
  artworkIndex,
  artworkKey,
  artworkVersions,
} from "../src/artwork-index.js";
import { restoreHistory } from "../src/recovery.js";
import type { Turn, Reference, Snapshot } from "../src/types.js";

function ref(name: string, sourceRequest?: number): Reference {
  return {
    url: "https://example.invalid/" + name + ".png",
    mime: "image/png",
    source: sourceRequest ? "generated" : "url",
    sourceRequest,
    name,
  };
}

function turn(
  id: string,
  references: Reference[] = [],
  editTargetIndex?: number,
): Turn {
  const art = {
    type: "fal.artifact" as const,
    id: "image",
    revision: 1,
    kind: "media",
    files: [{ url: ref(id).url, mime_type: "image/png", role: "result" }],
  };
  return {
    id,
    key: id,
    prompt: id,
    mode: "agent",
    references,
    editTargetIndex,
    snapshot: {
      id: "resp_" + id,
      status: "completed",
      fal: {
        sequence_number: 1,
        conversation_id: "fixture",
        phase: "finished",
        pending_input_ids: [],
        final_artifact_ids: ["image"],
      },
      output: [art],
      artifacts: [art],
      pending: [],
      error: null,
      text: "",
    } as Snapshot,
  };
}

test("version history follows selected targets across branches and excludes supporting references", () => {
  const base = turn("original"),
    other = turn("unrelated");
  const warm = turn("warm", [ref("unrelated", 2), ref("original", 1)], 1);
  const cool = turn("cool", [ref("original", 1)], 0);
  const detail = turn("detail", [ref("warm", 3)], 0);
  const generic = turn("new-concept", [ref("original", 1)]);
  const restored = restoreHistory(
    JSON.stringify([
      {
        id: "fixture",
        title: "Fixture",
        updated: 1,
        turns: [base, other, warm, cool, detail, generic],
      },
    ]),
  );
  const images = artworkIndex(restored[0].turns);
  assert.equal(images[2].editSource?.artworkKey, images[0].key);
  assert.equal(images[4].editSource?.artworkKey, images[2].key);
  assert.equal(images[5].editSource, undefined);
  assert.deepEqual(
    artworkVersions(images, images[4]).map((art) => art.prompt),
    ["original", "warm", "cool", "detail"],
  );
});

test("stable chosen artifact identity survives a refreshed media URL", () => {
  const original = turn("original");
  original.snapshot!.output = original.snapshot!.output.map((item) =>
    item.type === "fal.artifact"
      ? {
          ...item,
          files: item.files?.map((file) => ({
            ...file,
            url: file.url + "?refresh=1",
          })),
        }
      : item,
  );
  original.snapshot!.artifacts = original.snapshot!.output.filter(
    (item) => item.type === "fal.artifact",
  );
  const edit = {
    ...turn("edited", [ref("original", 1)], 0),
    editSourceKey: artworkKey("original", "image", 0),
  };
  const [source, result] = artworkIndex([original, edit]);
  assert.equal(result.editSource?.artworkKey, source.key);
  assert.equal(result.editSource?.file.url, source.file.url);
});

test("a saved external source can be compared without inventing an artwork parent", () => {
  const external = {
    ...ref("external"),
    url_expires_at: "2001-01-01T00:00:00.000Z",
  };
  const [edit] = artworkIndex([turn("edit", [external], 0)]);
  assert.equal(edit.editSource?.file.url, external.url);
  assert.equal(edit.editSource?.file.url_expires_at, external.url_expires_at);
  assert.equal(edit.editSource?.artworkKey, undefined);
  assert.equal(
    artworkIndex([turn("invalid", [external], 9)])[0].editSource,
    undefined,
  );
});
