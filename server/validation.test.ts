import { test } from "node:test";
import assert from "node:assert/strict";
import { command, safeUrl, answerCommand } from "./validation.js";
test("rejects unsafe references and empty prompts before paid submission", () => {
  const base = { prompt: "Create a mug", key: crypto.randomUUID() };
  assert.equal(command.safeParse(base).success, true);
  assert.equal(command.safeParse({ ...base, prompt: "  " }).success, false);
  assert.equal(
    command.safeParse({
      ...base,
      references: [{ url: "file:///etc/passwd", mime: "image/png" }],
    }).success,
    false,
  );
  assert.equal(
    command.safeParse({
      ...base,
      references: [{ url: "https://example.com/a.png", mime: "image/png" }],
    }).success,
    true,
  );
});
test("media links reject active content and malformed URLs", () => {
  assert.equal(safeUrl("javascript:alert(1)"), false);
  assert.equal(safeUrl("https://example.com/video.mp4"), true);
  assert.equal(safeUrl("no"), false);
});
test("answers cannot silently approve an unknown decision or submit empty questions", () => {
  const base = { key: crypto.randomUUID(), input_request_id: "input_test" };
  assert.equal(
    answerCommand.safeParse({
      ...base,
      answer: { kind: "approval", decision: "approve" },
    }).success,
    true,
  );
  assert.equal(
    answerCommand.safeParse({
      ...base,
      answer: { kind: "approval", decision: "yes" },
    }).success,
    false,
  );
  assert.equal(
    answerCommand.safeParse({
      ...base,
      answer: {
        kind: "answers",
        answers: [{ question_id: "q", selected_option_ids: [] }],
      },
    }).success,
    false,
  );
  assert.equal(
    answerCommand.safeParse({
      ...base,
      answer: {
        kind: "answers",
        answers: [
          { question_id: "q", selected_option_ids: [], text: "Warm light" },
        ],
      },
    }).success,
    true,
  );
});
