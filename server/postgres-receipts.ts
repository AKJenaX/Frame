import { Pool, type PoolConfig } from "pg";
import {
  ReceiptStorageError,
  receiptLimits,
  type Outcome,
  type Receipt,
  type ReceiptStore,
  type Scope,
} from "./submission-receipts.js";

// Neon URLs include sslmode=require. Enforce verified TLS explicitly and
// allowlist URL options so they cannot override the connection policy.
export function receiptPoolConfig(connectionString: string): PoolConfig {
  try {
    const url = new URL(connectionString);
    if (
      !["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      !url.password ||
      url.pathname.length <= 1 ||
      url.hash ||
      [...url.searchParams.keys()].some(
        (key) => key !== "sslmode" && key !== "channel_binding",
      ) ||
      url.searchParams
        .getAll("sslmode")
        .some((mode) => mode !== "require" && mode !== "verify-full") ||
      url.searchParams
        .getAll("channel_binding")
        .some((mode) => mode !== "require" && mode !== "prefer")
    )
      throw new ReceiptStorageError();
    url.search = "";
    return {
      connectionString: url.toString(),
      ssl: { rejectUnauthorized: true },
      enableChannelBinding: true,
      max: 4,
      connectionTimeoutMillis: 12000,
      statement_timeout: 5000,
      idleTimeoutMillis: 15000,
    };
  } catch {
    throw new ReceiptStorageError();
  }
}

export class PostgresReceipts implements ReceiptStore {
  private constructor(private readonly pool: Pool) {}

  static async open(config: PoolConfig) {
    const pool = new Pool(config);
    // Idle connections may be dropped when Neon suspends compute.
    pool.on("error", () => {});
    const store = new PostgresReceipts(pool);
    try {
      await store.run(async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS submission_receipts (
            scope text NOT NULL,
            key text NOT NULL,
            digest text NOT NULL,
            outcome jsonb,
            PRIMARY KEY (scope, key)
          )
        `);
      });
      return store;
    } catch (error) {
      await store.close();
      throw error;
    }
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch {
      // Connection and query errors can contain credentials or task data.
      throw new ReceiptStorageError();
    }
  }

  async get(scope: Scope, key: string): Promise<Receipt | undefined> {
    return this.run(async () => {
      const {
        rows: [row],
      } = await this.pool.query<{
        digest: string;
        outcome: Outcome | null;
      }>(
        "SELECT digest, outcome FROM submission_receipts WHERE scope = $1 AND key = $2",
        [scope, key],
      );
      return row && { digest: row.digest, outcome: row.outcome ?? undefined };
    });
  }

  async claim(scope: Scope, key: string, digest: string): Promise<boolean> {
    return this.run(async () => {
      const connection = await this.pool.connect();
      let committed = false;
      try {
        await connection.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        // Serialize the capacity check per scope across connections. The lock
        // is released at COMMIT, before the caller can contact the provider.
        await connection.query("SELECT pg_advisory_xact_lock($1, $2)", [
          1889113,
          scope === "agent" ? 1 : 2,
        ]);
        const { rowCount } = await connection.query(
          `
          INSERT INTO submission_receipts (scope, key, digest)
          SELECT $1, $2, $3 WHERE (
            SELECT COUNT(*) FROM submission_receipts WHERE scope = $1
          ) < $4
          ON CONFLICT (scope, key) DO NOTHING
        `,
          [scope, key, digest, receiptLimits[scope]],
        );
        await connection.query("COMMIT");
        committed = true;
        return rowCount === 1;
      } finally {
        // Destroy an uncertain connection so it cannot leave a transaction
        // open or be reused. A possibly committed claim is never retried here.
        connection.release(!committed);
      }
    });
  }

  async complete(scope: Scope, key: string, outcome: Outcome): Promise<void> {
    await this.run(async () => {
      const { rowCount } = await this.pool.query(
        `
        UPDATE submission_receipts SET outcome = $3
        WHERE scope = $1 AND key = $2 AND outcome IS NULL
      `,
        [scope, key, JSON.stringify(outcome)],
      );
      if (rowCount !== 1) throw new ReceiptStorageError();
    });
  }

  async close() {
    await this.pool.end();
  }
}
