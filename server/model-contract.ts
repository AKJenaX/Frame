import type { AgentArtifact } from "@fal-ai/client";
export const MODEL_IDS = {
  image: "fal-ai/flux/schnell",
  video: "fal-ai/minimax/video-01",
} as const;
export type ModelKind = keyof typeof MODEL_IDS;
export type ModelTask = {
  mode: "model";
  id: string;
  kind: ModelKind;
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
