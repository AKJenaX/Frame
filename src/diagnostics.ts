import type { Diagnostic } from "../server/errors";
// Consume only the server's small allowlisted schema, never an arbitrary body.
export function readDiagnostic(value: unknown): Diagnostic | undefined {
  if (!value || typeof value !== "object") return;
  const d = value as Diagnostic;
  if (
    !["agent", "model", "upload"].includes(d.source) ||
    ![
      "submit",
      "status",
      "result",
      "retrieve",
      "stream",
      "answer",
      "cancel",
      "upload",
    ].includes(d.operation) ||
    ![
      "authentication",
      "permission",
      "agent_preset",
      "credits",
      "account_locked",
      "input",
      "unavailable",
      "rate_limit",
      "timeout",
      "provider",
    ].includes(d.category) ||
    !Number.isInteger(d.httpStatus) ||
    d.httpStatus < 400 ||
    d.httpStatus > 599
  )
    return;
  return {
    source: d.source,
    operation: d.operation,
    httpStatus: d.httpStatus,
    category: d.category,
    ...(typeof d.requestId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      d.requestId,
    )
      ? { requestId: d.requestId }
      : {}),
  };
}
export function diagnosticLabel(d: Diagnostic): string {
  return `HTTP ${d.httpStatus} · ${d.source} / ${d.operation} · ${d.category.replaceAll("_", " ")}${d.requestId ? ` · request ${d.requestId}` : ""}`;
}
