import { ReferenceSession, UploadRejected } from "./reference-session";
import { localReferenceMetrics } from "./execution-metrics";
import { historyWriter, progressOnly } from "./history-writer";
import { execution } from "./execution-metrics";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  Images,
  Plus,
  Sparkles,
  Check,
  RotateCcw,
  Menu,
  LogOut,
  Settings2,
  History,
  PanelLeft,
  Layers,
  BookOpen,
  X,
  ChevronRight,
} from "lucide-react";
import type { AgentInputRequest, AgentAnswer } from "@fal-ai/client";
import type { Conversation, Turn, Snapshot, Reference } from "./types";
import {
  active,
  terminal,
  unresolved,
  requestBody,
  savedAnswer,
  answerSummary,
  recoveryAction,
  observationPaused,
  retiredModelTurn,
  reconcileSnapshot,
  staleSnapshot,
  restoreHistory,
} from "./recovery";
import type { UseReference } from "./MediaResults";
import { AgentOutput } from "./AgentOutput";
import { ArtifactCards, InspectImage } from "./MediaResults";
import {
  MODEL_IDS,
  isModelKind,
  isEditingModel,
  modelRequestBody,
  modelSubmission,
  modelCorrection,
  preserveModelArtifacts,
  observeModel,
  taskPath,
} from "./model";
import type { ModelKind, ModelTask } from "./model";
import { useConversationScroll } from "./useConversationScroll";
import { ReferenceAttachments } from "./ReferenceAttachments";
import {
  editReady,
  referencesBlocked,
  generatedReference,
  referenceInputs,
  referenceIssue,
  referenceLabel,
} from "./references";
import {
  connectionStatus,
  isAgentAuthorizationFailure,
  loadHealth,
} from "./connection";

import { PromptComposer } from "./PromptComposer";
import { ConnectionDialog } from "./ConnectionDialog";
import { sessionValue, saveSessionValue } from "./storage";
import { readDiagnostic, diagnosticLabel } from "./diagnostics";
import {
  acceptedSnapshot,
  createSubmissionGate,
  referenceCount,
  selection,
  usageLabel,
} from "./execution";
import "./styles.css";
import "./studio.css";
import "./immersive.css";
import "./artwork.css";
import "./polish.css";
import "./workflow.css";
import { HistoryPreview, historyPeriod } from "./HistoryPreview";
import { Exposure } from "./Exposure";
import { CreativeBrief } from "./CreativeBrief";
import { Picker, StudioHints } from "./StudioControls";
import { StudioHero } from "./StudioHero";

const refinementExample =
  "Edit the attached image. Keep the subject and framing, soften the shadows and add warm golden-hour light.";
const examples = [
  {
    kind: "Product photography",
    prompt:
      "Generate a premium editorial product photo of an amber perfume bottle on a sculptural sandstone plinth, warm afternoon light, peach background, no text.",
    art: "amber",
  },
  {
    kind: "Imagined worlds",
    prompt:
      "Generate a cinematic still of a tiny modern house on a green hill beside a pink lake, soft lilac sky, surreal editorial landscape, wide composition.",
    art: "pavilion",
  },
  {
    kind: "Image refinement",
    refine: true,
    prompt: refinementExample,
    art: "bloom",
  },
];
function readHistory(raw: string | null): Conversation[] {
  try {
    return restoreHistory(raw, (key) => {
      try {
        return sessionStorage.getItem(key);
      } catch {
        return null;
      }
    });
  } catch {
    return [];
  }
}
const safe = (url: string) => {
  try {
    return new URL(url, location.origin).protocol === "https:";
  } catch {
    return false;
  }
};
class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public responseId?: string,
    public diagnostic?: import("../server/errors").Diagnostic,
    public executionBlocked?: boolean,
    public modelSubmissionRejected?: boolean,
  ) {
    super(message);
  }
}
function submissionFailure(error: unknown) {
  return error instanceof ApiError &&
    [400, 401, 403, 413, 422].includes(error.status)
    ? "rejected"
    : "unknown";
}
function failurePatch(error: unknown): Partial<Turn> {
  return {
    error:
      error instanceof Error
        ? error.message
        : "Request failed. Recover the saved task before starting another.",
    diagnostic: error instanceof ApiError ? error.diagnostic : undefined,
  };
}

function ObservationTime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((performance.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <p className="diagnostic">
      Time observed in Frame during this check: {Math.floor(seconds / 60)}m{" "}
      {seconds % 60}s
    </p>
  );
}

function App() {
  const [history] = useState(() =>
    historyWriter(
      {
        getItem: (k) => localStorage.getItem(k),
        setItem: (k, v) => localStorage.setItem(k, v),
      },
      (message) => setError(message),
    ),
  );
  useEffect(() => history.listen(window, document), [history]);
  const [chats, setChats] = useState<Conversation[]>(() =>
      readHistory(history.read()),
    ),
    [selected, setSelected] = useState<string | null>(null),
    [prompt, setPrompt] = useState(""),
    [starter, setStarter] = useState<(typeof examples)[number]>(),
    [refining, setRefining] = useState(false),
    [readyImages, setReadyImages] = useState<Reference[]>([]),
    [refs, setRefs] = useState<Reference[]>([]),
    [busy, setBusy] = useState(false),
    [referenceNotice, setReferenceNotice] = useState(""),
    [error, setError] = useState(""),
    [configured, setConfigured] = useState(false),
    [authorizationFailed, setAuthorizationFailed] = useState(false),
    [protectedApi, setProtectedApi] = useState(false),
    [reviewerLogin, setReviewerLogin] = useState(false),
    [token, setToken] = useState(() => sessionValue("frame.token")),
    [showToken, setShowToken] = useState(false),
    [sample, setSample] = useState(false),
    [mobile, setMobile] = useState(false),
    [urlOpen, setUrlOpen] = useState(false),
    [url, setUrl] = useState(""),
    [mime, setMime] = useState<Reference["mime"]>("image/png");
  const [uploads] = useState(
    () =>
      new ReferenceSession(setRefs, (message, failed) => {
        if (failed) setError(message);
        else setReferenceNotice(message);
      }),
  );
  const uploading = refs.some(
    (ref) => ref.transfer === "checking" || ref.transfer === "uploading",
  );
  const file = useRef<HTMLInputElement>(null),
    stream = useRef<AbortController | null>(null),
    chatsRef = useRef(chats),
    busyRef = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const [mode, setMode] = useState<"agent" | "model" | "">("agent");
  const [permissions, setPermissions] = useState({ agent: true, model: true });
  const [policyLoaded, setPolicyLoaded] = useState(false);
  const agentAnswerAllowed = policyLoaded && permissions.agent;
  const blockedMode = mode && !permissions[mode];
  const gate = useRef(createSubmissionGate());
  async function guarded(work: () => Promise<void>) {
    try {
      const ran = await gate.current(
        async () => {
          history.flush();
          if (!history.current() || history.dirty()) {
            setError(
              "History changed in another tab. Reopen Frame before continuing to avoid duplicate work.",
            );
            return;
          }
          await work();
        },
        navigator.locks,
        localStorage,
      );
      if (!ran)
        setError(
          "A request is active in Frame. Check the other tab or wait for it to finish.",
        );
    } catch {
      setError(
        "Could not coordinate submission. Check saved tasks and browser storage before trying again.",
      );
    }
  }
  const [modelKind, setModelKind] = useState<ModelKind>("image");
  const modelEditing = mode === "model" && isEditingModel(modelKind);
  const textToImage = mode === "model" && !modelEditing;
  function resetAttachments() {
    setStarter(undefined);
    setRefining(false);
    setReadyImages([]);
    uploads.clear();
    setReferenceNotice("");
    setUrlOpen(false);
    setUrl("");
  }
  function chooseExample(example: (typeof examples)[number]) {
    if (uploading || busyRef.current) return;
    const keepDraft = example.refine && (!starter || starter === example);
    if (!keepDraft) resetAttachments();
    setStarter(example);
    setError("");
    setRefining(!!example.refine);
    if (!keepDraft || !prompt.trim()) setPrompt(example.prompt);
  }
  // Recheck a time-limited link even when the draft stays idle.
  const [, checkExpiry] = useState(0);
  useEffect(() => {
    const timers = refs.map((ref) => {
      const delay = Date.parse(ref.url_expires_at || "") - Date.now();
      if (delay > 0 && delay <= 2147483647)
        return window.setTimeout(() => {
          localReferenceMetrics.count("expired");
          checkExpiry((n) => n + 1);
        }, delay + 1);
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [refs, refining, modelEditing]);
  function editBlocked() {
    return (refining || modelEditing) && !editReady(refs, readyImages);
  }
  const chat = chats.find((c) => c.id === selected),
    last = chat?.turns.at(-1),
    observedTurn =
      busy && !last?.cancelRequested && !cancelling ? last : undefined,
    modelRunning =
      !!observedTurn?.modelTask &&
      !observedTurn.modelTask.error &&
      !observedTurn.modelTask.cancelRequested &&
      observedTurn.modelTask.status !== "COMPLETED",
    modelStage =
      modelRunning &&
      observedTurn?.modelTask?.status === "IN_PROGRESS" &&
      !observedTurn.modelTask.artifacts.length,
    waiting =
      !!last?.snapshot?.pending.length ||
      !!last?.snapshot?.fal.pending_submission ||
      !!last?.savedAnswer;
  function storeChats(
    next: Conversation[],
    required = false,
    immediate = true,
  ) {
    history.save(next, immediate, required);
    chatsRef.current = next;
    setChats(next);
  }
  function beginWork() {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  }
  function endWork() {
    history.flush();
    busyRef.current = false;
    setBusy(false);
  }
  useEffect(() => {
    loadHealth()
      .then((d) => {
        setConfigured(d.configured);
        setReviewerLogin(!!d.reviewerLogin);
        if (d.execution) {
          setPermissions(d.execution);
          setPolicyLoaded(true);
        }
        setProtectedApi(d.protected);
        if (d.error) setError(d.error);
      })
      .catch(() =>
        setError("The app server is unavailable. Start it with npm run dev."),
      );
  }, []);
  const thread = useConversationScroll(selected, chat?.turns);
  function update(
    cid: string,
    tid: string,
    patch: Partial<Turn>,
    required = false,
    rejectionStatus?: number,
  ) {
    const chats = chatsRef.current;
    const index = chats.findIndex((c) => c.id === cid);
    const conversation = chats[index];
    if (!conversation) return;
    const position = conversation.turns.findIndex((t) => t.id === tid);
    const t = conversation.turns[position];
    if (!t) return;
    const { snapshot, ...rest } = patch;
    if (Object.hasOwn(rest, "error") && rest.error === undefined)
      rest.diagnostic = undefined;
    let next = t;
    if (snapshot) {
      const metrics = execution(t);
      next = reconcileSnapshot(t, snapshot, rejectionStatus, () =>
        metrics.reconciled(),
      );
      const stale = next === t && staleSnapshot(t, snapshot);
      metrics.agent(snapshot, t.snapshot, stale ? undefined : next.snapshot);
      if (stale) {
        if (!patch.cancelRequested || t.cancelRequested) return;
        next = { ...t, cancelRequested: true };
        delete rest.error;
        delete rest.diagnostic;
      }
    }
    if (patch.modelTask && !patch.cancelRequested) {
      if (
        t.modelTask &&
        (t.modelTask.id !== patch.modelTask.id ||
          t.modelTask.kind !== patch.modelTask.kind ||
          (t.modelTask.status === "COMPLETED" &&
            patch.modelTask.status !== "COMPLETED"))
      )
        return;
      rest.modelTask = preserveModelArtifacts(t.modelTask, patch.modelTask);
      execution(t).model(patch.modelTask);
    }
    if (
      next === t &&
      (Object.keys(rest) as (keyof typeof rest)[]).every(
        (k) => t[k] === rest[k],
      )
    ) {
      if (required) history.flush(true);
      return;
    }
    next = { ...next, ...rest };
    const turns = conversation.turns.slice();
    turns[position] = next;
    const updated = chats.slice();
    updated[index] = { ...conversation, turns, updated: Date.now() };
    storeChats(updated, required, !progressOnly(t, next));
  }
  async function api(endpoint: string, body?: unknown) {
    const r = await fetch("/api" + endpoint, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body
        ? { body: typeof body === "string" ? body : JSON.stringify(body) }
        : {}),
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({
        error:
          "The server returned an unreadable response. Recover the saved task before starting another.",
      }));
      if (endpoint === "/upload" && d.uploadRejected === true)
        throw new UploadRejected();
      if (isAgentAuthorizationFailure(r.status, d))
        setAuthorizationFailed(true);
      throw new ApiError(
        d.error || "Request failed.",
        r.status,
        d.responseId,
        readDiagnostic(d.diagnostic),
        d.executionBlocked === true,
        d.modelSubmissionRejected === true,
      );
    }
    return r;
  }
  function observe(cid: string, tid: string, id: string) {
    return execution({ id: tid, mode: "agent" }).observe(() =>
      readStream(cid, tid, id),
    );
  }
  async function readStream(cid: string, tid: string, id: string) {
    const controller = new AbortController();
    stream.current = controller;
    const r = await fetch(`/api/responses/${encodeURIComponent(id)}/stream`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: controller.signal,
    });
    if (!r.ok)
      throw new Error(
        "Unable to observe this task. Check your access token and resume.",
      );
    if (!r.body)
      throw new Error(
        "This connection has no response stream. Resume the existing task.",
      );
    const reader = r.body.getReader(),
      decoder = new TextDecoder();
    let buffer = "";
    let latest: Snapshot | undefined;
    function consume(line: string) {
      if (!line.trim()) return;
      const data = JSON.parse(line);
      if (data.streamError) {
        const diagnostic = readDiagnostic(data.diagnostic);
        if (diagnostic?.source === "agent" && diagnostic.httpStatus === 403)
          setAuthorizationFailed(true);
        throw new ApiError(
          data.streamError,
          diagnostic?.httpStatus || 502,
          undefined,
          diagnostic,
        );
      }
      if (data.id !== id)
        throw new Error(
          "The stream returned a different task identity. Refresh the saved task.",
        );
      latest = data;
      update(cid, tid, { snapshot: data, error: undefined });
    }
    try {
      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        let n;
        while ((n = buffer.indexOf("\n")) >= 0) {
          consume(buffer.slice(0, n));
          buffer = buffer.slice(n + 1);
        }
        if (done) {
          consume(buffer);
          break;
        }
      }
      const current =
        chatsRef.current
          .find((c) => c.id === cid)
          ?.turns.find((t) => t.id === tid)?.snapshot || latest;
      if (!current || active(current))
        throw new Error(
          "Observation ended before this task stopped. Resume the existing task; no new generation is needed.",
        );
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
      controller.abort();
      if (stream.current === controller) stream.current = null;
    }
  }
  async function readSnapshot(
    cid: string,
    t: Turn,
    media = false,
    rejectionStatus?: number,
  ) {
    if (t.mode === "model") {
      if (!t.modelTask) return;
      const modelTask: ModelTask = await (await api(taskPath(t))).json();
      if (media && modelTask.error)
        localReferenceMetrics.count("refreshFailures");
      update(cid, t.id, { modelTask, error: undefined });
      return;
    }
    const responseId = t.snapshot?.id ?? t.acceptedId;
    if (!responseId) return;
    const s: Snapshot = await (
      await api(
        `/responses/${encodeURIComponent(responseId)}${media ? "?refreshMedia=1" : ""}`,
      )
    ).json();
    update(
      cid,
      t.id,
      { snapshot: s, error: undefined },
      false,
      rejectionStatus,
    );
    return s;
  }
  async function refresh(t: Turn, media = false) {
    if (!chat || !beginWork()) return;
    try {
      const refreshed = await readSnapshot(chat.id, t, media);
      if (media && refreshed?.mediaWarnings?.length)
        localReferenceMetrics.count("refreshFailures");
    } catch (e) {
      if (media) localReferenceMetrics.count("refreshFailures");
      execution(t).failure("retrieval");
      update(chat.id, t.id, failurePatch(e));
    } finally {
      endWork();
    }
  }
  async function run(cid: string, turn: Turn, recover = false) {
    if (turn.mode === "model") return runModel(cid, turn);
    if (!beginWork()) return;
    setError("");
    update(cid, turn.id, { error: undefined });
    let dispatched = false;
    try {
      if (recover && turn.acceptedId && !turn.snapshot) {
        await readSnapshot(cid, turn);
        return;
      }
      if (recover && turn.snapshot) {
        if (active(turn.snapshot))
          await observe(cid, turn.id, turn.snapshot.id);
        else await readSnapshot(cid, turn); // Never observe a saved-answer stopped state in a loop.
        return;
      }
      const body = requestBody(turn);
      update(cid, turn.id, { requestBody: body }, true);
      dispatched = true;
      execution(turn).submit();
      const response = await acceptedSnapshot(
        await api("/responses", body),
        (acceptedId) => {
          execution(turn).accepted();
          update(cid, turn.id, { acceptedId });
        },
      );
      update(cid, turn.id, { snapshot: response });
      if (active(response)) await observe(cid, turn.id, response.id);
    } catch (e) {
      const current = chatsRef.current
        .find((c) => c.id === cid)
        ?.turns.find((t) => t.id === turn.id);
      const accepted = current?.acceptedId;
      if (e instanceof ApiError && e.responseId && !accepted)
        execution(turn).accepted();
      else if (dispatched || accepted || current?.snapshot)
        execution(turn).failure(
          accepted || current?.snapshot ? "retrieval" : submissionFailure(e),
        );
      update(
        cid,
        turn.id,
        accepted && !current?.snapshot && !(e instanceof ApiError)
          ? {
              error:
                "Response accepted. Refresh or resume this existing task to recover its latest state.",
            }
          : {
              ...failurePatch(e),
              blocked: e instanceof ApiError && e.executionBlocked,
            },
      );
      if (
        e instanceof ApiError &&
        e.responseId &&
        !turn.snapshot &&
        !accepted
      ) {
        update(cid, turn.id, { acceptedId: e.responseId });
        execution(turn).beginRecovery();
        try {
          const s: Snapshot = await (
            await api(`/responses/${encodeURIComponent(e.responseId)}`)
          ).json();
          update(cid, turn.id, { snapshot: s, error: undefined });
        } catch {
          execution(turn).failure("retrieval");
          /* Keep the accepted ID for retrieval only. */
        } finally {
          execution(turn).endRecovery();
        }
      }
    } finally {
      endWork();
    }
  }
  async function runModel(cid: string, turn: Turn) {
    if (!beginWork()) return;
    const controller = new AbortController();
    stream.current = controller;
    let dispatched = false;
    let reading = !!turn.modelTask || !!turn.modelSubmissionStarted;
    let awaitingSubmission = false;
    try {
      let modelTask = turn.modelTask;
      if (!modelTask) {
        const submission = modelSubmission(turn);
        if (submission.body)
          update(
            cid,
            turn.id,
            { requestBody: submission.body, modelSubmissionStarted: true },
            true,
          );
        // Missing body means GET receipt lookup, never another generation POST.
        if (submission.body) {
          dispatched = true;
          execution(turn).submit();
        }
        awaitingSubmission = true;
        modelTask = await (await api(submission.path, submission.body)).json();
        awaitingSubmission = false;
        if (submission.body && modelTask?.id) execution(turn).accepted();
        reading = true;
        update(cid, turn.id, { modelTask, error: undefined });
      }
      execution(turn).beginPolling();
      await observeModel(modelTask, async (modelTask) => {
        execution(turn).poll();
        const response = await fetch(
          "/api" + taskPath({ ...turn, modelTask }),
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            signal: controller.signal,
          },
        );
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new ApiError(
            data.error ||
              "Model API status unavailable. Resume the existing task.",
            response.status,
            undefined,
            readDiagnostic(data.diagnostic),
          );
        }
        const latest: ModelTask = await response.json();
        if (latest.id !== modelTask.id || latest.mode !== "model")
          throw new Error("The Model API returned a different task identity.");
        update(cid, turn.id, { modelTask: latest, error: undefined });
        return latest;
      });
    } catch (e) {
      const rejected =
        awaitingSubmission &&
        e instanceof ApiError &&
        e.modelSubmissionRejected === true;
      if (dispatched || reading)
        execution(turn).failure(
          rejected ? "rejected" : reading ? "retrieval" : submissionFailure(e),
        );
      update(cid, turn.id, {
        ...failurePatch(e),
        ...(rejected ? { modelSubmissionRejected: true } : {}),
        blocked: e instanceof ApiError && e.executionBlocked,
      });
    } finally {
      controller.abort();
      if (stream.current === controller) stream.current = null;
      endWork();
    }
  }
  function editRejectedModelRequest(turn: Turn) {
    const draft = modelCorrection(turn);
    if (
      !draft ||
      busyRef.current ||
      uploading ||
      unresolved(last) ||
      prompt ||
      refs.length
    )
      return;
    resetAttachments();
    setMode("model");
    setModelKind(draft.kind);
    setPrompt(draft.prompt);
    uploads.restoreDraft(draft.references);
    setError("");
    document.getElementById("prompt")?.focus();
  }

  const reuseBlockedReason =
    busy || uploading || cancelling || waiting || unresolved(last)
      ? "Finish or recover the current task before reusing a prompt."
      : prompt.trim() || refs.length || starter || refining || url
        ? "Clear the current draft and references before reusing a prompt."
        : undefined;

  function reuseBrief(turn: Turn) {
    if (reuseBlockedReason || busyRef.current) return;
    resetAttachments();
    const original = selection(turn);
    if (original) {
      setMode(original.mode);
      if (original.mode === "model") setModelKind(original.kind);
    }
    setPrompt(turn.prompt);
    uploads.restoreDraft(turn.references);
    setReferenceNotice(
      "Prompt loaded. Review the draft and any references before sending.",
    );
    setRefining(
      turn.references.some(
        (ref) => ref.source === "generated" && ref.mime.startsWith("image/"),
      ),
    );
    setError("");
    document.getElementById("prompt")?.focus();
  }

  async function submit() {
    if (
      refs.length !== uploads.references.length ||
      refs.some((r, i) => r !== uploads.references[i]) ||
      referencesBlocked(refs, readyImages)
    ) {
      localReferenceMetrics.count("rejected");
      const invalid = refs.find((r) => referenceIssue(r));
      setError(
        invalid
          ? referenceLabel(invalid) + ": " + referenceIssue(invalid)
          : "Check the attached references and wait for uploaded previews before sending.",
      );
      return;
    }
    if (
      blockedMode ||
      !mode ||
      !prompt.trim() ||
      editBlocked() ||
      busyRef.current ||
      waiting ||
      uploading ||
      unresolved(last)
    )
      return;
    if (
      mode === "model" &&
      (prompt.trim().length > 2000 ||
        (modelEditing
          ? !refs.length || refs.some((ref) => !ref.mime.startsWith("image/"))
          : refs.length > 0))
    ) {
      setError(
        "Model API prompts support up to 2000 characters. Image editing needs 1–4 image references. Text-to-image takes no references.",
      );
      return;
    }
    const cid = chat?.id || crypto.randomUUID();
    const turn: Turn = {
      id: crypto.randomUUID(),
      prompt: prompt.trim(),
      references: refs,
      key: crypto.randomUUID(),
      ...(mode === "model"
        ? { mode, modelKind }
        : {
            mode,
            previousId: last?.mode !== "model" ? last?.snapshot?.id : undefined,
          }),
    };
    turn.requestBody =
      mode === "model"
        ? modelRequestBody(turn)
        : requestBody({
            ...turn,
            references: referenceInputs(turn.references),
          });
    const next = chat
      ? chats.map((c) =>
          c.id === cid ? { ...c, turns: [...c.turns, turn] } : c,
        )
      : [
          {
            id: cid,
            title: prompt.trim().slice(0, 55),
            updated: Date.now(),
            turns: [turn],
          },
          ...chats,
        ];
    // Persist the exact command and key before a potentially billable submission.
    try {
      storeChats(next, true);
    } catch {
      setError(
        "Unable to save this request. Clear browser storage before generating.",
      );
      return;
    }
    setSelected(cid);
    setPrompt("");
    resetAttachments();
    setSample(false);
    await run(cid, turn);
  }
  async function answer(
    t: Turn,
    request?: AgentInputRequest,
    value?: AgentAnswer,
  ) {
    if (!agentAnswerAllowed || !chat || !t.snapshot || !beginWork()) return;
    try {
      if (t.savedAnswer && !savedAnswer(t))
        throw new Error(
          "The saved answer is unreadable. Refresh the task; a replacement decision will not be manufactured.",
        );
      if (!t.savedAnswer && (!request || !value))
        throw new Error(
          "The exact original answer is unavailable. Refresh the task to inspect its current state.",
        );
      const body =
        t.savedAnswer?.body ||
        JSON.stringify({
          key: crypto.randomUUID(),
          input_request_id: request!.id,
          answer: value,
        });
      // Durable before dispatch, including across browser restarts.
      update(
        chat.id,
        t.id,
        { savedAnswer: { responseId: t.snapshot.id, body }, error: undefined },
        true,
      );
      const s: Snapshot = await (
        await api(`/responses/${t.snapshot.id}/answer`, body)
      ).json();
      update(chat.id, t.id, { snapshot: s, error: undefined });
      if (active(s)) await observe(chat.id, t.id, s.id);
    } catch (e) {
      execution(t).failure("answer");
      update(chat.id, t.id, failurePatch(e));
      if (e instanceof ApiError && [400, 409, 410, 422].includes(e.status)) {
        try {
          await readSnapshot(chat.id, t, false, e.status);
          setError(
            "The input changed or was rejected. The latest task state is shown; review its current question before answering.",
          );
        } catch {
          execution(t).failure("retrieval");
          /* Keep the exact saved answer until the latest state can be read. */
        }
      }
    } finally {
      endWork();
    }
  }
  async function stop(t: Turn | undefined = last) {
    if (chat && t?.mode === "model") {
      if (
        retiredModelTurn(t) ||
        !t.modelTask ||
        t.modelTask.status === "COMPLETED" ||
        cancelling
      )
        return;
      execution(t).cancel();
      setCancelling(true);
      try {
        await api(taskPath(t) + "/cancel", {});
        const current =
          chatsRef.current
            .find((c) => c.id === chat.id)
            ?.turns.find((x) => x.id === t.id)?.modelTask || t.modelTask;
        update(chat.id, t.id, {
          modelTask: { ...current, cancelRequested: true },
          cancelRequested: true,
        });
      } catch (e) {
        execution(t).failure("cancel");
        update(chat.id, t.id, {
          error: `Cancellation could not be confirmed: ${(e as Error).message}`,
        });
      } finally {
        setCancelling(false);
      }
      return;
    }
    const responseId = t?.snapshot?.id ?? t?.acceptedId;
    if (!chat || !t || !responseId || terminal(t.snapshot) || cancelling)
      return;
    execution(t).cancel();
    setCancelling(true);
    try {
      const s: Snapshot = await (
        await api(`/responses/${encodeURIComponent(responseId)}/cancel`, {})
      ).json();
      update(chat.id, t.id, {
        snapshot: s,
        cancelRequested: true,
        error: undefined,
      });
      if (!busyRef.current && active(s))
        void run(chat.id, { ...t, snapshot: s, cancelRequested: true }, true);
    } catch (e) {
      execution(t).failure("cancel");
      update(chat.id, t.id, {
        error: `Cancellation could not be confirmed: ${(e as Error).message} Refresh the task before retrying cancellation.`,
      });
    } finally {
      setCancelling(false);
    }
  }
  async function recover(t: Turn) {
    const row = execution(t);
    row.beginRecovery();
    try {
      await recoverTurn(t);
    } finally {
      row.endRecovery();
    }
  }
  async function recoverTurn(t: Turn) {
    if (t.mode === "model" && !t.modelTask) {
      if (chat) await runModel(chat.id, t);
      return;
    }
    switch (recoveryAction(t, agentAnswerAllowed)) {
      case "answer":
        await answer(t);
        break;
      case "refresh":
        await refresh(t);
        break;
      default:
        if (
          !t.snapshot &&
          !t.acceptedId &&
          !selection(t) &&
          (mode !== "agent" ||
            t.modelKind ||
            t.modelSubmissionStarted ||
            t.modelTask ||
            (t.requestBody && Object.hasOwn(JSON.parse(t.requestBody), "kind")))
        ) {
          setError(
            "Original mode unclear. Only select Agent SDK for a known Agent request. Check saved tasks first.",
          );
          return;
        }
        if (chat) await run(chat.id, t, true);
    }
  }
  function attachReference(reference: Reference) {
    const generatedImage =
      reference.source === "generated" && reference.mime.startsWith("image/");
    if (
      (textToImage && !generatedImage) ||
      (modelEditing && !reference.mime.startsWith("image/"))
    ) {
      setError("Choose an image-editing model and attach an image reference.");
      return false;
    }
    if (busyRef.current || uploading) return false;
    try {
      uploads.attach(reference);
      if (generatedImage) setRefining(true);
      setError("");
      setReferenceNotice(
        reference.source === "url"
          ? "HTTPS link attached. No file upload needed."
          : "",
      );
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }
  const reuseGenerated =
    (request: number): UseReference =>
    (media, name) => {
      if (busyRef.current || uploading || waiting || unresolved(last)) return;
      try {
        if (attachReference(generatedReference(media, name, request)))
          document.getElementById("prompt")?.focus();
      } catch (e) {
        setError((e as Error).message);
      }
    };
  async function upload(f: File) {
    if (textToImage || busyRef.current) return;
    setError("");
    setReferenceNotice("");
    await uploads.select(
      f,
      {
        scope: async () => (await (await api("/upload/session")).json()).scope,
        upload: async (file, stillNeeded) => {
          const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]);
            reader.onerror = reader.onabort = () =>
              reject(new UploadRejected());
            reader.readAsDataURL(file);
          });
          if (!stillNeeded()) throw new UploadRejected();
          return (
            await api("/upload", { name: file.name, mime: file.type, data })
          ).json();
        },
      },
      modelEditing,
    );
  }
  function newChat() {
    if (busyRef.current || uploading) return;
    history.flush();
    setSelected(null);
    if (!mode) setMode("agent");
    setSample(false);
    setPrompt("");
    resetAttachments();
    setError("");
    setMobile(false);
  }
  const [collapsed, setCollapsed] = useState(true);
  const menu = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobile || showToken) return;
    const toggle = menu.current;
    drawer.current?.querySelector<HTMLElement>(".close-drawer")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        setMobile(false);
        return;
      }
      if (event.key !== "Tab" || !drawer.current) return;
      const controls = Array.from(
        drawer.current.querySelectorAll<HTMLElement>("a[href], button:enabled"),
      ).filter((el) => el.getClientRects().length > 0);
      const target = event.shiftKey ? controls.at(-1) : controls[0];
      const edge = event.shiftKey ? controls[0] : controls.at(-1);
      if (
        target &&
        (document.activeElement === edge ||
          !drawer.current.contains(document.activeElement))
      ) {
        event.preventDefault();
        target.focus();
      }
    };
    const desktop = matchMedia("(min-width: 761px)");
    const close = () => setMobile(false);
    desktop.addEventListener("change", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      desktop.removeEventListener("change", close);
      toggle?.focus();
    };
  }, [mobile, showToken]);
  const connection = connectionStatus(configured, authorizationFailed, sample);
  return (
    <div className={collapsed ? "app collapsed" : "app"}>
      <StudioHints />
      <aside
        id="studio-sidebar"
        ref={drawer}
        role={mobile ? "dialog" : undefined}
        aria-modal={mobile && !showToken ? true : undefined}
        aria-label="Workspace navigation"
        className={mobile ? "sidebar open" : "sidebar"}
      >
        <a
          className="brand"
          aria-label="Frame"
          data-hint="Frame home"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            newChat();
          }}
        >
          <span className="mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="rail-label">Frame</span>
        </a>
        <button
          className="close-drawer icon-button"
          aria-label="Close sidebar"
          onClick={() => setMobile(false)}
        >
          <X size={18} />
        </button>
        <button
          className="new-button"
          aria-label="New creation"
          aria-current={!chat && !sample ? "page" : undefined}
          data-hint="New creation"
          onClick={newChat}
          disabled={busy || uploading}
        >
          <Plus size={21} strokeWidth={2} />
          <span className="rail-label">New creation</span>
        </button>
        <button
          className="demo-nav"
          aria-label="Sample conversation"
          data-hint="Sample conversation"
          aria-current={sample ? "page" : undefined}
          disabled={busy || uploading}
          onClick={() => {
            history.flush();
            setSample(true);
            setSelected(null);
            setMobile(false);
            setError("");
          }}
        >
          <BookOpen size={20} strokeWidth={1.75} />
          <span className="rail-label">Sample conversation</span>
        </button>
        <button
          className="rail-history icon-button"
          aria-label="Open history"
          data-hint="Conversation history"
          onClick={() => {
            setCollapsed(false);
            document
              .querySelector<HTMLButtonElement>(".collapse-control")
              ?.focus();
          }}
        >
          <History size={20} strokeWidth={1.75} />
        </button>
        <div className="recent-heading">
          <strong>
            <History size={15} /> History
          </strong>
          <span>
            {chats.length > 0 && (
              <button
                aria-label="Delete current conversation"
                disabled={busy || !selected || unresolved(last)}
                onClick={() => {
                  storeChats(chatsRef.current.filter((x) => x.id !== selected));
                  newChat();
                }}
              >
                Clear selected
              </button>
            )}
          </span>
        </div>
        <div className="history">
          {chats.length ? (
            [...chats]
              .sort((a, b) => b.updated - a.updated)
              .map((c, index, sorted) => (
                <React.Fragment key={c.id}>
                  {(index === 0 ||
                    historyPeriod(c.updated) !==
                      historyPeriod(sorted[index - 1].updated)) && (
                    <h3 className="history-period">
                      {historyPeriod(c.updated)}
                    </h3>
                  )}
                  <button
                    disabled={busy || uploading}
                    className={`history-item ${selected === c.id ? "current" : ""}`}
                    aria-current={selected === c.id ? "page" : undefined}
                    title={c.title}
                    onClick={() => {
                      const restored = selection(c.turns.at(-1));
                      setMode(restored?.mode ?? "");
                      if (restored?.mode === "model") {
                        setModelKind(restored.kind);
                        setMime("image/png");
                      }
                      history.flush();
                      setSelected(c.id);
                      setSample(false);
                      setMobile(false);
                      setError("");
                      setPrompt("");
                      resetAttachments();
                    }}
                  >
                    {(!collapsed || mobile) && (
                      <HistoryPreview conversation={c} />
                    )}
                    <span>
                      {c.title}
                      <small>
                        {c.turns.length}{" "}
                        {c.turns.length === 1 ? "request" : "requests"}
                        {Number.isFinite(new Date(c.updated).getTime()) && (
                          <> · {new Date(c.updated).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}</>
                        )}
                      </small>
                    </span>
                  </button>
                </React.Fragment>
              ))
          ) : (
            <div className="history-empty">
              <Images size={22} aria-hidden="true" />
              <strong>No conversations yet</strong>
              <span>Your first request will appear here.</span>
            </div>
          )}
        </div>
        <div className="sidebar-bottom">
          <button
            className="profile"
            aria-label="Your workspace"
            data-hint="Workspace settings"
            onClick={() => setShowToken(true)}
          >
            <span className="avatar">
              <Layers size={17} />
            </span>
            <div>
              Your workspace
              <small>Saved in this browser</small>
            </div>
            <Settings2 size={19} strokeWidth={1.75} />
          </button>
        </div>
      </aside>
      {mobile && (
        <button
          className="sidebar-scrim"
          tabIndex={-1}
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main" inert={mobile}>
        <header>
          <div className="row">
            <button
              ref={menu}
              className="icon-button mobile-menu"
              aria-label="Toggle navigation"
              aria-expanded={mobile}
              aria-controls="studio-sidebar"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={18} />
            </button>
            <button
              className="icon-button collapse-control"
              aria-label="Toggle sidebar"
              data-hint={collapsed ? "Show history" : "Collapse sidebar"}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeft size={17} />
            </button>
            <span className="breadcrumb">
              <strong>Frame</strong> <ChevronRight size={13} />
            </span>
            <span>
              {sample ? "Sample conversation" : chat?.title || "Studio"}
            </span>
          </div>
          <div className="studio-session-actions">
            <button
              className="connection"
              data-hint={connection.detail}
              aria-label={"Studio settings · " + connection.label}
              onClick={() => setShowToken(true)}
            >
              <i />
              <span className="status-long">
                {connection.label === "Server configured"
                  ? "Studio settings"
                  : connection.label}
              </span>
              <span className="status-short">
                {sample
                  ? "Sample"
                  : connection.label === "Agent authorization failed"
                    ? "Agent denied"
                    : connection.label === "Server configured"
                      ? "Settings"
                      : "Setup needed"}
              </span>
              <ArrowUpRight size={12} />
            </button>
            {reviewerLogin && (
              <form method="post" action="/logout">
                <button className="reviewer-logout" type="submit">
                  <LogOut size={15} aria-hidden="true" />
                  Log out
                </button>
              </form>
            )}
          </div>
        </header>
        <main>
          {!chat && !sample ? (
            <div className="welcome">
              <div className="intro-studio">
                <div className="intro-copy">
                  <h1>
                    Imagine it. <em>Frame it.</em>
                  </h1>
                  <p>Create an image or refine a reference.</p>
                </div>
                <StudioHero
                  disabled={uploading || busy}
                  onUse={(scene) => {
                    chooseExample(scene);
                    document.getElementById("prompt")?.focus();
                  }}
                />
              </div>
              <div className="welcome-composer">{composer()}</div>
              <div className="gallery-title">
                <h2>Inspiration</h2>
                <span>Example prompts</span>
              </div>
              <div className="inspirations">
                {examples.map((e) => (
                  <button
                    key={e.art}
                    className="prompt-card"
                    data-hint={e.prompt}
                    aria-description={e.prompt}
                    onPointerMove={(event) => {
                      if (
                        event.pointerType !== "mouse" ||
                        !window.matchMedia(
                          "(min-width: 761px) and (prefers-reduced-motion: no-preference)",
                        ).matches
                      )
                        return;
                      const card = event.currentTarget;
                      const rect = card.getBoundingClientRect();
                      const x = (event.clientX - rect.left) / rect.width;
                      const y = (event.clientY - rect.top) / rect.height;
                      card.style.setProperty("--rx", (0.5 - y) * 6 + "deg");
                      card.style.setProperty("--ry", (x - 0.5) * 8 + "deg");
                      card.style.setProperty("--light", x * 100 + "%");
                      card.style.setProperty("--pan", (0.5 - x) * 6 + "%");
                    }}
                    onClick={() => {
                      chooseExample(e);
                      document.getElementById("prompt")?.focus();
                    }}
                  >
                    <img src={"/inspiration/" + e.art + ".jpg"} alt="" />

                    <span className="gallery-caption">
                      {e.kind}
                      <ArrowUpRight size={17} />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="thread" ref={thread}>
              {sample ? (
                <>
                  <div className="sample-banner">
                    <BookOpen size={16} aria-hidden="true" />
                    <strong>Sample conversation</strong>
                    <span>Illustrative artwork. No fal requests or charges.</span>
                  </div>
                  <CreativeBrief prompt="Create a premium perfume campaign. Warm light, a sculptural setting, and a quiet kind of luxury." />
                  <div className="assistant-heading">
                    <span className="brand-icon">
                      <Sparkles size={16} />
                    </span>
                    Frame <small>CREATIVE PARTNER</small>
                  </div>
                  <p className="assistant-text">
                    A warm, minimal direction: amber glass, sunlit sandstone,
                    and plenty of room to breathe.
                  </p>
                  <div className="sample-art">
                    <img
                      src="/inspiration/amber.jpg"
                      alt="Illustrative amber bottle on sandstone"
                    />
                    <InspectImage
                      src="/inspiration/amber.jpg"
                      alt="Illustrative amber bottle on sandstone"
                    />
                  </div>
                  <div className="sample-actions">
                    <Check size={14} /> Example result{" "}
                    <button
                      className="secondary"
                      onClick={() => {
                        setSample(false);
                        chooseExample(examples[0]);
                      }}
                    >
                      Try this prompt <ArrowUpRight size={14} />
                    </button>
                  </div>
                  <p className="assistant-text">
                    To refine a generated image, choose Refine this image and
                    describe a change, such as softer light on the bottle.
                  </p>
                </>
              ) : (
                chat?.turns.map((t, index) => (
                  <React.Fragment key={t.id}>
                    <CreativeBrief
                      prompt={t.prompt}
                      number={index + 1}
                      onReuse={() => reuseBrief(t)}
                      reuseDisabledReason={reuseBlockedReason}
                    >
                      <ReferenceAttachments references={t.references} />
                    </CreativeBrief>
                    <div className="assistant-heading">
                      <span className="brand-icon">
                        <Sparkles size={16} />
                      </span>
                      Frame{" "}
                      <small>
                        {t.mode === "model"
                          ? "FAL MODEL API"
                          : selection(t)?.mode === "agent"
                            ? "FAL AGENT SDK"
                            : "SAVED REQUEST"}
                      </small>
                    </div>
                    {t.mode === "model" ? (
                      <>
                        <p className="assistant-text">
                          Model API ·{" "}
                          {t.modelTask?.model ||
                            (isModelKind(t.modelKind)
                              ? MODEL_IDS[t.modelKind]
                              : "Saved task")}
                          {retiredModelTurn(t) && " · Archived video fallback"}
                        </p>
                        <small className="diagnostic">
                          Usage and settled cost unavailable
                        </small>
                        {t.modelTask ? (
                          <>
                            <div
                              className="status model-status"
                              data-stage={t === observedTurn && modelStage}
                              role="status"
                              data-live={t === observedTurn && modelRunning}
                            >
                              <span
                                className={
                                  t === observedTurn && modelRunning
                                    ? "pulse"
                                    : ""
                                }
                              />
                              {t === observedTurn && modelStage && <Exposure />}
                              {t.modelTask.error
                                ? "Queue completed · result unavailable or failed"
                                : t.modelTask.status.replaceAll("_", " ")}
                              {t.modelTask.queuePosition !== undefined
                                ? ` · queue position ${t.modelTask.queuePosition}`
                                : ""}
                            </div>
                            {t.modelTask.logs.length > 0 && (
                              <details className="result-context">
                                <summary>Provider progress</summary>
                                {t.modelTask.logs.map((log, i) => (
                                  <p key={i}>{log}</p>
                                ))}
                              </details>
                            )}
                            <ArtifactCards
                              metricTurn={{ id: t.id, mode: t.mode }}
                              artifacts={t.modelTask.artifacts}
                              prompt={t.prompt}
                              onUseReference={reuseGenerated(index + 1)}
                              reuseDisabledReason={
                                busy || uploading || unresolved(last)
                                  ? "Finish or recover the current task first."
                                  : refs.length >= 4
                                    ? "Remove a reference before adding another."
                                    : undefined
                              }
                            />
                            {t.modelTask.error && (
                              <div className="error" role="alert">
                                Model API result error (
                                {t.modelTask.error.status}):{" "}
                                {t.modelTask.error.message}
                              </div>
                            )}
                            {readDiagnostic(t.modelTask.error?.diagnostic) && (
                              <p className="diagnostic">
                                {diagnosticLabel(
                                  readDiagnostic(
                                    t.modelTask.error?.diagnostic,
                                  )!,
                                )}
                              </p>
                            )}
                            {!retiredModelTurn(t) && (
                              <button
                                className="secondary"
                                disabled={busy}
                                onClick={() => void refresh(t, true)}
                              >
                                Refresh media links / Model API result
                              </button>
                            )}
                            <p className="composer-hint">
                              Result URLs can expire. Refreshing cannot
                              guarantee renewed links. Request ID:{" "}
                              {t.modelTask.id}
                            </p>
                          </>
                        ) : (
                          !t.blocked &&
                          !t.modelSubmissionRejected && (
                            <div className="assistant-text">
                              {retiredModelTurn(t)
                                ? "This saved video model is outside the current allowlist."
                                : busy
                                  ? "Submitting to the Model API queue…"
                                  : "No request ID received. Recover the saved submission receipt without sending another generation."}
                            </div>
                          )
                        )}
                      </>
                    ) : t.snapshot ? (
                      <>
                        <AgentOutput
                          metricTurn={{ id: t.id, mode: t.mode }}
                          snapshot={t.snapshot}
                          observing={t === observedTurn}
                          prompt={t.prompt}
                          onUseReference={reuseGenerated(index + 1)}
                          reuseDisabledReason={
                            refs.length >= 4
                              ? "Use up to 4 references. Remove one before reusing another result."
                              : busy || uploading || waiting || unresolved(last)
                                ? "Finish or recover the current task before adding a generated reference."
                                : undefined
                          }
                          onRefresh={() => void refresh(t, true)}
                          disabled={busy}
                          agentAllowed={agentAnswerAllowed}
                          inputDisabled={
                            busy ||
                            !!t.savedAnswer ||
                            terminal(t.snapshot) ||
                            !!t.snapshot.fal.pending_submission
                          }
                          saved={savedAnswer(t)}
                          onAnswer={(request, value) =>
                            void guarded(() => answer(t, request, value))
                          }
                        />
                        {!agentAnswerAllowed &&
                          (t.snapshot.pending.length > 0 || t.savedAnswer) && (
                            <p className="composer-hint">
                              Agent answers are unavailable under the current
                              execution policy. You can still refresh the task.
                            </p>
                          )}
                        <p className="diagnostic">{usageLabel(t.snapshot)}</p>
                        {t.snapshot.fal.pending_submission && (
                          <div className="error">
                            Your answer was saved but execution could not
                            resume.
                            {savedAnswer(t)
                              ? " Replay the saved answer below using its original key."
                              : " The original answer is not available on this device. Refresh the task; do not create a replacement decision or generation."}
                          </div>
                        )}
                      </>
                    ) : t.acceptedId ? (
                      <p className="status">
                        Accepted · Refresh the existing response to recover it.
                      </p>
                    ) : (
                      !t.error && (
                        <div className="status" role="status">
                          <span className={busy ? "pulse" : ""} />
                          {busy
                            ? "Submitting your idea…"
                            : "Submission outcome is unknown. Check existing work before retrying with the original key."}
                        </div>
                      )
                    )}
                    {t === observedTurn && observationPaused(t) && (
                      <ObservationTime />
                    )}
                    {t === last && (
                      <div role="status" className="observation-notice">
                        {!busy && !cancelling && observationPaused(t) && (
                          <p className="composer-hint">
                            Frame is not currently checking this task. It may
                            still be running. Use the recovery control below to
                            check the existing task.
                          </p>
                        )}
                      </div>
                    )}
                    {t.error && (
                      <div className="error" role="alert">
                        {t.error}
                      </div>
                    )}
                    {readDiagnostic(t.diagnostic) && (
                      <p className="diagnostic">
                        {diagnosticLabel(readDiagnostic(t.diagnostic)!)}
                      </p>
                    )}
                    {t.cancelRequested && (
                      <p className="assistant-text" role="status">
                        {t.snapshot?.status === "cancelled"
                          ? "Cancellation completed."
                          : t.mode === "model" &&
                              t.modelTask?.status === "COMPLETED"
                            ? "The model queue reached a terminal state after cancellation was requested; inspect its result or error below."
                            : terminal(t.snapshot)
                              ? "The task finished before cancellation was confirmed."
                              : t.mode === "model"
                                ? "Cancellation requested. This SDK cannot confirm completion; the task may still run."
                                : "Cancellation requested; waiting for fal to confirm. The task may still be running."}{" "}
                        Already completed work may be charged.
                      </p>
                    )}
                    {t.savedAnswer && (
                      <p className="assistant-text">
                        {answerSummary(t)} Its original body and key will be
                        replayed without changing the decision.
                      </p>
                    )}
                    {modelCorrection(t) && (
                      <button
                        className="secondary"
                        disabled={
                          busy ||
                          uploading ||
                          unresolved(last) ||
                          !!prompt ||
                          !!refs.length
                        }
                        title="Clear any current draft to load this request for editing."
                        onClick={() => editRejectedModelRequest(t)}
                      >
                        Edit rejected request
                      </button>
                    )}
                    {!busy && recoveryAction(t, agentAnswerAllowed) && (
                      <button
                        className="secondary"
                        onClick={() => void guarded(() => recover(t))}
                      >
                        <RotateCcw size={14} />
                        {
                          {
                            retry:
                              t.mode === "model"
                                ? "Recover saved Model API submission"
                                : "Retry saved Agent request",
                            answer: "Replay saved answer",
                            refresh: "Refresh task state",
                            resume: "Resume existing task",
                          }[recoveryAction(t, agentAnswerAllowed)!]
                        }
                      </button>
                    )}
                    {(((t.snapshot || t.acceptedId) && !terminal(t.snapshot)) ||
                      (t.mode === "model" &&
                        !retiredModelTurn(t) &&
                        t.modelTask &&
                        t.modelTask.status !== "COMPLETED")) && (
                      <button
                        className="secondary"
                        disabled={cancelling}
                        onClick={() => void stop(t)}
                      >
                        {cancelling
                          ? "Requesting cancellation…"
                          : "Cancel task"}
                      </button>
                    )}
                  </React.Fragment>
                ))
              )}
            </div>
          )}
        </main>
        {(chat || sample) && (
          <div className="bottom-composer">{composer()}</div>
        )}
      </div>
      {showToken && (
        <ConnectionDialog
          detail={connection.detail}
          protectedApi={protectedApi}
          reviewerLogin={reviewerLogin}
          token={token}
          onToken={(value) => {
            if (value !== token) {
              uploads.reset();
              setReadyImages((list) =>
                list.filter((r) => r.source !== "upload"),
              );
              setReferenceNotice("");
            }
            setToken(value);
          }}
          onClose={() => setShowToken(false)}
          onSave={() => {
            if (saveSessionValue("frame.token", token)) setShowToken(false);
            else
              setError(
                "Session storage is unavailable. The workspace token works in memory for this page only and will be lost on reload.",
              );
          }}
        />
      )}
    </div>
  );
  function composer() {
    return (
      <>
        <PromptComposer
          modeControls={
            <div className="generation-mode">
              <Picker
                label="Generation mode"
                value={mode}
                disabled={busy || uploading || waiting}
                onChoose={(value) => {
                  if (value !== "agent" && value !== "model") return;
                  setMode(value);
                  setError("");
                  setUrlOpen(false);
                }}
              />
              {mode === "model" && (
                <Picker
                  models
                  label="Model API model"
                  value={modelKind}
                  disabled={busy || uploading}
                  onChoose={(value) => {
                    if (!isModelKind(value)) return;
                    setModelKind(value);
                    setUrlOpen(false);
                    setMime("image/png");
                  }}
                />
              )}
            </div>
          }
          policyNote={
            <small>
              {refs.length > 0 && referenceCount(refs) + " · "}
              {blockedMode
                ? "Execution blocked by workspace policy. Check with the workspace owner."
                : !mode
                  ? "Previous mode unclear. Choose a mode before sending."
                  : mode === "model"
                    ? "One image per request. May use credits."
                    : "Agent may use credits and try models outside the six approved."}
            </small>
          }
          modelLabel={mode === "model" ? MODEL_IDS[modelKind] : undefined}
          modelEditing={modelEditing}
          prompt={prompt}
          onPrompt={setPrompt}
          modeUnknown={!mode}
          onSubmit={() => void guarded(submit)}
          waiting={waiting}
          busy={busy}
          uploading={uploading}
          cancelling={cancelling}
          references={refs}
          refining={refining}
          onExitRefinement={() => {
            resetAttachments();
            setError("");
            document.getElementById("prompt")?.focus();
          }}
          onImageReady={(ref, ready) => {
            if (!uploads.references.includes(ref)) return;
            if (!ready) uploads.invalidate(ref);
            setReadyImages((current) =>
              ready
                ? [...current.filter((r) => r !== ref), ref]
                : current.filter((r) => r !== ref),
            );
          }}
          notice={referenceNotice}
          error={error}
          onRemove={(index) => {
            setReadyImages((current) =>
              current.filter((item) => item !== refs[index]),
            );
            uploads.remove(refs[index]);
            setReferenceNotice("");
          }}
          onUpload={(f) => void upload(f)}
          fileInput={file}
          canSend={
            !blockedMode &&
            !!mode &&
            !!prompt.trim() &&
            !referencesBlocked(refs, readyImages) &&
            !editBlocked() &&
            !waiting &&
            !uploading &&
            !unresolved(last)
          }
          canCancel={
            !cancelling &&
            ((!!(last?.snapshot || last?.acceptedId) &&
              !terminal(last?.snapshot)) ||
              (!!last?.modelTask &&
                !retiredModelTurn(last) &&
                last.modelTask.status !== "COMPLETED"))
          }
          onCancel={() => void stop()}
          urlOpen={urlOpen}
          onToggleUrl={() => setUrlOpen(!urlOpen)}
          url={url}
          onUrl={setUrl}
          mime={mime}
          onMime={setMime}
          onAttachUrl={() => {
            if (busyRef.current || uploading) return;
            if (!safe(url) || !url.startsWith("https://")) {
              setError("Use a publicly accessible HTTPS media URL.");
              return;
            }
            if (attachReference({ url, mime, source: "url" })) {
              setUrl("");
              setUrlOpen(false);
              return true;
            }
          }}
        />
      </>
    );
  }
}

createRoot(document.getElementById("root")!).render(<App />);
