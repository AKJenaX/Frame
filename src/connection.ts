export type Health = {
  configured: boolean;
  execution?: {agent:boolean;model:boolean};
  protected: boolean;
  reviewerLogin?: boolean;
  agentAuthorization: "unverified";
  error?: string;
};

export async function loadHealth(
  fetcher: typeof fetch = fetch,
): Promise<Health> {
  const response = await fetcher("/api/health", { method: "GET" });
  if (!response.ok) throw new Error("Unable to read server configuration.");
  return response.json();
}

export function isAgentAuthorizationFailure(status: number, body: unknown) {
  return (
    status === 403 &&
    typeof body === "object" &&
    body !== null &&
    "agentAuthorization" in body &&
    body.agentAuthorization === "failed"
  );
}

export function connectionStatus(
  configured: boolean,
  failed: boolean,
  sample: boolean,
) {
  const explanation =
    "A configured API key does not guarantee Agent SDK access. Status checks do not contact fal or submit generation requests.";
  if (sample)
    return {
      label: "Sample/demo mode",
      detail: `This is an illustrative sample, not a real generation. ${explanation}`,
    };
  if (failed)
    return {
      label: "Agent authorization failed",
      detail: `fal returned HTTP 403 during a request in this page session. This can reflect permissions or an account lock; inspect the task's diagnostic details. fal Support reports that free browser allowances do not apply to SDK usage. No automatic retry will run. ${explanation}`,
    };
  return configured
    ? {
        label: "Server configured",
        detail: `Agent authorization unverified. ${explanation}`,
      }
    : {
        label: "Server not configured",
        detail: `Agent authorization unverified. Add FAL_KEY to the server .env and restart, and review any workspace access configuration error. ${explanation}`,
      };
}
