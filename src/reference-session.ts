import type { Reference } from "./types";
import {
  addReference,
  referenceIssue,
  supportedReferenceMime,
  REFERENCE_LIMIT,
} from "./references";
import { localReferenceMetrics } from "./execution-metrics";

type Receipt = {
  url: string;
  mime: string;
  scope: string;
  url_expires_at?: string | null;
};
type Transport = {
  upload: (file: File, stillNeeded: () => boolean) => Promise<Receipt>;
  scope: () => Promise<string>;
};
export class UploadRejected extends Error {}
const uncertain =
  "Upload outcome unknown. The file may already be in storage. Check the original upload before trying again. Repeat uploads are blocked on this page.";
const duplicate = "This reference is already attached.";
const reuseWindow = 5 * 60 * 1000; // Local eligibility only, never a provider expiry.
const capacity = 32;
type Entry = { ref: Reference; scope: string; time: number };
type Result = Entry | "rejected" | "uncertain";

async function identity(file: File) {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return (
    file.type +
    ":" +
    file.size +
    ":" +
    Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("")
  );
}

// One instance per mounted studio. Local IDs are safe to store. Digest keys,
// scope markers, transfer promises and cached URLs never enter history.
export class ReferenceSession {
  #ready = new Map<string, Entry>();
  #pending = new Map<string, Promise<Result>>();
  #unknown = new Set<string>();
  #attached = new Map<string, string>();
  #list: Reference[] = [];
  #epoch = 0;
  #registration = Promise.resolve();
  #selected = 0;
  #rejectedThrough = new Map<string, number>();
  constructor(
    private publish: (refs: Reference[]) => void,
    private notify: (message: string, error: boolean) => void,
    private metrics = localReferenceMetrics,
    private clock = () => performance.now(),
  ) {}
  get references() {
    return this.#list;
  }
  get cached() {
    return this.#ready.size;
  }
  #update(list: Reference[]) {
    this.#list = list;
    this.publish(list);
  }
  clear() {
    this.#attached.clear();
    this.#update([]);
  }
  restoreDraft(references: Reference[]) {
    this.#attached.clear();
    this.#update(
      references.map((ref) => {
        const localId = ref.localId ?? crypto.randomUUID();
        for (const [key, entry] of this.#ready) {
          if (entry.ref.url === ref.url) this.#attached.set(localId, key);
        }
        return { ...ref, localId };
      }),
    );
  }
  reset() {
    this.#epoch++;
    this.#rejectedThrough.clear();
    this.#pending.clear();
    this.#ready.clear();
    this.#unknown.clear();
    this.#attached.clear();
    this.#update(this.#list.filter((r) => r.source !== "upload"));
  }
  remove(ref: Reference) {
    if (ref.localId) this.#attached.delete(ref.localId);
    this.#update(this.#list.filter((r) => r !== ref));
  }
  attach(ref: Reference) {
    this.metrics.count("selections");
    if (this.#list.some((r) => r.url === ref.url)) {
      this.metrics.count("duplicates");
      throw Error(duplicate);
    }
    this.#update(addReference(this.#list, ref));
  }
  replace(previous: Reference, next: Reference) {
    const index = this.#list.indexOf(previous);
    if (index < 0) throw new Error("The previous target is no longer attached.");
    const remaining = this.#list.filter((ref) => ref !== previous);
    const alreadyAttached = remaining.find(
      (ref) => ref.source === "generated" && ref.url === next.url,
    );
    if (alreadyAttached) {
      const issue = referenceIssue(alreadyAttached);
      if (issue) throw new Error(issue);
    } else {
      // Validate first so a failed replacement always preserves the draft.
      const replacement = addReference(remaining, next).at(-1)!;
      remaining.splice(index, 0, replacement);
    }
    if (previous.localId) this.#attached.delete(previous.localId);
    this.#update(remaining);
  }
  invalidate(ref: Reference) {
    for (const [key, entry] of this.#ready)
      if (entry.ref.url === ref.url) this.#ready.delete(key);
    if (!this.#list.includes(ref)) return;
    this.metrics.count("unavailable");
    this.#update(
      this.#list.map((r) =>
        r === ref ? { ...r, transfer: "unavailable" } : r,
      ),
    );
  }
  #prune() {
    for (const [key, entry] of this.#ready) {
      const issue = referenceIssue(entry.ref);
      if (issue || this.clock() - entry.time >= reuseWindow) {
        if (issue?.includes("expired")) this.metrics.count("expired");
        this.#ready.delete(key);
      }
    }
  }
  async #transfer(
    key: string,
    file: File,
    send: Transport["upload"],
    epoch: number,
  ): Promise<Result> {
    this.metrics.count("attempts");
    try {
      const result = await Promise.resolve().then(() =>
        send(
          file,
          () =>
            epoch === this.#epoch &&
            Array.from(this.#attached.values()).includes(key),
        ),
      );
      const ref: Reference = {
        source: "upload",
        url: result.url,
        mime: result.mime as Reference["mime"],
        url_expires_at: result.url_expires_at,
      };
      if (
        typeof result.scope !== "string" ||
        !result.scope ||
        result.mime !== file.type ||
        referenceIssue(ref)
      )
        throw Error();
      this.metrics.count("succeeded");
      const entry = { ref, scope: result.scope, time: this.clock() };
      if (epoch === this.#epoch) {
        if (this.#ready.size >= capacity)
          this.#ready.delete(this.#ready.keys().next().value!);
        this.#ready.set(key, entry);
      }
      return entry;
    } catch (e) {
      if (e instanceof UploadRejected) {
        if (epoch === this.#epoch) {
          if (this.#rejectedThrough.size >= capacity)
            this.#rejectedThrough.delete(
              this.#rejectedThrough.keys().next().value!,
            );
          this.#rejectedThrough.set(key, this.#selected);
        }
        this.metrics.count("failed");
        return "rejected";
      }
      this.metrics.count("uncertain");
      if (epoch === this.#epoch) this.#unknown.add(key);
      return "uncertain";
    } finally {
      if (epoch === this.#epoch) this.#pending.delete(key);
    }
  }
  async select(file: File, transport: Transport, editing = false) {
    this.metrics.count("selections");
    if (
      !supportedReferenceMime(file.type) ||
      (editing && !file.type.startsWith("image/"))
    ) {
      this.notify(
        editing
          ? "Image editing accepts JPEG, PNG or WebP references."
          : "Choose a JPEG, PNG, WebP, MP4 or WebM file.",
        true,
      );
      return;
    }
    if (!file.size || file.size > 10 * 1024 * 1024) {
      this.notify("Choose a nonempty file up to 10 MB.", true);
      return;
    }
    if (this.#list.length >= REFERENCE_LIMIT) {
      this.notify("Use up to 4 references per request.", true);
      return;
    }
    const order = ++this.#selected;
    const epoch = this.#epoch;
    const id = crypto.randomUUID();
    const slot: Reference = {
      localId: id,
      name: file.name,
      mime: file.type,
      url: "",
      source: "upload",
      transfer: "checking",
    };
    this.#update([...this.#list, slot]);
    const current = () =>
      epoch === this.#epoch && this.#list.some((r) => r.localId === id);
    const finish = (message: string, error = true) => {
      if (!current()) return;
      this.#attached.delete(id);
      this.#update(this.#list.filter((r) => r.localId !== id));
      this.notify(error ? file.name + " — " + message : message, error);
    };
    // Register selections in user order, but allow independent uploads to overlap.
    const digest = this.#registration.then(() =>
      current() ? identity(file) : undefined,
    );
    this.#registration = digest.then(
      () => {},
      () => {},
    );
    let key: string | undefined;
    try {
      key = await digest;
    } catch {
      finish(
        "Could not verify this file locally. No upload was started. Use a secure browser context and reselect the file.",
      );
      return;
    }
    if (!key || !current()) return;
    this.#prune();
    if (order <= (this.#rejectedThrough.get(key) ?? 0)) {
      finish("The earlier upload failed. Select the file again to retry.");
      return;
    }
    this.#rejectedThrough.delete(key);
    if (this.#unknown.has(key)) {
      finish(uncertain);
      return;
    }
    const pending = this.#pending.get(key);
    const alreadyAttached = Array.from(this.#attached.values()).includes(key);
    if (alreadyAttached) {
      this.metrics.count("duplicates");
      if (pending) this.metrics.count("shared");
      finish(
        pending
          ? "This file is already uploading. Only one copy will be attached."
          : duplicate,
        false,
      );
      if (pending) await pending;
      return;
    }
    const entry = this.#ready.get(key);
    this.#attached.set(id, key);
    let result: Result;
    if (entry) {
      try {
        if (
          (await transport.scope()) !== entry.scope ||
          referenceIssue(entry.ref) ||
          this.#ready.get(key) !== entry ||
          this.clock() - entry.time >= reuseWindow
        )
          throw Error();
      } catch {
        if (epoch === this.#epoch && this.#ready.get(key) === entry)
          this.#ready.delete(key);
        finish(
          "Could not verify this saved upload. Check workspace access and select the file again.",
        );
        return;
      }
      result = entry;
    } else {
      if (!pending && this.#unknown.size + this.#pending.size >= capacity) {
        finish("Too many unresolved uploads. Check storage before continuing.");
        return;
      }
      this.#update(
        this.#list.map((r) =>
          r === slot ? { ...r, transfer: "uploading" } : r,
        ),
      );
      if (pending) this.metrics.count("shared");
      const promise =
        pending ?? this.#transfer(key, file, transport.upload, epoch);
      if (!pending) this.#pending.set(key, promise);
      result = await promise;
    }
    if (!current()) return;
    if (result === "uncertain") {
      finish(uncertain);
      return;
    }
    if (result === "rejected") {
      finish(
        "Upload failed before storage accepted the file. Check the file and workspace access, then select it again.",
      );
      return;
    }
    if (this.#list.some((r) => r.url === result.ref.url)) {
      this.metrics.count("duplicates");
      finish(duplicate, false);
      return;
    }
    if (referenceIssue(result.ref)) {
      finish("This upload is no longer available. Select a current file.");
      return;
    }
    if (entry) this.metrics.count("reused");
    const ref = { ...result.ref, localId: id, name: file.name };
    this.#update(this.#list.map((r) => (r.localId === id ? ref : r)));
    this.notify(
      entry
        ? "Reused a recent upload. Check the preview before sending."
        : "File uploaded to fal storage. Send starts the creative request.",
      false,
    );
  }
}
