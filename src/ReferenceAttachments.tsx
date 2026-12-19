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
  onRemove,
  onImageReady,
  disabled,
}: {
  reference: Reference;
  index: number;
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
    <li className="reference-card">
      <div className="reference-preview">
        {issue ? (
          <span aria-label="Preview unavailable">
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
        <strong title={label}>{label}</strong>
        <small>
          {referenceSource(reference)} ·{" "}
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
  onLastRemove,
  onRemove,
  onImageReady,
  disabled,
}: {
  references: Reference[];
  onLastRemove?: () => void;
  onImageReady?: (ref: Reference, ready: boolean) => void;
  onRemove?: (index: number) => void;
  disabled?: boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  if (!references.length) return null;
  return (
    <ul
      className="reference-attachments"
      ref={list}
      aria-label={onRemove ? "Attached references" : "Submitted references"}
    >
      {references.map((reference, index) => (
        <ReferenceCard
          key={reference.localId ?? `legacy-${index}`}
          reference={reference}
          index={index}
          onRemove={
            onRemove &&
            ((index) => {
              const buttons = list.current?.querySelectorAll("li > button");
              const next = buttons?.[index + 1] ?? buttons?.[index - 1];
              if (next instanceof HTMLElement) next.focus();
              else onLastRemove?.();
              onRemove(index);
            })
          }
          onImageReady={onImageReady}
          disabled={disabled}
        />
      ))}
    </ul>
  );
}
