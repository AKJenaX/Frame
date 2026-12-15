import type { Turn } from "./types";
export { MODEL_IDS } from "../server/model-contract";
export type { ModelKind, ModelTask } from "../server/model-contract";
export function modelRequestBody(turn: Turn): string {
  if (turn.mode !== "model" || !turn.modelKind || turn.references.length)
    throw new Error(
      "Model API mode requires a text prompt without references.",
    );
  return (
    turn.requestBody ||
    JSON.stringify({
      key: turn.key,
      prompt: turn.prompt,
      kind: turn.modelKind,
      references: [],
    })
  );
}
export function taskPath(turn: Turn): string {
  if (turn.mode === "model") {
    if (!turn.modelTask)
      throw new Error("No Model API request ID is available.");
    return `/models/tasks/${turn.modelTask.kind}/${encodeURIComponent(turn.modelTask.id)}`;
  }
  return `/responses/${encodeURIComponent(turn.snapshot!.id)}`;
}
export function modelSubmission(turn: Turn): { path: string; body?: string } {
  if (turn.mode !== "model")
    throw new Error("Agent requests must use the Agent SDK route.");
  return turn.modelSubmissionStarted
    ? { path: `/models/submissions/${encodeURIComponent(turn.key)}` }
    : { path: "/models", body: modelRequestBody(turn) };
}
