import { displayChanged } from "./output";
import type { Snapshot, Turn } from "./types";
import type { ModelTask } from "./model";
type Mode = "agent" | "model";
type Outcome = "completed" | "failed" | "cancelled" | "incomplete";
type Failure = "rejected" | "unknown" | "retrieval" | "answer" | "cancel";

export function duration(start?: number, end?: number) {
  return start !== undefined &&
    end !== undefined &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    end >= start
    ? end - start
    : null;
}

type Mark =
  | "accepted"
  | "snapshot"
  | "content"
  | "text"
  | "operation"
  | "processing"
  | "terminal";
export class ExecutionMetrics {
  private start?: number;
  private lastSnapshot?: number;
  private snapshotIntervals = 0;
  private snapshotIntervalTotal = 0;
  private lastSubmit?: number;
  private acceptedLatency: number | null = null;
  private marks: Partial<Record<Mark, number>> = {};
  private outcome?: Outcome;
  private previousPoll?: number;
  private intervalTotal = 0;
  private intervals = 0;
  private observationTotal = 0;
  private observations = 0;
  private recovery = false;
  private queueMs: number | null = null;
  private imageTotal = 0;
  private imageSamples = 0;
  private loadedMs = 0;
  private loadSamples = 0;
  private assets = new Set<string>();
  private counts = {
    submissions: 0,
    snapshots: 0,
    reconciliations: 0,
    displayChanges: 0,
    polls: 0,
    cancellationRequests: 0,
    recoveryAttempts: 0,
    successfulRecoveries: 0,
    rejected: 0,
    unknown: 0,
    retrieval: 0,
    answer: 0,
    cancel: 0,
    imageStarts: 0,
    imageLoads: 0,
    imageFailures: 0,
  };
  constructor(
    readonly mode: Mode,
    private now = () => performance.now(),
  ) {}
  submit() {
    this.counts.submissions++;
    this.lastSubmit = this.now();
    this.start ??= this.lastSubmit;
  }
  private mark(key: Mark, time = this.now()) {
    this.marks[key] ??= time;
  }
  accepted() {
    if (this.marks.accepted !== undefined) return;
    const now = this.now();
    this.mark("accepted", now);
    this.acceptedLatency = duration(this.lastSubmit, now);
  }
  terminal(outcome: Outcome) {
    if (this.outcome) return;
    this.outcome = outcome;
    this.mark("terminal");
  }
  failure(reason: Failure) {
    this.counts[reason]++;
  }
  cancel() {
    this.counts.cancellationRequests++;
  }
  beginRecovery() {
    this.counts.recoveryAttempts++;
    this.recovery = true;
  }
  endRecovery() {
    this.recovery = false;
  }
  private recovered() {
    if (this.recovery) this.counts.successfulRecoveries++;
    this.recovery = false;
  }
  async observe<T>(read: () => Promise<T>) {
    const start = this.now();
    try {
      return await read();
    } finally {
      const ms = duration(start, this.now());
      if (ms !== null) {
        this.observationTotal += ms;
        this.observations++;
      }
    }
  }
  reconciled() {
    this.counts.reconciliations++;
  }
  agent(received: Snapshot, previous?: Snapshot, applied?: Snapshot) {
    const time = this.now();
    this.counts.snapshots++;
    const gap = duration(this.lastSnapshot, time);
    if (gap !== null) {
      this.snapshotIntervals++;
      this.snapshotIntervalTotal += gap;
    }
    this.lastSnapshot = time;
    this.mark("snapshot", time);
    if (
      !applied ||
      (previous &&
        (received.id !== previous.id ||
          received.fal.sequence_number < previous.fal.sequence_number))
    )
      return;
    if (displayChanged(previous, applied)) this.counts.displayChanges++;
    if (!received.fal.pending_submission && !received.mediaWarnings?.length)
      this.recovered();
    if (previous === applied) return;
    const text =
      received.text?.trim() ||
      received.output.some(
        (item) =>
          item.type === "message" &&
          item.content.some((p) => p.type === "output_text" && p.text.trim()),
      );
    const operation = received.output.some(
      (item) => item.type === "fal.operation",
    );
    if (text) this.mark("text", time);
    if (operation) this.mark("operation", time);
    if (
      text ||
      operation ||
      received.artifacts.length ||
      received.pending.length ||
      received.error ||
      received.output.some(
        (item) =>
          item.type === "fal.artifact" ||
          item.type === "fal.input_request" ||
          (item.type === "message" &&
            item.content.some(
              (p) => p.type === "fal.block" && p.fallback_text?.trim(),
            )),
      )
    )
      this.mark("content", time);
    const status = received.status;
    if (
      status === "completed" ||
      status === "failed" ||
      status === "cancelled" ||
      status === "incomplete"
    )
      this.terminal(status);
  }
  beginPolling() {
    this.previousPoll = undefined;
  }
  poll() {
    const now = this.now();
    this.counts.polls++;
    const interval = duration(this.previousPoll, now);
    if (interval !== null) {
      this.intervalTotal += interval;
      this.intervals++;
    }
    this.previousPoll = now;
  }
  // Only paired, same-clock provider timestamps in milliseconds qualify.
  // The pinned queue status contract supplies neither timestamp.
  queueTiming(enqueuedMs?: number, processingMs?: number) {
    this.queueMs ??= duration(enqueuedMs, processingMs);
  }
  model(task: ModelTask) {
    if (task.error) this.failure("retrieval");
    else this.recovered();
    if (!this.outcome && task.status === "IN_PROGRESS") this.mark("processing");
    if (task.status === "COMPLETED") this.terminal("completed");
  }
  image(slot: string) {
    const start = this.now();
    this.counts.imageStarts++;
    let ended = false;
    return (success: boolean) => {
      if (ended) return;
      ended = true;
      if (success) {
        this.counts.imageLoads++;
        if (this.assets.size < 256) this.assets.add(slot);
      } else this.counts.imageFailures++;
      const ms = duration(start, this.now());
      if (ms !== null) {
        this.imageTotal += ms;
        this.imageSamples++;
        if (success) {
          this.loadedMs += ms;
          this.loadSamples++;
        }
      }
    };
  }
  summary() {
    const elapsed = (key: Mark) => duration(this.start, this.marks[key]);
    return {
      mode: this.mode,
      ...this.counts,
      accepted: Number(this.marks.accepted !== undefined),
      completed: Number(this.outcome === "completed"),
      failed: Number(this.outcome === "failed"),
      cancelled: Number(this.outcome === "cancelled"),
      incomplete: Number(this.outcome === "incomplete"),
      meanSnapshotIntervalMs: this.snapshotIntervals
        ? this.snapshotIntervalTotal / this.snapshotIntervals
        : null,
      submissionMs: this.acceptedLatency,
      firstSnapshotMs: elapsed("snapshot"),
      firstContentMs: elapsed("content"),
      firstTextMs: elapsed("text"),
      firstOperationMs: elapsed("operation"),
      observationMs: this.observations ? this.observationTotal : null,
      terminalMs: elapsed("terminal"),
      processingObservedMs: elapsed("processing"),
      queueMs: this.queueMs,
      meanPollIntervalMs: this.intervals
        ? this.intervalTotal / this.intervals
        : null,
      loadedAssets: this.assets.size,
      meanSuccessfulImageMs: this.loadSamples
        ? this.loadedMs / this.loadSamples
        : null,
      meanImageMs: this.imageSamples
        ? this.imageTotal / this.imageSamples
        : null,
    };
  }
}

// Per page, keyed by the app's local turn UUID. Never export the keys.
const recent = new Map<string, ExecutionMetrics>();
export type MetricTurn = Pick<Turn, "id" | "mode">;
export function execution(t: MetricTurn) {
  let row = recent.get(t.id);
  if (!row) {
    if (recent.size >= 100) recent.delete(recent.keys().next().value!);
    row = new ExecutionMetrics(t.mode === "model" ? "model" : "agent");
    recent.set(t.id, row);
  }
  return row;
}
export function localMeasurements() {
  return Array.from(recent.values(), (r) => r.summary());
}

// Weak identity follows the actual lazy img element, including retry remounts.
const images = new WeakMap<object, (success: boolean) => void>();
export function imageMounted(
  node: object | null,
  turn: MetricTurn | undefined,
  slot: string,
) {
  if (node && turn && !images.has(node))
    images.set(node, execution(turn).image(slot));
}
export function imageEnded(node: object, success: boolean) {
  images.get(node)?.(success);
}

// Page-local counters only. No attachment or execution identifiers.
export function referenceMetrics() {
  const counts = {
    selections: 0,
    duplicates: 0,
    attempts: 0,
    succeeded: 0,
    failed: 0,
    uncertain: 0,
    reused: 0,
    shared: 0,
    expired: 0,
    unavailable: 0,
    rejected: 0,
    refreshFailures: 0,
  };
  return {
    count: (event: keyof typeof counts) => {
      counts[event]++;
    },
    summary: () => ({ ...counts }),
  };
}
export const localReferenceMetrics = referenceMetrics();
