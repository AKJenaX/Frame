import { STORE, active } from "./recovery";
import type { Conversation, Turn } from "./types";

// One pending immutable history reference, one bounded timer. The serialized
// checkpoint also prevents a delayed flush overwriting another tab's changes.
export function historyWriter(
  storage: Pick<Storage, "getItem" | "setItem">,
  warn: (message: string) => void,
) {
  let last: string | null = null;
  try {
    last = storage.getItem(STORE);
  } catch {
    /* Read-only session, checked again on save. */
  }
  let pending: Conversation[] | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const counts = { serializations: 0, writes: 0 };
  const current = () => storage.getItem(STORE) === last;
  function flush(required = false) {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    try {
      if (!current()) {
        warn(
          "History changed in another tab. Keep this page open and check the original tab before continuing.",
        );
        if (required)
          throw new Error("History changed. Nothing was submitted.");
        return;
      }
      counts.serializations++;
      const value = JSON.stringify(pending);
      if (last !== value) {
        storage.setItem(STORE, value);
        counts.writes++;
        last = value;
      }
      pending = undefined;
    } catch {
      if (required)
        throw new Error(
          "Unable to save the original command. Nothing was submitted. Check browser storage and other tabs.",
        );
      warn(
        "Browser storage is unavailable or full. The latest task state is only in memory. Keep this page open and preserve its response ID.",
      );
    }
  }
  function save(next: Conversation[], immediate = true, required = false) {
    const prior = pending;
    pending = next;
    if (immediate || required) {
      try {
        flush(required);
      } catch (e) {
        pending = prior;
        throw e;
      }
    } else timer ??= setTimeout(() => flush(), 250);
  }
  function listen(page: Window, doc: Document) {
    const hide = () => flush();
    const visibility = () => {
      if (doc.visibilityState === "hidden") hide();
    };
    page.addEventListener("pagehide", hide);
    doc.addEventListener("visibilitychange", visibility);
    return () => {
      page.removeEventListener("pagehide", hide);
      doc.removeEventListener("visibilitychange", visibility);
      hide();
    };
  }
  return {
    save,
    flush,
    current,
    dirty: () => !!pending,
    listen,
    read: () => last,
    counts: () => ({ ...counts }),
  };
}

// Only defer normal progress. The first snapshot/task, new identity, questions,
// answers, recovery, cancellation, errors and terminal transitions are checkpoints.
export function progressOnly(old: Turn, next: Turn) {
  if (
    old.id !== next.id ||
    old.key !== next.key ||
    old.mode !== next.mode ||
    old.modelKind !== next.modelKind ||
    old.modelSubmissionStarted !== next.modelSubmissionStarted ||
    old.modelSubmissionRejected !== next.modelSubmissionRejected ||
    old.acceptedId !== next.acceptedId ||
    old.requestBody !== next.requestBody ||
    old.error !== next.error ||
    next.error ||
    next.cancelRequested ||
    old.savedAnswer !== next.savedAnswer
  )
    return false;
  if (next.modelTask && old.modelTask)
    return (
      old.modelTask.id === next.modelTask.id &&
      next.modelTask.status !== "COMPLETED" &&
      !next.modelTask.error
    );
  if (old.snapshot && next.snapshot && old.snapshot !== next.snapshot) {
    const s = next.snapshot;
    return (
      active(old.snapshot) &&
      active(s) &&
      !s.pending.length &&
      !s.error &&
      !s.mediaWarnings?.length &&
      old.snapshot.fal.phase === s.fal.phase &&
      old.snapshot.artifacts.length === s.artifacts.length
    );
  }
  return false;
}
