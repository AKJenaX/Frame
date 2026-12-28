import { cleanSnapshot } from "./output";
import type { Snapshot } from "./types";

export function checkedSnapshot(value: unknown, id: string) {
  const s = value as Snapshot;
  if (s?.id !== id)
    throw new Error(
      "The response belongs to a different task. Refresh the saved task.",
    );
  if (
    !Number.isFinite(s.fal?.sequence_number) ||
    typeof s.status !== "string" ||
    !Array.isArray(s.output) ||
    !Array.isArray(s.artifacts) ||
    !Array.isArray(s.pending)
  )
    throw new Error(
      "Incomplete task update. Check the existing task to continue.",
    );
  const clean = cleanSnapshot(s);
  if (clean.pending.length !== s.pending.length)
    throw new Error(
      "A question could not be read. Refresh the saved task before answering.",
    );
  return clean;
}

// Observation never starts or retries a generation. Deliver each valid checkpoint
// before parsing the next line, even when the last network chunk is truncated.
export async function readUpdates(
  body: ReadableStream<Uint8Array>,
  id: string,
  receive: (snapshot: Snapshot) => void,
  fail: (message: string, diagnostic: unknown) => never,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  function consume(line: string) {
    if (!line.trim()) return;
    let data;
    try {
      data = JSON.parse(line);
    } catch {
      throw new Error(
        "Interrupted task update. Resume the existing task to continue.",
      );
    }
    if (typeof data?.streamError === "string")
      fail(data.streamError, data.diagnostic);
    receive(checkedSnapshot(data, id));
  }
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) consume(line);
      if (done) {
        consume(buffer);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
