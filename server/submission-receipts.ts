import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  realpathSync,
} from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Diagnostic } from "./errors.js";
import type { ModelKind } from "./model-contract.js";

export type Scope = "agent" | "model";
export type Outcome =
  | { type: "agent"; responseId: string }
  | { type: "model"; id: string; kind: ModelKind; queuePosition?: number }
  | {
      type: "failure";
      failure: { status: number; error: string; diagnostic?: Diagnostic };
    };
export type Receipt = { digest: string; outcome?: Outcome };
export const receiptLimits = { agent: 10000, model: 1000 };

export interface ReceiptStore {
  get(scope: Scope, key: string): Receipt | undefined | Promise<Receipt | undefined>;
  claim(scope: Scope, key: string, digest: string): boolean | Promise<boolean>;
  complete(scope: Scope, key: string, outcome: Outcome): void | Promise<void>;
}
export const receiptUnavailable =
  "Submission receipt storage is unavailable. No new submission can be safely started. Contact the workspace owner.";
export const receiptUnknown =
  "No accepted task ID was recorded. The provider may still be processing this request. Frame did not resubmit it. Check fal request history.";

export class ReceiptStorageError extends Error {
  constructor() {
    super(receiptUnavailable);
  }
}

export function submissionDigest(command: unknown) {
  return createHash("sha256").update(JSON.stringify(command)).digest("hex");
}

export class SubmissionReceipts implements ReceiptStore {
  private readonly db?: DatabaseSync;

  constructor(file: string | null = ":memory:") {
    if (file === null) return;
    this.db = new DatabaseSync(file);
    try {
      this.db.exec(`
        PRAGMA busy_timeout = 1000;
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS submission_receipts (
          scope TEXT NOT NULL,
          key TEXT NOT NULL,
          digest TEXT NOT NULL,
          outcome TEXT,
          PRIMARY KEY (scope, key)
        ) WITHOUT ROWID;
      `);
    } catch {
      this.db.close();
      throw new ReceiptStorageError();
    }
  }

  private withDatabase<T>(fn: (db: DatabaseSync) => T): T {
    if (!this.db) throw new ReceiptStorageError();
    try {
      return fn(this.db);
    } catch {
      throw new ReceiptStorageError();
    }
  }

  get(scope: Scope, key: string): Receipt | undefined {
    return this.withDatabase((db) => {
      const row = db
        .prepare(
          "SELECT digest, outcome FROM submission_receipts WHERE scope = ? AND key = ?",
        )
        .get(scope, key);
      return (
        row && {
          digest: row.digest as string,
          outcome:
            typeof row.outcome === "string"
              ? (JSON.parse(row.outcome) as Outcome)
              : undefined,
        }
      );
    });
  }

  // Autocommit completes before the caller may contact the provider. Only one
  // connection can claim a key. An interrupted claim is never deleted or reused.
  claim(scope: Scope, key: string, digest: string): boolean {
    return this.withDatabase(
      (db) =>
        Number(
          db
            .prepare(
              `
      INSERT INTO submission_receipts (scope, key, digest)
      SELECT ?, ?, ? WHERE (
        SELECT COUNT(*) FROM submission_receipts WHERE scope = ?
      ) < ?
      ON CONFLICT (scope, key) DO NOTHING
    `,
            )
            .run(scope, key, digest, scope, receiptLimits[scope]).changes,
        ) === 1,
    );
  }

  complete(scope: Scope, key: string, outcome: Outcome): void {
    this.withDatabase((db) => {
      const change = db
        .prepare(
          `
        UPDATE submission_receipts SET outcome = ?
        WHERE scope = ? AND key = ? AND outcome IS NULL
      `,
        )
        .run(JSON.stringify(outcome), scope, key);
      if (Number(change.changes) !== 1) throw new ReceiptStorageError();
    });
  }

  close() {
    this.db?.close();
  }
}

export function persistentSubmissionReceipts(env: NodeJS.ProcessEnv) {
  const configured = env.FRAME_RECEIPTS_PATH?.trim();
  if (!configured && env.NODE_ENV === "production")
    return new SubmissionReceipts(null);
  const file = resolve(configured || ".frame-data/submissions.sqlite");
  const directory = dirname(file);
  const servedDirectories = ["dist", "public"].map((name) =>
    existsSync(name) ? realpathSync(name) : resolve(name),
  );
  function assertPrivate(candidate: string) {
    for (const served of servedDirectories) {
      const fromServed = relative(served, candidate);
      if (
        fromServed === "" ||
        (!isAbsolute(fromServed) &&
          fromServed !== ".." &&
          !fromServed.startsWith("../") &&
          !fromServed.startsWith("..\\"))
      ) {
        throw new ReceiptStorageError();
      }
    }
  }
  assertPrivate(file);
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const canonical = existsSync(file)
    ? realpathSync(file)
    : join(realpathSync(directory), basename(file));
  assertPrivate(canonical);
  closeSync(openSync(canonical, "a", 0o600));
  return new SubmissionReceipts(canonical);
}
