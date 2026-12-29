import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { hasCampaignBrief, type CampaignBrief } from "./campaign-brief";
import { referenceIssue } from "./references";

export function CreativeBrief({
  prompt,
  campaignBriefSnapshot,
  number,
  id,
  children,
  onReuse,
  reuseDisabledReason,
}: {
  number?: number;
  id?: string;
  prompt: string;
  campaignBriefSnapshot?: CampaignBrief;
  children?: ReactNode;
  onReuse?: () => void;
  reuseDisabledReason?: string;
}) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(""), 3000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      setFeedback("Copied");
    } catch {
      setFeedback("Select the text to copy manually");
    }
  }
  return (
    <div className="user-message" id={id} tabIndex={id ? -1 : undefined}>
      <div className="brief-heading">
        <strong>
          {number && (
            <span className="brief-index">
              {String(number).padStart(2, "0")}
            </span>
          )}
          Your prompt
        </strong>
        <span role="status">{feedback}</span>
        <div className="brief-actions">
          {onReuse && (
            <button
              type="button"
              className="reuse-brief"
              aria-disabled={!!reuseDisabledReason}
              onClick={() => {
                if (reuseDisabledReason) setFeedback(reuseDisabledReason);
                else {
                  setFeedback("");
                  onReuse();
                }
              }}
            >
              <RotateCcw size={14} aria-hidden="true" /> Reuse prompt
            </button>
          )}
          <button
            type="button"
            aria-label="Copy prompt"
            data-hint="Copy prompt"
            onClick={copy}
          >
            {feedback === "Copied" ? <Check size={15} /> : <Copy size={15} />}
          </button>
        </div>
      </div>
      <div className="brief-text">{prompt}</div>
      {children}
      {campaignBriefSnapshot && (
        <details className="request-campaign-brief">
          <summary>Campaign brief at send time</summary>
          {hasCampaignBrief(campaignBriefSnapshot) ? (
            <>
              <p className="request-brief-context">
                Saved for context. The prompt and attachments above show what
                was submitted.
              </p>
              <dl>
                {campaignBriefSnapshot.keep.trim() && (
                  <div>
                    <dt>Keep</dt>
                    <dd>{campaignBriefSnapshot.keep}</dd>
                  </div>
                )}
                {campaignBriefSnapshot.change.trim() && (
                  <div>
                    <dt>Change</dt>
                    <dd>{campaignBriefSnapshot.change}</dd>
                  </div>
                )}
                {campaignBriefSnapshot.reference && (
                  <div>
                    <dt>Reference</dt>
                    <dd>
                      {campaignBriefSnapshot.reference.name || "Saved image"}
                      {referenceIssue(campaignBriefSnapshot.reference) &&
                        " (link unavailable)"}
                    </dd>
                  </div>
                )}
              </dl>
            </>
          ) : (
            <p className="request-brief-context">
              No campaign brief was saved when this request was sent.
            </p>
          )}
        </details>
      )}
    </div>
  );
}
