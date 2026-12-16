import type { AgentArtifact } from "@fal-ai/client";
export const MODEL_IDS = {
  image: "fal-ai/flux/schnell",
  "flux-dev": "fal-ai/flux/dev",
  "nano-banana": "google/nano-banana-2.1",
  "gpt-image": "openai/gpt-image-2",
  "nano-banana-edit": "google/nano-banana-2.1/edit",
  "gpt-image-edit": "openai/gpt-image-2/edit",
} as const;
export type ModelKind = keyof typeof MODEL_IDS;
export function isModelKind(kind: unknown): kind is ModelKind {
  return typeof kind === "string" && Object.hasOwn(MODEL_IDS, kind);
}
export function isEditingModel(kind: ModelKind): boolean {
  return MODEL_IDS[kind].endsWith("/edit");
}
export type ModelTask = {
  mode: "model";
  id: string;
  kind: ModelKind | "video"; // Legacy saved video tasks are display-only.
  model: string;
  status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED";
  queuePosition?: number;
  logs: string[];
  // Shared result-card shape, not artifacts returned by the Agent SDK.
  artifacts: AgentArtifact[];
  cancelRequested?: boolean;
  error?: {
    status: number;
    message: string;
    diagnostic?: import("./errors.js").Diagnostic;
  };
};
