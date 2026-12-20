import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";

export function CreativeBrief({
  prompt,
  number,
  children,
  onReuse,
  reuseDisabledReason,
}: {
  number?: number;
  prompt: string;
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
    <div className="user-message">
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
    </div>
  );
}
