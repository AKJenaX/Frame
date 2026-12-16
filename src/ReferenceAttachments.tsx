import { useState } from "react";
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
            onError={() => setFailed(true)}
          />
        ) : (
          <img
            src={reference.url}
            alt={`Image reference: ${label}`}
            loading={onImageReady ? "eager" : "lazy"}
            onLoad={() => onImageReady?.(reference, true)}
            referrerPolicy="no-referrer"
            onError={() => {
              setFailed(true);
              onImageReady?.(reference, false);
            }}
          />
        )}
      </div>
      <div className="reference-details">
        <strong title={label}>{label}</strong>
        <small>
          {referenceSource(reference)} · {onRemove
            ? reference.mime.split("/")[1].toUpperCase()
            : reference.mime}
        </small>
        {issue && (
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
  onRemove,
  onImageReady,
  disabled,
}: {
  references: Reference[];
  onImageReady?: (ref: Reference, ready: boolean) => void;
  onRemove?: (index: number) => void;
  disabled?: boolean;
}) {
  if (!references.length) return null;
  return (
    <ul
      className="reference-attachments"
      aria-label={onRemove ? "Attached references" : "Submitted references"}
    >
      {references.map((reference, index) => (
        <ReferenceCard
          key={`${reference.url}:${reference.mime}:${reference.name}:${index}`}
          reference={reference}
          index={index}
          onRemove={onRemove}
          onImageReady={onImageReady}
          disabled={disabled}
        />
      ))}
    </ul>
  );
}
