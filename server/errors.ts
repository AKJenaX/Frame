// Never return/log upstream message, body, headers, input or stack verbatim.
export type FailureContext = {
  source: "agent" | "model" | "upload";
  operation:
    | "submit"
    | "status"
    | "result"
    | "retrieve"
    | "stream"
    | "answer"
    | "cancel"
    | "upload";
};
export type Diagnostic = FailureContext & {
  httpStatus: number;
  category:
    | "authentication"
    | "permission"
    | "agent_preset"
    | "credits"
    | "account_locked"
    | "input"
    | "unavailable"
    | "rate_limit"
    | "timeout"
    | "provider";
  requestId?: string;
};
export function upstreamFailure(error: unknown, context: FailureContext) {
  const value =
    error && typeof error === "object"
      ? (error as Record<string, unknown>)
      : {};
  const status =
    typeof value.status === "number" &&
    Number.isInteger(value.status) &&
    value.status >= 400 &&
    value.status <= 599
      ? value.status
      : 502;
  const body =
    value.body && typeof value.body === "object"
      ? (value.body as Record<string, unknown>)
      : {};
  // Inspect bounded diagnostic fields only to select fixed, reviewed messages.
  const detail = [
    value.message,
    value.code,
    body.detail,
    body.message,
    body.error_type,
  ]
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.slice(0, 2000))
    .join(" ")
    .toLowerCase();
  let category: Diagnostic["category"] =
    status === 402 ||
    /insufficient[ _-]*(credits?|balance|funds)|out of credits|exhausted[ _-]*(balance|credits?)|balance[ _-]*exhausted|not enough credits|credits?[ _-]*(exhausted|depleted)|balance (is )?(zero|below)/.test(
      detail,
    )
      ? "credits"
      : /account[ _-]*(is[ _-]*)?locked|user[ _-]*(is[ _-]*)?locked|locked account/.test(
            detail,
          )
        ? "account_locked"
        : status === 401
          ? "authentication"
          : status === 403 &&
              context.source === "agent" &&
              /agent.{0,30}preset/.test(detail)
            ? "agent_preset"
            : status === 403
              ? "permission"
              : status === 400 || status === 422
                ? "input"
                : status === 404 || status === 410
                  ? "unavailable"
                  : status === 429
                    ? "rate_limit"
                    : status === 504
                      ? "timeout"
                      : "provider";
  // Do not mistake incidental provider text for a billing diagnosis on 5xx.
  if (status >= 500 && category !== "timeout") category = "provider";
  const name =
    context.source === "agent"
      ? "Agent SDK"
      : context.source === "model"
        ? "Model API"
        : "Reference upload";
  const messages: Record<Diagnostic["category"], string> = {
    authentication: `${name} authentication failed (401). The server credential was not accepted. This is distinct from insufficient credits.`,
    permission: `${name} access was forbidden (403). Check account access, permissions and account locks; this response alone does not identify which restriction applies.`,
    agent_preset:
      "Agent SDK access was denied (403): fal reported that AGENT preset permissions are required. Account/plan eligibility may also apply; no automatic fallback was started.",
    credits: `${name} request rejected for insufficient credits or exhausted balance (HTTP ${status}). Free browser allowances do not establish paid SDK/API access.`,
    account_locked: `${name} account is locked (HTTP ${status}). Check billing and account restrictions with fal; a lock alone does not establish its cause.`,
    input: `${name} rejected the input (HTTP ${status}). Review the prompt, references or current question before retrying.`,
    unavailable: `${name} request is unavailable or no longer retained (HTTP ${status}). No replacement generation was started.`,
    rate_limit: `${name} rate or concurrency limit reached (429). Recover existing work before starting another request.`,
    timeout: `${name} connection timed out (504). The task may still run; recover its existing identity rather than creating another generation.`,
    provider: `${name} provider or network failure (HTTP ${status}). Submission may have been accepted; recover the saved task before creating another request.`,
  };
  // Only UUID request IDs are allowed; arbitrary upstream strings are excluded.
  const requestId =
    typeof value.requestId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value.requestId,
    )
      ? value.requestId
      : undefined;
  const diagnostic: Diagnostic = {
    ...context,
    httpStatus: status,
    category,
    ...(requestId ? { requestId } : {}),
  };
  return { status, error: messages[category], diagnostic };
}
export function agentOperation(path: string): FailureContext {
  return {
    source: path.startsWith("/api/upload") ? "upload" : "agent",
    operation: path.endsWith("/cancel")
      ? "cancel"
      : path.endsWith("/answer")
        ? "answer"
        : path.endsWith("/stream")
          ? "stream"
          : path.startsWith("/api/upload")
            ? "upload"
            : path === "/api/responses"
              ? "submit"
              : "retrieve",
  };
}
