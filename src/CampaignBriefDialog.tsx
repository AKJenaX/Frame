import { useId, useState, useRef } from "react";
import { BookOpen, X } from "lucide-react";
import {
  CAMPAIGN_INSTRUCTION_LIMIT,
  campaignReference,
  hasCampaignBrief,
  type CampaignBrief,
} from "./campaign-brief";
import { referenceIssue } from "./references";
import type { Reference } from "./types";

export function CampaignBriefDialog({
  saved,
  references,
  applyBlocked,
  onSave,
  onApply,
}: {
  saved: CampaignBrief;
  references: Reference[];
  applyBlocked: boolean;
  onSave: (brief: CampaignBrief) => string | undefined;
  onApply: (brief: CampaignBrief) => string | undefined;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [draft, setDraft] = useState(saved);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [failedUrl, setFailedUrl] = useState("");
  const choices = references.flatMap((reference) => {
    const candidate = campaignReference(reference);
    return candidate ? [candidate] : [];
  });
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const reference = draft.reference;
  const issue = reference
    ? referenceIssue(reference) ||
      (failedUrl === reference.url ? "The image preview could not load." : "")
    : "";
  function edit(next: CampaignBrief) {
    setDraft(next);
    setStatus("");
    setError("");
  }
  return (
    <>
      <button
        className="campaign-brief-trigger"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          edit(saved);
          setFailedUrl("");
          dialog.current?.showModal();
        }}
      >
        <BookOpen size={14} aria-hidden="true" /> Campaign brief
        {hasCampaignBrief(saved) && <span className="sr-only"> saved</span>}
      </button>
      <dialog
        className="modal campaign-brief-dialog"
        ref={dialog}
        aria-labelledby={title}
      >
        <button
          className="modal-close icon-button"
          type="button"
          aria-label="Close campaign brief"
          onClick={() => dialog.current?.close()}
        >
          <X size={19} aria-hidden="true" />
        </button>
        <h2 id={title}>Campaign brief</h2>
        <p>
          Save a reference and instructions for this campaign. Apply them to a
          draft before sending.
        </p>
        <div className="campaign-reference">
          <strong>Campaign reference</strong>
          {reference && (
            <div className="campaign-reference-preview">
              {!issue && (
                <img
                  key={reference.url}
                  src={reference.url}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setFailedUrl(reference.url)}
                />
              )}
              <div>
                <span>{reference.name || "Saved image"}</span>
                {issue && (
                  <small role="status">
                    {issue} Choose a current draft image to replace it.
                  </small>
                )}
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Remove campaign reference"
                onClick={() => edit({ ...draft, reference: undefined })}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          {choices.length ? (
            <label>
              Use an image from this draft
              <select
                value={
                  choices.some((ref) => ref.url === reference?.url)
                    ? reference?.url
                    : ""
                }
                onChange={(event) => {
                  const next = choices.find(
                    (ref) => ref.url === event.target.value,
                  );
                  if (next) edit({ ...draft, reference: next });
                }}
              >
                <option value="" disabled>
                  Choose an attached image
                </option>
                {choices.map((choice) => (
                  <option key={choice.url} value={choice.url}>
                    {choice.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <small>
              Attach an image to your draft or choose Refine on a result to use
              it here.
            </small>
          )}
        </div>
        <label>
          Keep
          <textarea
            maxLength={CAMPAIGN_INSTRUCTION_LIMIT}
            value={draft.keep}
            onChange={(event) => edit({ ...draft, keep: event.target.value })}
            placeholder="Product shape, colors, and composition"
          />
        </label>
        <label>
          Change
          <textarea
            maxLength={CAMPAIGN_INSTRUCTION_LIMIT}
            value={draft.change}
            onChange={(event) => edit({ ...draft, change: event.target.value })}
            placeholder="Warmer lighting and a simpler background"
          />
        </label>
        <div className="campaign-brief-actions">
          <button
            type="button"
            className="secondary"
            disabled={!dirty}
            onClick={() => {
              const result = onSave(draft);
              setError(result || "");
              if (!result)
                setStatus(
                  hasCampaignBrief(draft)
                    ? "Brief saved in this browser."
                    : "Saved brief cleared.",
                );
            }}
          >
            Save brief
          </button>
          <button
            type="button"
            className="primary"
            disabled={
              dirty || !hasCampaignBrief(saved) || applyBlocked || !!issue
            }
            onClick={() => {
              const result = onApply(saved);
              setError(result || "");
              if (!result) dialog.current?.close();
            }}
          >
            Apply to draft
          </button>
        </div>
        {dirty && <small>Save your changes before applying the brief.</small>}
        {applyBlocked && (
          <small>
            Wait for the current task or upload to finish before applying the
            brief.
          </small>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          status && <p role="status">{status}</p>
        )}
      </dialog>
    </>
  );
}
