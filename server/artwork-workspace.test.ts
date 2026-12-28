import test from "node:test";
import assert from "node:assert/strict";
import { artworkIndex, findArtwork } from "../src/artwork-index";
import { readUpdates, checkedSnapshot } from "../src/response-stream";
import {
  restoreHistory,
  recoveryAction,
  canReplayAgent,
} from "../src/recovery";
import type { Turn, Snapshot } from "../src/types";

const url = "https://example.invalid/amber.png";
const image = { role: "output", mime_type: "image/png", url };
const artifact = {
  id: "art",
  kind: "media",
  type: "fal.artifact",
  files: [
    { ...image, role: "thumbnail" },
    image,
    { ...image, mime_type: "video/mp4" },
  ],
};
const snapshot = {
  id: "first",
  status: "completed",
  fal: { sequence_number: 1 },
  output: [artifact],
  artifacts: [artifact],
  text: "amber",
  pending: [],
  error: null,
};
const original = {
  id: "one",
  key: "a",
  prompt: "Amber glass",
  references: [],
  snapshot,
};
const edit = {
  id: "two",
  key: "b",
  prompt: "Softer light",
  mode: "model",
  references: [
    { url, mime: "image/png", source: "generated", sourceRequest: 1 },
  ],
  modelTask: {
    id: "m",
    kind: "image",
    status: "COMPLETED",
    logs: [],
    artifacts: [{ ...artifact, files: [{ ...image, url: url + "?edited" }] }],
  },
};
function index(first = original, second = edit) {
  return artworkIndex([first, second] as unknown as Turn[]);
}
test("Agent and Model images appear once, excluding videos and thumbnails", () => {
  const items = index();
  assert.equal(items.length, 2);
  assert.deepEqual(items[1].sources, [items[0].key]);
  assert.deepEqual(findArtwork(items, " AMBER "), [items[0]]);
  assert.deepEqual(findArtwork(items, "request 2"), [items[1]]);
  assert.deepEqual(findArtwork(items, "missing"), []);
});
test("no inferred relationship for stale URLs, ambiguous files or unrelated briefs", () => {
  assert.deepEqual(index(original, { ...edit, references: [] })[1].sources, []);
  assert.deepEqual(
    index(original, {
      ...edit,
      references: [{ ...edit.references[0], url: url + "?old" }],
    })[1].sources,
    [],
  );
  const duplicate = { ...artifact, files: [image, image] };
  assert.deepEqual(
    index({
      ...original,
      snapshot: { ...snapshot, output: [duplicate], artifacts: [duplicate] },
    })[2].sources,
    [],
  );
});
test("restored results keep their source despite a malformed presentation item", () => {
  const revised = {
    ...original,
    id: "two",
    references: edit.references,
    snapshot: { ...snapshot, id: "second", output: [null, artifact] },
  };
  const chats = restoreHistory(
    JSON.stringify([{ id: "test", title: "Test", turns: [original, revised] }]),
  );
  const images = artworkIndex(chats[0].turns);
  assert.deepEqual(images[1].sources, [images[0].key]);
});
function feed(text: string, seen: Snapshot[]) {
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
  return readUpdates(
    body,
    "first",
    (s) => seen.push(s),
    (message) => {
      throw new Error(message);
    },
  );
}
test("split UTF-8 and final line without newline are decoded", async () => {
  const seen: Snapshot[] = [];
  await feed(
    "\n" +
      JSON.stringify({ ...snapshot, text: "café" }) +
      "\r\n" +
      JSON.stringify(snapshot),
    seen,
  );
  assert.deepEqual(
    seen.map((s) => s.text),
    ["café", "amber"],
  );
});
test("truncated stream keeps last accepted checkpoint recoverable without replay", async () => {
  const seen: Snapshot[] = [];
  await assert.rejects(
    feed(
      JSON.stringify({ ...snapshot, status: "in_progress" }) + '\n{"id":',
      seen,
    ),
    /Interrupted task/,
  );
  assert.equal(seen.length, 1);
  assert.equal(
    recoveryAction({ ...original, snapshot: seen[0], acceptedId: "first" }),
    "resume",
  );
});
test("reject mismatched identity, incomplete records and unreadable questions", () => {
  assert.throws(() => checkedSnapshot(snapshot, "other"), /different task/);
  assert.throws(
    () => checkedSnapshot({ ...snapshot, fal: null }, "first"),
    /Incomplete/,
  );
  assert.throws(
    () => checkedSnapshot({ ...snapshot, pending: [null] }, "first"),
    /question/,
  );
});
test("stream error stays separate from valid snapshots", async () => {
  const seen: Snapshot[] = [];
  await assert.rejects(
    feed(JSON.stringify({ streamError: "Connection stopped" }), seen),
    /Connection stopped/,
  );
  assert.equal(seen.length, 0);
});

test("Agent retry rejects malformed, conflicting and already accepted records", () => {
  const t: Turn = {
    id: "id",
    prompt: "Keep the bottle",
    references: [],
    key: "unique",
  };
  assert.equal(canReplayAgent(t, "agent"), true);
  assert.equal(canReplayAgent(t, "model"), false);
  for (const patch of [
    { acceptedId: "saved" },
    { modelSubmissionStarted: true },
    { requestBody: "{" },
    { requestBody: '{"key":"other","prompt":"test"}' },
    { requestBody: '{"key":"unique","prompt":"test","kind":"image"}' },
  ]) {
    assert.equal(canReplayAgent({ ...t, ...patch }, "agent"), false);
  }
});
