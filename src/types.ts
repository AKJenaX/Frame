import type {
  AgentAnswer,
  AgentResponse,
  AgentArtifact,
  AgentInputRequest,
  AgentOutputItem,
} from "@fal-ai/client";
export type Snapshot = {
  id: string;
  usage?: AgentResponse["usage"];
  status: AgentResponse["status"];
  fal: AgentResponse["fal"];
  text: string;
  artifacts: AgentArtifact[];
  pending: AgentInputRequest[];
  output: AgentOutputItem[];
  error: AgentResponse["error"];
  mediaWarnings?: { artifactId: string; message: string }[];
  // Presentation continuity only; output/pending/fal remain authoritative.
  displayOutput?: AgentOutputItem[];
  displayArtifacts?: AgentArtifact[];
  displayText?: string;
};
export type Reference = {
  localId?: string;
  transfer?: "checking" | "uploading" | "unavailable";
  url: string;
  mime: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/webm";
  // Optional browser display metadata; older saved references need no migration.
  name?: string;
  source?: "upload" | "url" | "generated";
  sourceRequest?: number;
  url_expires_at?: string | null;
};
export type Turn = {
  mode?: "agent" | "model";
  modelKind?: import("./model").ModelKind | "video";
  modelTask?: import("./model").ModelTask;
  modelSubmissionStarted?: boolean;
  modelSubmissionRejected?: boolean;
  id: string;
  prompt: string;
  references: Reference[];
  campaignBriefSnapshot?: import("./campaign-brief").CampaignBrief;
  editTargetIndex?: number;
  editSourceKey?: string;
  key: string;
  previousId?: string;
  acceptedId?: string;
  blocked?: boolean;
  snapshot?: Snapshot;
  error?: string;
  diagnostic?: import("../server/errors").Diagnostic;
  requestBody?: string;
  savedAnswer?: { responseId: string; body: string };
  cancelRequested?: boolean;
};
export type AnswerCommand = {
  key: string;
  input_request_id: string;
  answer: AgentAnswer;
};
export type Conversation = {
  id: string;
  campaignId?: string;
  title: string;
  turns: Turn[];
  updated: number;
};
