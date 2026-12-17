// Process-local totals only. These spans cover SDK calls, including any SDK
// retry time, and never receive request identifiers or inspect result data.
type Mode = "agent" | "model";
function empty() {
  return {
    joined: 0,
    started: 0,
    succeeded: 0,
    failed: 0,
    timed: 0,
    totalMs: 0,
  };
}
export function createArtifactMetrics(now = () => performance.now()) {
  const data = { agent: empty(), model: empty() };
  return {
    join(mode: Mode) {
      data[mode].joined++;
    },
    async measure<T>(mode: Mode, read: () => Promise<T>): Promise<T> {
      const row = data[mode];
      row.started++;
      const start = now();
      try {
        const value = await read();
        row.succeeded++;
        return value;
      } catch (error) {
        row.failed++;
        throw error;
      } finally {
        const elapsed = now() - start;
        if (Number.isFinite(elapsed) && elapsed >= 0) {
          row.timed++;
          row.totalMs += elapsed;
        }
      }
    },
    snapshot(mode: Mode) {
      const row = data[mode];
      return { ...row, averageMs: row.timed ? row.totalMs / row.timed : null };
    },
  };
}
export const artifactMetrics = createArtifactMetrics();
