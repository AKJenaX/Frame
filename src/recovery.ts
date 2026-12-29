import type { AnswerCommand, Conversation, Snapshot, Turn } from "./types";
import { restoreCampaignBriefSnapshot } from "./campaign-brief";
import { isModelKind } from "../server/model-contract";
import {
  cleanRecords,
  cleanSnapshot,
  safeArtifact,
  preserveDisplay,
  unchangedPayload,
} from "./output";

export const STORE = "frame.conversations.v1";
export const terminal = (s?: Snapshot) =>
  !!s && ["completed", "incomplete", "failed", "cancelled"].includes(s.status);
export const active = (s?: Snapshot) =>
  !!s &&
  !terminal(s) &&
  s.fal.phase !== "waiting_for_input" &&
  !s.fal.pending_submission;
export const unresolved = (t?: Turn) =>
  !!t &&
  !t.blocked &&
  (t.mode === "model"
    ? retiredModelTurn(t) || (t.modelSubmissionRejected && !t.modelTask)
      ? false
      : !t.modelTask ||
        t.modelTask.status !== "COMPLETED" ||
        !!t.modelTask.error ||
        !!t.error
    : !t.snapshot || !terminal(t.snapshot) || !!t.savedAnswer || !!t.error);

// Freeze the wire body before dispatch. Legacy records reconstruct the original
// command from saved values; never manufacture a replacement idempotency key.
export function requestBody(t: Turn): string {
  if (t.requestBody) return t.requestBody;
  if (!t.key || !t.prompt || !Array.isArray(t.references))
    throw new Error(
      "The original request is unavailable. No generation was submitted.",
    );
  return JSON.stringify({
    prompt: t.prompt,
    references: t.references,
    previousId: t.previousId,
    key: t.key,
    editTargetIndex: t.editTargetIndex,
  });
}
// A retry must never cross modes or replace the original idempotency key.
export function canReplayAgent(t: Turn, mode: "agent" | "model" | "") {
  if (
    t.blocked ||
    t.acceptedId ||
    t.snapshot ||
    t.modelTask ||
    t.modelKind ||
    t.modelSubmissionStarted ||
    t.mode === "model" ||
    (!t.mode && mode !== "agent") ||
    !t.key
  )
    return false;
  try {
    const body = JSON.parse(requestBody(t));
    return (
      body?.key === t.key &&
      !Object.hasOwn(body, "kind") &&
      typeof body.prompt === "string"
    );
  } catch {
    return false;
  }
}

export function savedAnswer(t: Turn): AnswerCommand | undefined {
  if (!t.savedAnswer || t.savedAnswer.responseId !== t.snapshot?.id) return;
  try {
    const value = JSON.parse(t.savedAnswer.body) as AnswerCommand;
    if (
      typeof value.key === "string" &&
      value.key.length > 0 &&
      typeof value.input_request_id === "string" &&
      value.input_request_id.length > 0 &&
      (value.answer?.kind === "approval"
        ? ["approve", "reject"].includes(value.answer.decision)
        : value.answer?.kind === "answers" &&
          Array.isArray(value.answer.answers) &&
          value.answer.answers.length > 0 &&
          value.answer.answers.every(
            (a) =>
              typeof a.question_id === "string" &&
              Array.isArray(a.selected_option_ids) &&
              a.selected_option_ids.every((id) => typeof id === "string") &&
              (a.text === undefined || typeof a.text === "string"),
          ))
    )
      return value;
  } catch {
    /* Corrupt records must never be replaced with a new decision. */
  }
}
export function answerSummary(t: Turn) {
  const answer = savedAnswer(t)?.answer;
  if (!answer)
    return "The saved answer is unavailable or unreadable. Refresh the task before continuing.";
  return answer.kind === "approval"
    ? `Saved decision: ${answer.decision}.`
    : `Saved answers: ${answer.answers.map((a) => `${a.question_id}: ${[...a.selected_option_ids, ...(a.text ? [a.text] : [])].join(", ")}`).join("; ")}`;
}
export function retiredModelTurn(t: Turn) {
  return (
    t.mode === "model" &&
    (t.modelKind === "video" || t.modelTask?.kind === "video")
  );
}
export function observationPaused(t: Turn) {
  if (t.cancelRequested || t.blocked || t.savedAnswer) return false;
  if (t.mode === "model")
    return (
      !!t.modelTask &&
      !retiredModelTurn(t) &&
      !t.modelTask.cancelRequested &&
      t.modelTask.status !== "COMPLETED"
    );
  return active(t.snapshot) && !t.snapshot?.pending.length;
}

export function recoveryAction(
  t: Turn,
  agentAllowed = true,
): "retry" | "answer" | "refresh" | "resume" | undefined {
  if (t.blocked) return;
  if (t.mode === "model") {
    if (retiredModelTurn(t) || (t.modelSubmissionRejected && !t.modelTask))
      return;
    if (!t.modelTask) return "retry"; // Model handler looks up receipt; never replays a started POST.
    if (t.error || t.modelTask.error) return "refresh";
    if (t.modelTask.status !== "COMPLETED") return "resume";
    return;
  }
  if (!t.snapshot)
    return t.acceptedId ? "refresh" : "retry"; // Checking a receipt is read-only.
  if (terminal(t.snapshot) && t.savedAnswer) return "refresh";
  if (t.savedAnswer)
    return agentAllowed && savedAnswer(t) ? "answer" : "refresh";
  if (
    t.snapshot.fal.pending_submission ||
    (!agentAllowed && t.snapshot.pending.length)
  )
    return "refresh";
  if (active(t.snapshot)) return "resume";
  if (t.error) return "refresh";
}
export function staleSnapshot(t: Turn, s: Snapshot) {
  const prior = t.snapshot;
  return !!(
    (t.acceptedId && t.acceptedId !== s.id) ||
    (prior &&
      (prior.id !== s.id ||
        prior.fal.sequence_number > s.fal.sequence_number ||
        (prior.fal.sequence_number === s.fal.sequence_number &&
          terminal(prior) &&
          !terminal(s))))
  );
}
export function reconcileSnapshot(
  t: Turn,
  s: Snapshot,
  rejectionStatus?: number,
  onReconcile?: () => void,
): Turn {
  if (staleSnapshot(t, s)) return t;
  // A missing measurement is not a fresh reading. Preserve explicit nulls.
  if (t.snapshot)
    s = {
      ...s,
      usage: s.usage === undefined ? t.snapshot.usage : s.usage,
      fal:
        s.fal.model_usage === undefined &&
        t.snapshot.fal.model_usage !== undefined
          ? { ...s.fal, model_usage: t.snapshot.fal.model_usage }
          : s.fal,
    };
  const prior = t.snapshot;
  const unchanged = prior && unchangedPayload(prior, s);
  if (!unchanged) onReconcile?.();
  const snapshot =
    prior && unchanged
      ? prior.fal.sequence_number === s.fal.sequence_number
        ? prior
        : { ...prior, fal: s.fal }
      : preserveDisplay(prior, s);
  const next = { ...t, snapshot };
  const saved = savedAnswer({ ...t, snapshot: s });
  if (saved && !s.fal.pending_submission) {
    const input = s.output.find(
      (o) => o.type === "fal.input_request" && o.id === saved.input_request_id,
    );
    const rejected =
      rejectionStatus !== undefined &&
      [400, 409, 410, 422].includes(rejectionStatus);
    if (
      terminal(s) ||
      (input?.type === "fal.input_request" && input.status !== "pending") ||
      rejected
    )
      next.savedAnswer = undefined;
  }
  return next.snapshot === t.snapshot && next.savedAnswer === t.savedAnswer
    ? t
    : next;
}
export function restoredAnswers(command?: AnswerCommand) {
  return command?.answer.kind === "answers"
    ? Object.fromEntries(
        command.answer.answers.map((a) => [
          a.question_id,
          { ids: a.selected_option_ids, text: a.text || "" },
        ]),
      )
    : {};
}
function recoverDamagedTurn(t: Turn, index: number): Turn | undefined {
  if (!t || typeof t !== "object") return;
  const task = t.modelTask;
  const model =
    isModelKind(task?.kind) &&
    /^[a-zA-Z0-9_-]{1,200}$/.test(typeof task?.id === "string" ? task.id : "")
      ? task
      : undefined;
  const responseId = [t.acceptedId, t.snapshot?.id].find(
    (id, source) =>
      typeof id === "string" &&
      (source === 0
        ? /^[a-zA-Z0-9_-]{1,200}$/.test(id)
        : /^(resp_[a-zA-Z0-9_-]{1,190}|[0-9a-f-]{36})$/i.test(id)),
  );
  if ((!model && !responseId) || (model && responseId)) return;
  const turn: Turn = {
    id:
      typeof t.id === "string"
        ? t.id
        : `recovered-${index}-${model?.id ?? responseId}`,
    key: typeof t.key === "string" ? t.key : "",
    prompt: typeof t.prompt === "string" ? t.prompt : "Recovered request",
    references: [],
    campaignBriefSnapshot: restoreCampaignBriefSnapshot(t.campaignBriefSnapshot),
    error:
      "Some saved details are unavailable. Refresh the accepted task to recover its current state.",
  };
  if (typeof t.requestBody === "string") turn.requestBody = t.requestBody;
  if (t.cancelRequested === true) turn.cancelRequested = true;
  if (
    responseId &&
    t.savedAnswer?.responseId === responseId &&
    typeof t.savedAnswer.body === "string"
  )
    turn.savedAnswer = t.savedAnswer;
  if (model)
    return {
      ...turn,
      mode: "model",
      modelKind: model.kind,
      modelTask: {
        id: model.id,
        kind: model.kind,
        model: typeof model.model === "string" ? model.model : "",
        mode: "model",
        status: "IN_PROGRESS",
        logs: [],
        artifacts: [],
      },
    };
  return { ...turn, mode: "agent", acceptedId: responseId };
}

export function restoreHistory(
  raw: string | null,
  legacy?: (key: string) => string | null,
): Conversation[] {
  try {
    const data = JSON.parse(raw || "[]");
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (c) =>
          c &&
          typeof c.id === "string" &&
          typeof c.title === "string" &&
          Array.isArray(c.turns),
      )
      .map((c) => ({
        ...c,
        turns: c.turns
          .map((t: Turn, index: number) => {
            const valid =
              t &&
              typeof t.id === "string" &&
              typeof t.prompt === "string" &&
              typeof t.key === "string" &&
              Array.isArray(t.references) &&
              t.references.every(
                (r) =>
                  r &&
                  (typeof r.url === "string" ||
                    (r.url == null &&
                      !!(t.snapshot || t.acceptedId || t.modelTask))) &&
                  typeof r.mime === "string" &&
                  (r.name === undefined || typeof r.name === "string"),
              ) &&
              (!t.snapshot ||
                (typeof t.snapshot.id === "string" &&
                  !!t.snapshot.id.trim() &&
                  (!t.acceptedId || t.snapshot.id === t.acceptedId) &&
                  typeof t.snapshot.status === "string" &&
                  t.snapshot.fal &&
                  typeof t.snapshot.fal.sequence_number === "number" &&
                  Array.isArray(t.snapshot.pending) &&
                  Array.isArray(t.snapshot.output) &&
                  Array.isArray(t.snapshot.artifacts))) &&
              (!t.modelTask ||
                (typeof t.modelTask.id === "string" &&
                  (isModelKind(t.modelTask.kind) ||
                    t.modelTask.kind === "video") &&
                  ["IN_QUEUE", "IN_PROGRESS", "COMPLETED"].includes(
                    t.modelTask.status,
                  ) &&
                  Array.isArray(t.modelTask.logs) &&
                  t.modelTask.logs.every((log) => typeof log === "string") &&
                  Array.isArray(t.modelTask.artifacts)));

            if (!valid) return recoverDamagedTurn(t, index);
            if (t.campaignBriefSnapshot !== undefined)
              t = {
                ...t,
                campaignBriefSnapshot: restoreCampaignBriefSnapshot(t.campaignBriefSnapshot),
              };
            const warning =
              "Some saved details were damaged. Refresh the existing task to recover its current state.";
            const originalPending = t.snapshot?.pending;
            if (t.modelTask) {
              const artifacts = cleanRecords(
                t.modelTask.artifacts,
                safeArtifact,
              );
              t = {
                ...t,
                mode: "model",
                modelKind: t.modelTask.kind,
                modelTask: { ...t.modelTask, artifacts },
                error:
                  artifacts === t.modelTask.artifacts
                    ? t.error
                    : t.error || warning,
              };
            } else if (t.snapshot) {
              const snapshot = cleanSnapshot(t.snapshot);
              t = {
                ...t,
                mode: "agent",
                snapshot,
                error: snapshot === t.snapshot ? t.error : t.error || warning,
              };
            } else if (t.acceptedId) {
              t = { ...t, mode: "agent" };
            }
            // A legacy reference may have lost its local file. Keep accepted
            // task identity and the frozen command intact, without reattaching.
            if (
              t.references.some((r) => typeof r.url !== "string" || r.transfer)
            ) {
              t = {
                ...t,
                references: t.references.map((r) =>
                  typeof r.url === "string" && !r.transfer
                    ? r
                    : {
                        url: "",
                        name: r.name,
                        mime: r.mime,
                        source: r.source,
                        localId: r.localId,
                        transfer: "unavailable",
                      },
                ),
              };
            }
            if (t.savedAnswer || !t.snapshot || !legacy) return t;
            const ids = [
              ...(originalPending ?? []).flatMap((q) =>
                typeof q?.id === "string" ? [q.id] : [],
              ),
              ...(typeof t.snapshot.fal.pending_submission?.input_request_id ===
              "string"
                ? [t.snapshot.fal.pending_submission.input_request_id]
                : []),
            ];
            for (const id of ids) {
              let body: string | null = null;
              try {
                body = legacy(`frame.answer.${t.snapshot.id}.${id}`);
              } catch {
                continue;
              }
              if (body)
                return {
                  ...t,
                  savedAnswer: { responseId: t.snapshot.id, body },
                };
            }
            return t;
          })
          .filter((turn: Turn | undefined): turn is Turn => !!turn),
      }))
      .filter((c) => c.turns.length > 0);
  } catch {
    return [];
  }
}
export function mediaIssue(
  file: { url: string; url_expires_at?: string | null },
  now = Date.now(),
): string | undefined {
  try {
    if (new URL(file.url).protocol !== "https:")
      return "This media file has no usable HTTPS link.";
  } catch {
    return "This media file has an invalid link.";
  }
  if (file.url_expires_at && Date.parse(file.url_expires_at) <= now)
    return "This media link has expired. Refresh media links to check whether fal can provide a current URL.";
}
