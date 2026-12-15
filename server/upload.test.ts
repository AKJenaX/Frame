import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeUpload, InputError, MAX_UPLOAD_BYTES } from "./validation.js";
const fails = (data: string, mime: string, status: number) =>
  assert.throws(
    () => decodeUpload(data, mime),
    (e: unknown) => e instanceof InputError && e.status === status,
  );
test("empty, malformed and noncanonical base64 are rejected as 400", () => {
  for (const data of [
    "",
    "!!!!",
    "YW Jj",
    "YWJj\n",
    "abc",
    "A===",
    "AB==",
    "data:image/png;base64,AA==",
  ])
    fails(data, "image/png", 400);
});
test("decoded and encoded upload limits return 413, including a padded boundary", () => {
  fails(
    Buffer.alloc(MAX_UPLOAD_BYTES + 1).toString("base64"),
    "image/png",
    413,
  );
  fails("A".repeat(4 * Math.ceil(MAX_UPLOAD_BYTES / 3) + 4), "image/png", 413);
});
test("accepted signatures cover supported formats and reject MIME mismatches", () => {
  const png = Buffer.alloc(24);
  Buffer.from("89504e470d0a1a0a", "hex").copy(png);
  png.write("IHDR", 12);
  const webp = Buffer.from("RIFF0000WEBPVP8 ");
  const mp4 = Buffer.alloc(20);
  mp4.writeUInt32BE(20);
  mp4.write("ftyp", 4);
  mp4.write("isom", 8);
  const jpeg = Buffer.from("ffd8ffe0", "hex");
  const webm = Buffer.concat([
    Buffer.from("1a45dfa3", "hex"),
    Buffer.from("webm"),
  ]);
  for (const [mime, bytes] of [
    ["image/png", png],
    ["image/jpeg", jpeg],
    ["image/webp", webp],
    ["video/mp4", mp4],
    ["video/webm", webm],
  ] as const)
    assert.deepEqual(decodeUpload(bytes.toString("base64"), mime), bytes);
  fails(png.toString("base64"), "image/jpeg", 400);
  fails(Buffer.from("Not a video").toString("base64"), "video/mp4", 400);
  mp4.write("heic", 8);
  fails(mp4.toString("base64"), "video/mp4", 400);
});
