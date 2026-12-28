import type { Turn } from "./types";
import { isModelKind, isEditingModel } from "../server/model-contract";
import { referenceInputs } from "./references";
export {
  MODEL_IDS,
  isModelKind,
  isEditingModel,
} from "../server/model-contract";
export type { ModelKind, ModelTask } from "../server/model-contract";
export function modelRequestBody(turn: Turn): string {
  if (turn.mode !== "model" || !isModelKind(turn.modelKind))
    throw new Error("Choose an allowed Model API model.");
  if (
    isEditingModel(turn.modelKind)
      ? !turn.references.length ||
        turn.references.length > 4 ||
        turn.references.some((ref) => !ref.mime.startsWith("image/"))
      : turn.references.length > 0
  )
    throw new Error(
      "Image editing needs 1–4 image references. Text-to-image takes no references.",
    );
  return (
    turn.requestBody ||
    JSON.stringify({
      key: turn.key,
      prompt: turn.prompt,
      kind: turn.modelKind,
      references: referenceInputs(turn.references),
      editTargetIndex: turn.editTargetIndex,
    })
  );
}
export function preserveModelArtifacts(
  previous: Turn["modelTask"],
  next: NonNullable<Turn["modelTask"]>,
) {
  if (
    previous?.id === next.id &&
    previous.kind === next.kind &&
    next.error &&
    !next.artifacts.length &&
    previous.artifacts.length
  )
    return { ...next, artifacts: previous.artifacts };
  return next;
}

export function modelCorrection(t: Turn) {
  if (
    t.mode !== "model" ||
    !t.modelSubmissionRejected ||
    t.modelTask ||
    !isModelKind(t.modelKind)
  )
    return;
  return { prompt: t.prompt, references: t.references, kind: t.modelKind };
}

export function taskPath(turn: Turn): string {
  if (turn.mode === "model") {
    if (!turn.modelTask || !isModelKind(turn.modelTask.kind))
      throw new Error("No Model API request ID is available.");
    return `/models/tasks/${turn.modelTask.kind}/${encodeURIComponent(turn.modelTask.id)}`;
  }
  return `/responses/${encodeURIComponent(turn.snapshot!.id)}`;
}
export function modelSubmission(turn: Turn): { path: string; body?: string } {
  if (turn.mode !== "model")
    throw new Error("Agent requests must use the Agent SDK route.");
  if (turn.modelTask) return { path: taskPath(turn) };
  if (turn.acceptedId || turn.snapshot)
    throw new Error("Recover the existing task by ID.");
  if (turn.modelSubmissionRejected)
    throw new Error(
      "Edit the rejected request and send it as a new submission.",
    );
  return turn.modelSubmissionStarted
    ? { path: `/models/submissions/${encodeURIComponent(turn.key)}` }
    : { path: "/models", body: modelRequestBody(turn) };
}

/** Observation only. A visibility change or cancel request is not a terminal result. */
export async function observeModel(
  initial: Turn["modelTask"],
  read: (
    task: NonNullable<Turn["modelTask"]>,
  ) => Promise<NonNullable<Turn["modelTask"]>>,
  now = Date.now,
  pause = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  const deadline = now() + 15 * 60 * 1000;
  let task = initial;
  while (task && task.status !== "COMPLETED") {
    if (now() > deadline)
      throw new Error(
        "Stopped observing after 15 minutes. The Model API job may still run. Resume its existing ID; no new submission is needed.",
      );
    task = await read(task);
    if (task.status !== "COMPLETED") await pause(2000);
  }
}
