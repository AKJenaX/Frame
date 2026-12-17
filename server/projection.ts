import type {
  AgentResponse,
  AgentArtifact,
  AgentInputRequest,
  AgentOutputItem,
} from "@fal-ai/client";

type Usage = AgentResponse["usage"];
type ConversationUsage = AgentResponse["fal"]["model_usage"];
function tokens(n: unknown) {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0
    ? n
    : undefined;
}
function amount(n: unknown) {
  return n === null || (typeof n === "number" && Number.isFinite(n) && n >= 0)
    ? n
    : undefined;
}
export function normalizeUsage(u?: Usage): Usage | undefined {
  if (u == null) return u;
  const c = u.cost;
  return {
    input_tokens: tokens(u.input_tokens),
    output_tokens: tokens(u.output_tokens),
    cost:
      c?.currency === "USD"
        ? {
            currency: "USD",
            estimated: amount(c.estimated),
            reserved: amount(c.reserved),
            settled: amount(c.settled),
          }
        : undefined,
  };
}
function conversationUsage(u: ConversationUsage): ConversationUsage {
  if (u == null) return u;
  if (u.scope !== "conversation_model") return undefined;
  return {
    scope: u.scope,
    input_tokens: tokens(u.input_tokens),
    output_tokens: tokens(u.output_tokens),
  };
}

// Never use provider logs as a raw transcript. Discard suspicious lines in full.
export function safeText(text: string) {
  const visible = text.replace(/https?:\/\/[^\s]+/gi, "[link omitted]");
  return /authorization\s*[:=]|bearer\s|(?:api|fal)[_ -]?key|password\s*[:=]|secret\s*[:=]|(?:access|refresh)[_-]?token|signature=|(?:key|token)\s+[a-z\d_-]{12,}|\b(?:sk|ghp)[_-]\S+|[\w-]{12,}:[\w-]{12,}|\b[A-Za-z0-9_-]{48,}\b/i.test(
    visible,
  )
    ? "[Sensitive details omitted]"
    : visible;
}
export function progressLog(text: string) {
  return /^[\w .,%()/-]{1,160}$/.test(text)
    ? safeText(text)
    : "[Provider details omitted]";
}
function failure(e: AgentResponse["error"]) {
  return (
    e && {
      code: safeText(e.code).slice(0, 80),
      message: safeText(e.message).slice(0, 500),
    }
  );
}
function artifact(a: AgentArtifact): AgentArtifact {
  return {
    id: a.id,
    type: a.type,
    kind: a.kind,
    revision: a.revision,
    media_type: a.media_type,
    produced_by: a.produced_by,
    files: a.files?.map(({ role, url, mime_type, url_expires_at }) => ({
      role,
      url,
      mime_type,
      url_expires_at,
    })),
  };
}
function input(q: AgentInputRequest): AgentInputRequest {
  const base = {
    id: q.id,
    type: q.type,
    status: q.status,
    prompt: safeText(q.prompt),
    expires_at: q.expires_at,
  };
  if (q.kind === "approval")
    return {
      ...base,
      kind: q.kind,
      target: { item_id: q.target.item_id, revision: q.target.revision },
      accepted_answers: q.accepted_answers,
    };
  return {
    ...base,
    kind: q.kind,
    questions: q.questions.map((item) => ({
      id: item.id,
      text: safeText(item.text),
      multiple: item.multiple,
      allow_text: item.allow_text,
      options: item.options.map((o) => ({
        id: o.id,
        label: safeText(o.label),
        description: o.description && safeText(o.description),
      })),
    })),
  };
}
function projectItem(item: AgentOutputItem): AgentOutputItem {
  switch (item.type) {
    case "fal.artifact":
      return artifact(item);
    case "fal.input_request":
      return input(item);
    case "fal.operation": {
      const { id, type, kind, name, status, artifact_ids, progress, error } =
        item;
      return {
        id,
        type,
        kind,
        name: safeText(name),
        status,
        artifact_ids,
        error: failure(error),
        progress: progress && {
          completed: progress.completed,
          total: progress.total,
          message: progress.message && safeText(progress.message),
        },
      };
    }
    case "message":
      return {
        id: item.id,
        type: item.type,
        role: item.role,
        status: item.status,
        content: item.content.map((part) =>
          part.type === "output_text"
            ? { type: part.type, text: safeText(part.text), annotations: [] }
            : {
                id: part.id,
                type: "fal.block",
                kind: part.kind,
                revision: part.revision,
                fallback_text: safeText(
                  part.fallback_text || "Unsupported agent block.",
                ),
                data: null,
              },
        ),
      };
    default: {
      const unknown = item as { id: string; fallback_text?: string };
      return {
        id: unknown.id,
        type: "message",
        role: "assistant",
        status: "completed",
        content: [
          {
            type: "output_text",
            text: safeText(
              unknown.fallback_text || "Unsupported agent output.",
            ),
            annotations: [],
          },
        ],
      };
    }
  }
}
export function projectAgent(
  r: AgentResponse & {
    output_text: string;
    pending_inputs: AgentInputRequest[];
  },
  artifacts: AgentArtifact[],
) {
  const {
    conversation_id,
    phase,
    sequence_number,
    pending_input_ids,
    final_artifact_ids,
    pending_submission: p,
    model_usage,
  } = r.fal;
  return {
    id: r.id,
    status: r.status,
    usage: normalizeUsage(r.usage),
    fal: {
      conversation_id,
      phase,
      sequence_number,
      pending_input_ids,
      final_artifact_ids,
      model_usage: conversationUsage(model_usage),
      pending_submission: p && {
        input_request_id: p.input_request_id,
        action: p.action,
        error: failure(p.error)!,
      },
    },
    output: r.output.map(projectItem),
    text: safeText(r.output_text),
    artifacts: artifacts.map(artifact),
    pending: r.pending_inputs.map(input),
    error: failure(r.error),
  };
}
