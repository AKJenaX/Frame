import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  Plus,
  Sparkles,
  MessageSquare,
  Check,
  RotateCcw,
  Menu,
  Lock,
  ChevronRight,
} from "lucide-react";
import type { AgentInputRequest, AgentAnswer } from "@fal-ai/client";
import type { Conversation, Turn, Snapshot, Reference } from "./types";
import {
  STORE,
  active,
  terminal,
  unresolved,
  requestBody,
  savedAnswer,
  answerSummary,
  recoveryAction,
  retiredModelTurn,
  reconcileSnapshot,
  restoreHistory,
} from "./recovery";
import type { UseReference } from "./MediaResults";
import { AgentOutput } from "./AgentOutput";
import { ArtifactCards } from "./MediaResults";
import {
  MODEL_IDS,
  isModelKind,
  isEditingModel,
  modelRequestBody,
  modelSubmission,
  taskPath,
} from "./model";
import type { ModelKind, ModelTask } from "./model";
import { useConversationScroll } from "./useConversationScroll";
import { ReferenceAttachments } from "./ReferenceAttachments";
import {
  addReference,
  editReady,
  supportedReferenceMime,
  removeReference,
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
import { StudioArt } from "./StudioArt";
import { StudioHero } from "./StudioHero";
import { PromptComposer } from "./PromptComposer";
import { ConnectionDialog } from "./ConnectionDialog";
import { sessionValue, saveSessionValue } from "./storage";
import { readDiagnostic, diagnosticLabel } from "./diagnostics";
import "./styles.css";

const refinementExample =
  "Edit the attached image. Keep the subject and framing, soften the shadows and add warm golden-hour light.";
const examples = [
  {
    kind: "PRODUCT PHOTOGRAPHY",
    title: "Make the everyday extraordinary.",
    prompt:
      "Generate a premium editorial product photo of an amber perfume bottle on a sculptural sandstone plinth, warm afternoon light, peach background, no text.",
    art: "bottle",
    label: "Create a product shot",
  },
  {
    kind: "IMAGINED WORLDS",
    title: "Somewhere you haven’t been. Yet.",
    prompt:
      "Generate a cinematic still of a tiny modern house on a green hill beside a pink lake, soft lilac sky, surreal editorial landscape, wide composition.",
    art: "landscape",
    label: "Build a new world",
  },
  {
    kind: "IMAGE REFINEMENT",
    title: "Same scene, softer light.",
    refine: true,
    prompt: refinementExample,
    art: "orb",
    label: "Start with a reference",
  },
];
function readHistory(): Conversation[] {
  try {
    return restoreHistory(localStorage.getItem(STORE), (key) => {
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
  ) {
    super(message);
  }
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

function App() {
  const [chats, setChats] = useState<Conversation[]>(readHistory),
    [selected, setSelected] = useState<string | null>(null),
    [prompt, setPrompt] = useState(""),
    [starter, setStarter] = useState<(typeof examples)[number]>(),
    [refining, setRefining] = useState(false),
    [readyImages, setReadyImages] = useState<Reference[]>([]),
    [refs, setRefs] = useState<Reference[]>([]),
    [busy, setBusy] = useState(false),
    [uploading, setUploading] = useState(false),
    [referenceNotice, setReferenceNotice] = useState(""),
    [error, setError] = useState(""),
    [configured, setConfigured] = useState(false),
    [authorizationFailed, setAuthorizationFailed] = useState(false),
    [protectedApi, setProtectedApi] = useState(false),
    [token, setToken] = useState(() => sessionValue("frame.token")),
    [showToken, setShowToken] = useState(false),
    [sample, setSample] = useState(false),
    [mobile, setMobile] = useState(false),
    [urlOpen, setUrlOpen] = useState(false),
    [url, setUrl] = useState(""),
    [mime, setMime] = useState<Reference["mime"]>("image/png");
  const file = useRef<HTMLInputElement>(null),
    stream = useRef<AbortController | null>(null),
    chatsRef = useRef(chats),
    busyRef = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const [mode, setMode] = useState<"agent" | "model">("agent");
  const [modelKind, setModelKind] = useState<ModelKind>("image");
  const modelEditing = mode === "model" && isEditingModel(modelKind);
  const textToImage = mode === "model" && !modelEditing;
  function resetAttachments() {
    setStarter(undefined);
    setRefining(false);
    setReadyImages([]);
    setRefs([]);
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
    if (!refining && !modelEditing) return;
    const timers = refs.map((ref) => {
      const delay = Date.parse(ref.url_expires_at || "") - Date.now();
      if (delay > 0 && delay <= 2147483647)
        return window.setTimeout(() => checkExpiry((n) => n + 1), delay + 1);
    });
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [refs, refining, modelEditing]);
  function editBlocked() {
    return (refining || modelEditing) && !editReady(refs, readyImages);
  }
  const chat = chats.find((c) => c.id === selected),
    last = chat?.turns.at(-1),
    waiting =
      !!last?.snapshot?.pending.length ||
      !!last?.snapshot?.fal.pending_submission ||
      !!last?.savedAnswer;
  function storeChats(next: Conversation[], required = false) {
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      if (required)
        throw new Error(
          "Unable to save the original command. Nothing was submitted. Free browser storage before trying again.",
        );
      setError(
        "Browser storage is unavailable or full. The latest task state is only in memory; keep this page open and preserve its response ID.",
      );
    }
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
    busyRef.current = false;
    setBusy(false);
  }
  useEffect(() => {
    loadHealth()
      .then((d) => {
        setConfigured(d.configured);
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
    storeChats(
      chatsRef.current.map((c) =>
        c.id === cid
          ? {
              ...c,
              updated: Date.now(),
              turns: c.turns.map((t) => {
                if (t.id !== tid) return t;
                const { snapshot, ...rest } = patch;
                if (Object.hasOwn(rest, "error") && rest.error === undefined)
                  rest.diagnostic = undefined;
                const next = snapshot
                  ? reconcileSnapshot(t, snapshot, rejectionStatus)
                  : t;
                if (snapshot && next === t) return { ...t, ...rest }; // Preserve newer state, but retain cancellation acknowledgement.
                return { ...next, ...rest };
              }),
            }
          : c,
      ),
      required,
    );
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
      if (isAgentAuthorizationFailure(r.status, d))
        setAuthorizationFailed(true);
      throw new ApiError(
        d.error || "Request failed.",
        r.status,
        d.responseId,
        readDiagnostic(d.diagnostic),
      );
    }
    return r;
  }
  async function observe(cid: string, tid: string, id: string) {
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
      update(cid, t.id, { modelTask, error: undefined });
      return;
    }
    if (!t.snapshot) return;
    const s: Snapshot = await (
      await api(
        `/responses/${encodeURIComponent(t.snapshot.id)}${media ? "?refreshMedia=1" : ""}`,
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
      await readSnapshot(chat.id, t, media);
    } catch (e) {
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
    try {
      if (recover && turn.snapshot) {
        if (active(turn.snapshot))
          await observe(cid, turn.id, turn.snapshot.id);
        else await readSnapshot(cid, turn); // Never observe a saved-answer stopped state in a loop.
        return;
      }
      const body = requestBody(turn);
      update(cid, turn.id, { requestBody: body }, true);
      const response: Snapshot = await (await api("/responses", body)).json();
      update(cid, turn.id, { snapshot: response });
      if (active(response)) await observe(cid, turn.id, response.id);
    } catch (e) {
      const message = (e as Error).message;
      update(cid, turn.id, failurePatch(e));
      if (e instanceof ApiError && e.responseId && !turn.snapshot) {
        try {
          const s: Snapshot = await (
            await api(`/responses/${encodeURIComponent(e.responseId)}`)
          ).json();
          update(cid, turn.id, { snapshot: s, error: message });
        } catch {
          /* Original body and key remain available for exact replay. */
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
        modelTask = await (await api(submission.path, submission.body)).json();
        update(cid, turn.id, { modelTask, error: undefined });
      }
      const deadline = Date.now() + 15 * 60 * 1000;
      while (modelTask && modelTask.status !== "COMPLETED") {
        if (Date.now() > deadline)
          throw new Error(
            "Stopped observing after 15 minutes. The Model API job may still run. Resume its existing ID; no new submission is needed.",
          );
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
        modelTask = latest;
        update(cid, turn.id, { modelTask, error: undefined });
        if (modelTask.status !== "COMPLETED")
          await new Promise<void>((resolve) => setTimeout(resolve, 2000));
      }
    } catch (e) {
      update(cid, turn.id, failurePatch(e));
    } finally {
      controller.abort();
      if (stream.current === controller) stream.current = null;
      endWork();
    }
  }
  function submit() {
    if (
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
    const unavailable = refs.find((reference) => referenceIssue(reference));
    if (unavailable) {
      setError(
        `${referenceLabel(unavailable)}: ${referenceIssue(unavailable)} Remove or refresh this reference before submitting.`,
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
    void run(cid, turn);
  }
  async function answer(
    t: Turn,
    request?: AgentInputRequest,
    value?: AgentAnswer,
  ) {
    if (!chat || !t.snapshot || !beginWork()) return;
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
      update(chat.id, t.id, failurePatch(e));
      if (e instanceof ApiError && [400, 409, 410, 422].includes(e.status)) {
        try {
          await readSnapshot(chat.id, t, false, e.status);
          setError(
            "The input changed or was rejected. The latest task state is shown; review its current question before answering.",
          );
        } catch {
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
        update(chat.id, t.id, {
          error: `Cancellation could not be confirmed: ${(e as Error).message}`,
        });
      } finally {
        setCancelling(false);
      }
      return;
    }
    if (!chat || !t?.snapshot || terminal(t.snapshot) || cancelling) return;
    setCancelling(true);
    try {
      const s: Snapshot = await (
        await api(`/responses/${t.snapshot.id}/cancel`, {})
      ).json();
      update(chat.id, t.id, {
        snapshot: s,
        cancelRequested: true,
        error: undefined,
      });
      if (!busyRef.current && active(s))
        void run(chat.id, { ...t, snapshot: s, cancelRequested: true }, true);
    } catch (e) {
      update(chat.id, t.id, {
        error: `Cancellation could not be confirmed: ${(e as Error).message} Refresh the task before retrying cancellation.`,
      });
    } finally {
      setCancelling(false);
    }
  }
  function recover(t: Turn) {
    if (t.mode === "model" && !t.modelTask) {
      if (chat) void runModel(chat.id, t);
      return;
    }
    switch (recoveryAction(t)) {
      case "answer":
        void answer(t);
        break;
      case "refresh":
        void refresh(t);
        break;
      default:
        if (chat) void run(chat.id, t, true);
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
      setRefs(addReference(refs, reference));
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
  const reuseGenerated: UseReference = (media, name) => {
    if (busyRef.current || uploading || waiting || unresolved(last)) return;
    try {
      if (attachReference(generatedReference(media, name)))
        document.getElementById("prompt")?.focus();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  async function upload(f: File) {
    if (textToImage || busyRef.current || uploading) return;
    if (
      modelEditing &&
      (!supportedReferenceMime(f.type) || !f.type.startsWith("image/"))
    ) {
      setError("Image editing accepts JPEG, PNG or WebP references.");
      return;
    }
    setError("");
    if (refs.length >= 4) {
      setError("Use up to 4 references per request.");
      return;
    }
    if (!f.size || f.size > 10 * 1024 * 1024) {
      setError("Choose a nonempty file up to 10 MB.");
      return;
    }
    setReferenceNotice("");
    setUploading(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.onerror = reject;
        reader.readAsDataURL(f);
      });
      const ref = await (
        await api("/upload", { name: f.name, mime: f.type, data })
      ).json();
      setRefs(addReference(refs, { ...ref, name: f.name, source: "upload" }));
      setReferenceNotice(
        "File uploaded to fal storage. Send starts the creative request.",
      );
    } catch (e) {
      setError(
        "Upload failed. " +
          (e instanceof Error
            ? e.message
            : "Could not read the file. Choose it again."),
      );
    } finally {
      setUploading(false);
    }
  }
  function newChat() {
    if (busyRef.current || uploading) return;
    setSelected(null);
    setSample(false);
    setPrompt("");
    resetAttachments();
    setError("");
    setMobile(false);
  }
  const connection = connectionStatus(configured, authorizationFailed, sample);
  return (
    <div className="app">
      <aside
        id="studio-sidebar"
        aria-label="Workspace navigation"
        className={mobile ? "sidebar open" : "sidebar"}
      >
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            newChat();
          }}
        >
          <span className="brand-icon">
            <Sparkles size={19} />
          </span>
          frame<span className="brand-dot">.</span>
        </a>
        <button
          className="new-button"
          onClick={newChat}
          disabled={busy || uploading}
        >
          <Plus size={17} /> New creation <span>↗</span>
        </button>
        <div className="nav-caption">WORKSPACE</div>
        <button
          className="nav-item selected"
          onClick={() => {
            setMobile(false);
          }}
        >
          <MessageSquare size={17} /> Conversations <span>{chats.length}</span>
        </button>
        <div className="recent-heading">
          RECENT{" "}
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
              .map((c) => (
                <button
                  disabled={busy || uploading}
                  className={`history-item ${selected === c.id ? "current" : ""}`}
                  aria-current={selected === c.id ? "page" : undefined}
                  title={c.title}
                  key={c.id}
                  onClick={() => {
                    setSelected(c.id);
                    setSample(false);
                    setMobile(false);
                    setError("");
                    setPrompt("");
                    resetAttachments();
                  }}
                >
                  <MessageSquare size={14} />
                  <span>
                    {c.title}
                    <small>
                      {c.turns.length}{" "}
                      {c.turns.length === 1 ? "request" : "requests"}
                    </small>
                  </span>
                </button>
              ))
          ) : (
            <p className="history-empty">
              A little space for your next big idea.
              <br />
              Your conversations will live here.
            </p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="workspace-note">
            <span className="tiny-star">✳</span>
            <div>
              A little space. Endless possibility.
              <p>Image studio powered by fal</p>
            </div>
          </div>
          <button className="profile" onClick={() => setShowToken(true)}>
            <span className="avatar">Y</span>
            <div>
              Your workspace
              <small>Local history · saved in this browser</small>
            </div>
            <Lock size={14} />
          </button>
        </div>
      </aside>
      {mobile && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main">
        <header>
          <div className="row">
            <button
              className="icon-button mobile-menu"
              aria-label="Toggle navigation"
              aria-expanded={mobile}
              aria-controls="studio-sidebar"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={18} />
            </button>
            <span className="breadcrumb">
              Workspace <ChevronRight size={13} />
            </span>
            <span>
              {sample ? "Sample conversation" : chat?.title || "New creation"}
            </span>
          </div>
          <button
            className="connection"
            title={connection.detail}
            onClick={() => setShowToken(true)}
          >
            <i />
            {connection.label}
            <ArrowUpRight size={12} />
          </button>
        </header>
        <main>
          {!chat && !sample ? (
            <div className="welcome">
              <div className="hero-grid">
                <div className="hero-copy">
                  <div className="eyebrow">
                    <span /> CONVERSATIONAL AI IMAGE STUDIO
                  </div>
                  <h1>
                    Create images.
                    <br />
                    <em>Refine by chat.</em>
                  </h1>
                  <p className="intro">
                    Describe an idea or bring a reference. Tell Frame what to
                    change and what to keep.
                  </p>
                </div>
                <StudioHero />
              </div>
              <div className="welcome-composer">{composer()}</div>
              <button
                className="sample-link"
                onClick={() => {
                  setSample(true);
                  setError("");
                }}
              >
                Explore an illustrative sample · No credits needed{" "}
                <ArrowUpRight size={14} />
              </button>
              <div className="inspiration-heading">
                <span>Start with a direction</span>
                <span>EXAMPLE PROMPTS</span>
              </div>
              <div className="inspirations">
                {examples.map((e) => (
                  <button
                    key={e.art}
                    className="inspiration"
                    onClick={() => {
                      chooseExample(e);
                      document.getElementById("prompt")?.focus();
                    }}
                  >
                    <div className="starter-art">
                      <StudioArt type={e.art} />
                    </div>
                    <div className="card-copy">
                      <small>{e.kind}</small>
                      <h2>{e.title}</h2>
                      <span>
                        {e.label}
                        <ArrowUpRight size={15} />
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="thread" ref={thread}>
              {sample ? (
                <>
                  <div className="sample-banner">
                    SAMPLE CONVERSATION · Illustrative artwork, no API calls or
                    charges.
                  </div>
                  <div className="user-message">
                    Create a premium perfume campaign. Warm light, a sculptural
                    setting, and a quiet kind of luxury.
                  </div>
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
                    <StudioArt type="bottle" />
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
                chat?.turns.map((t) => (
                  <React.Fragment key={t.id}>
                    <div className="user-message">
                      {t.prompt}
                      <ReferenceAttachments references={t.references} />
                    </div>
                    <div className="assistant-heading">
                      <span className="brand-icon">
                        <Sparkles size={16} />
                      </span>
                      Frame{" "}
                      <small>
                        {t.mode === "model" ? "FAL MODEL API" : "FAL AGENT SDK"}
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
                        {t.modelTask ? (
                          <>
                            <div className="status" role="status">
                              <span
                                className={
                                  t.modelTask.status !== "COMPLETED"
                                    ? "pulse"
                                    : ""
                                }
                              />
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
                              artifacts={t.modelTask.artifacts}
                              prompt={t.prompt}
                              onUseReference={reuseGenerated}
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
                                onClick={() => void refresh(t)}
                              >
                                Refresh media links / Model API result
                              </button>
                            )}
                            <p className="composer-hint">
                              Result URLs can expire; refreshing cannot
                              guarantee renewed links. Request ID:{" "}
                              {t.modelTask.id}
                            </p>
                          </>
                        ) : (
                          <div className="assistant-text">
                            {retiredModelTurn(t)
                              ? "This saved video model is outside the current allowlist."
                              : busy
                                ? "Submitting to the Model API queue…"
                                : "No request ID received. Recover the saved submission receipt without sending another generation."}
                          </div>
                        )}
                      </>
                    ) : t.snapshot ? (
                      <>
                        <AgentOutput
                          snapshot={t.snapshot}
                          prompt={t.prompt}
                          onUseReference={reuseGenerated}
                          reuseDisabledReason={
                            refs.length >= 4
                              ? "Use up to 4 references. Remove one before reusing another result."
                              : busy || uploading || waiting || unresolved(last)
                                ? "Finish or recover the current task before adding a generated reference."
                                : undefined
                          }
                          onRefresh={() => void refresh(t, true)}
                          disabled={busy}
                          inputDisabled={
                            busy ||
                            !!t.savedAnswer ||
                            terminal(t.snapshot) ||
                            !!t.snapshot.fal.pending_submission
                          }
                          saved={savedAnswer(t)}
                          onAnswer={(request, value) =>
                            void answer(t, request, value)
                          }
                        />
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
                    ) : (
                      !t.error && (
                        <div className="status" role="status">
                          <span className={busy ? "pulse" : ""} />
                          {busy
                            ? "Submitting your idea…"
                            : "Submission outcome is unknown. Retry the saved request with its original key to recover it safely."}
                        </div>
                      )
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
                    {!busy && recoveryAction(t) && (
                      <button className="secondary" onClick={() => recover(t)}>
                        <RotateCcw size={14} />
                        {
                          {
                            retry:
                              t.mode === "model"
                                ? "Recover saved Model API submission"
                                : "Retry saved request",
                            answer: "Replay saved answer",
                            refresh: "Refresh task state",
                            resume: "Resume existing task",
                          }[recoveryAction(t)!]
                        }
                      </button>
                    )}
                    {((t.snapshot && !terminal(t.snapshot)) ||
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
        <footer>
          <span>Made for the ideas you can’t stop thinking about.</span>
          <span>✳ &nbsp; A creative space, powered by fal</span>
        </footer>
      </div>
      {showToken && (
        <ConnectionDialog
          detail={connection.detail}
          protectedApi={protectedApi}
          token={token}
          onToken={setToken}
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
        <div className="generation-mode">
          <label>
            Generation mode{" "}
            <select
              aria-label="Generation mode"
              value={mode}
              disabled={busy || uploading || waiting}
              onChange={(e) => {
                setMode(e.target.value as "agent" | "model");
                setError("");
                setUrlOpen(false);
              }}
            >
              <option value="agent">fal Agent SDK</option>
              <option value="model">fal Model APIs (explicit fallback)</option>
            </select>
          </label>
          {mode === "model" && (
            <label>
              Model{" "}
              <select
                aria-label="Model API model"
                value={modelKind}
                disabled={busy || uploading}
                onChange={(e) => {
                  if (!isModelKind(e.target.value)) return;
                  setModelKind(e.target.value);
                  setUrlOpen(false);
                  setMime("image/png");
                }}
              >
                {([false, true] as const).map((editing) => (
                  <optgroup
                    key={String(editing)}
                    label={editing ? "Image editing" : "Text-to-image"}
                  >
                    {(Object.keys(MODEL_IDS) as ModelKind[])
                      .filter((kind) => isEditingModel(kind) === editing)
                      .map((kind) => (
                        <option key={kind} value={kind}>
                          {MODEL_IDS[kind]}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
          <small>
            {mode === "model"
              ? "Independent image requests may use credits."
              : "The Agent selects models. Requests may use credits."}
          </small>
        </div>
        <PromptComposer
          modelLabel={mode === "model" ? MODEL_IDS[modelKind] : undefined}
          modelEditing={modelEditing}
          prompt={prompt}
          onPrompt={setPrompt}
          onSubmit={submit}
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
          onImageReady={(ref, ready) =>
            setReadyImages((current) => {
              const remaining = current.filter((item) => item !== ref);
              return ready ? [...remaining, ref] : remaining;
            })
          }
          notice={referenceNotice}
          error={error}
          onRemove={(index) => {
            setReadyImages((current) =>
              current.filter((item) => item !== refs[index]),
            );
            setRefs((current) => removeReference(current, index));
            setReferenceNotice("");
          }}
          onUpload={(f) => void upload(f)}
          fileInput={file}
          canSend={
            !!prompt.trim() &&
            !editBlocked() &&
            !waiting &&
            !uploading &&
            !unresolved(last)
          }
          canCancel={
            !cancelling &&
            ((!!last?.snapshot && !terminal(last.snapshot)) ||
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
            }
          }}
        />
      </>
    );
  }
}

createRoot(document.getElementById("root")!).render(<App />);
