import { useRef, useState } from "react";
import { Film, Image, X } from "lucide-react";
import type { Reference } from "./types";
import {
  referenceLabel,
  referenceSource,
  referencePreviewIssue,
} from "./references";

function ReferenceCard({
  reference,
  index,
  target,
  onRemove,
  onImageReady,
  disabled,
}: {
  reference: Reference;
  index: number;
  target: boolean;
  onImageReady?: (ref: Reference, ready: boolean) => void;
  onRemove?: (index: number) => void;
  disabled?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const pending =
    reference.transfer === "checking" || reference.transfer === "uploading";
  const ready = () => {
    setLoaded(true);
    onImageReady?.(reference, true);
  };
  const unavailable = () => {
    setFailed(true);
    onImageReady?.(reference, false);
  };
  const label = referenceLabel(reference);
  const issue = referencePreviewIssue(reference, failed);
  const video = reference.mime.startsWith("video/");
  return (
    <li
      className="reference-card"
      data-refinement-target={target || undefined}
      data-origin={reference.source}
      data-preview={
        pending
          ? "pending"
          : issue
            ? "unavailable"
            : loaded
              ? "ready"
              : "loading"
      }
    >
      <div className="reference-preview">
        {issue ? (
          <span
            aria-label={pending ? "Preview pending" : "Preview unavailable"}
          >
            {video ? <Film size={22} /> : <Image size={22} />}
          </span>
        ) : video ? (
          <video
            src={reference.url}
            aria-label={`Video reference: ${label}`}
            controls
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={ready}
            onError={unavailable}
          />
        ) : (
          <img
            src={reference.url}
            alt={`Image reference: ${label}`}
            loading={onImageReady ? "eager" : "lazy"}
            onLoad={ready}
            referrerPolicy="no-referrer"
            onError={unavailable}
          />
        )}
      </div>
      <div className="reference-details">
        <strong title={label}>{target ? "Editing " + label : label}</strong>
        <small>
          {pending ? "Local file" : referenceSource(reference)} ·{" "}
          {onRemove
            ? reference.mime.split("/")[1].toUpperCase()
            : reference.mime}
        </small>
        {pending ? (
          <small role="status">
            {reference.transfer === "checking"
              ? "Checking file…"
              : "Uploading to fal storage…"}
          </small>
        ) : !issue ? (
          <small>
            {loaded ? "Preview ready" : "Checking preview…"}
            {!reference.url_expires_at && " · Expiry unknown"}
          </small>
        ) : (
          <span className="reference-warning" role="status">
            Preview unavailable. {issue}
          </span>
        )}
      </div>
      {onRemove && (
        <button
          type="button"
          className="icon-button"
          data-reference-index={index}
          aria-label={`Remove reference ${index + 1}: ${label}`}
          disabled={disabled}
          onClick={() => onRemove(index)}
        >
          <X size={16} />
        </button>
      )}
    </li>
  );
}

export function ReferenceAttachments({
  references,
  targetIndex = -1,
  onLastRemove,
  onRemove,
  onImageReady,
  disabled,
}: {
  references: Reference[];
  targetIndex?: number;
  onLastRemove?: () => void;
  onImageReady?: (ref: Reference, ready: boolean) => void;
  onRemove?: (index: number) => void;
  disabled?: boolean;
}) {
  const lists = useRef<HTMLDivElement>(null);
  if (!references.length) return null;
  const card = (reference: Reference, index: number) => (
    <ReferenceCard
      key={reference.localId ?? "legacy-" + index + ":" + reference.url}
      reference={reference}
      index={index}
      target={index === targetIndex}
      onRemove={
        onRemove &&
        ((index) => {
          const buttons = Array.from(
            lists.current?.querySelectorAll("li > button") ?? [],
          );
          const position = buttons.findIndex(
            (button) =>
              button.getAttribute("data-reference-index") === String(index),
          );
          const next = buttons[position + 1] ?? buttons[position - 1];
          if (next instanceof HTMLElement && next !== document.activeElement)
            next.focus();
          else onLastRemove?.();
          onRemove(index);
        })
      }
      onImageReady={onImageReady}
      disabled={disabled}
    />
  );
  const target = references[targetIndex];
  const otherCards = references.map((reference, index) =>
    index === targetIndex ? null : card(reference, index),
  );
  const attachments = (
    <ul
      className="reference-attachments"
      aria-label={
        target
          ? "Additional references"
          : onRemove
            ? "Attached references"
            : "Submitted references"
      }
    >
      {otherCards}
    </ul>
  );
  if (!onRemove) return attachments;
  return (
    <div className="reference-lists" data-has-target={!!target} ref={lists}>
      {target && (
        <ul
          className="reference-attachments target-reference"
          aria-label="Refinement target"
        >
          {card(target, targetIndex)}
        </ul>
      )}
      {(!target || references.length > 1) && attachments}
    </div>
  );
}
