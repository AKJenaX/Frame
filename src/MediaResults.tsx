import { imageMounted, imageEnded, type MetricTurn } from "./execution-metrics";
import { useState } from "react";
import { ExternalLink, Film, Image } from "lucide-react";
import type { AgentArtifact } from "@fal-ai/client";
import type { Snapshot } from "./types";
import { supportedReferenceMime } from "./references";
import { mediaIssue } from "./recovery";

type MediaFileData = NonNullable<AgentArtifact["files"]>[number];
export type UseReference = (file: MediaFileData, name: string) => void;

export function ReuseReferenceButton({
  file,
  name,
  onUseReference,
  disabledReason,
}: {
  file: MediaFileData;
  name: string;
  onUseReference: UseReference;
  disabledReason?: string;
}) {
  return (
    <button
      type="button"
      className="secondary"
      disabled={!!disabledReason}
      title={
        disabledReason ||
        "Add this result to your draft. Review the instruction before sending."
      }
      onClick={() => {
        if (!disabledReason) onUseReference(file, name);
      }}
    >
      {file.mime_type.startsWith("image/")
        ? "Refine this image"
        : "Use as reference"}
    </button>
  );
}

function MediaFile({
  metricTurn,
  slot,
  file,
  name,
  onUseReference,
  reuseDisabledReason,
  prompt,
}: {
  metricTurn?: MetricTurn;
  slot: string;
  file: MediaFileData;
  name: string;
  prompt?: string;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
}) {
  const [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const issue = mediaIssue(file);
  return (
    <div className="result">
      {!issue &&
        !failed &&
        (file.mime_type.startsWith("image/") ? (
          <a
            className="image-preview"
            href={file.url}
            target="_blank"
            rel="noreferrer"
            aria-label="View full-size image in a new tab"
          >
            <img
              key={attempt}
              ref={(node) => imageMounted(node, metricTurn, slot)}
              src={file.url}
              alt="Generated creative result"
              data-loaded={loaded}
              onLoad={(e) => {
                imageEnded(e.currentTarget, true);
                setLoaded(true);
              }}
              loading="lazy"
              onError={(e) => {
                imageEnded(e.currentTarget, false);
                setFailed(true);
              }}
            />
          </a>
        ) : file.mime_type.startsWith("video/") ? (
          <video
            key={attempt}
            controls
            src={file.url}
            preload="metadata"
            onError={() => setFailed(true)}
          />
        ) : (
          <p>Generated {file.mime_type} file</p>
        ))}
      {(issue || failed) && (
        <section className="error" role="alert">
          {issue ||
            "This media file could not load. The link may have expired, or the format or network may be unavailable."}
          {!issue && !failed && (
            <button
              className="secondary"
              onClick={() => {
                setLoaded(false);
                setFailed(false);
                setAttempt((a) => a + 1);
              }}
            >
              Retry media load
            </button>
          )}
          <p>
            Use Refresh media links below to re-read this result. This does not
            generate or charge for new media.
          </p>
        </section>
      )}
      <div>
        <span>
          {file.mime_type.startsWith("video/") ? (
            <Film size={14} />
          ) : (
            <Image size={14} />
          )}{" "}
          Generated media
        </span>
        {!issue && (
          <a
            href={file.url}
            target="_blank"
            rel="noreferrer"
            aria-label="Open generated media"
          >
            Open <ExternalLink size={15} />
          </a>
        )}
      </div>
      {prompt && (
        <details className="result-context">
          <summary>Original creative brief</summary>
          <p>{prompt}</p>
        </details>
      )}
      {onUseReference && supportedReferenceMime(file.mime_type) && (
        <section className="result-reference-action">
          <ReuseReferenceButton
            file={file}
            name={name}
            onUseReference={onUseReference}
            disabledReason={
              issue ||
              (failed
                ? "This media could not load. Retry or refresh its links before reusing it."
                : reuseDisabledReason)
            }
          />
        </section>
      )}
    </div>
  );
}
export function ArtifactCards({
  metricTurn,
  artifacts,
  prompt,
  onUseReference,
  reuseDisabledReason,
}: {
  metricTurn?: MetricTurn;
  artifacts: AgentArtifact[];
  prompt?: string;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
}) {
  return (
    <div className="results">
      {artifacts.map((a) => {
        const files = (a.files || []).filter((f) => f.role !== "thumbnail");
        return files.length ? (
          files.map((f, i) => (
            <MediaFile
              metricTurn={metricTurn}
              slot={`${a.id}:${i}`}
              key={`${a.id}:${i}:${f.url}`}
              file={f}
              prompt={prompt}
              name={`Generated ${f.mime_type.startsWith("video/") ? "video" : "image"} ${a.id} (${i + 1})`}
              onUseReference={onUseReference}
              reuseDisabledReason={reuseDisabledReason}
            />
          ))
        ) : (
          <div className="error" role="alert" key={a.id}>
            Artifact {a.id} has no available result files. It may still be
            processing, expired, or unavailable. Refresh media links to check
            again.
          </div>
        );
      })}
    </div>
  );
}
export function MediaResults({
  snapshot,
  onRefresh,
  disabled,
  onUseReference,
  reuseDisabledReason,
  showCards = true,
}: {
  snapshot: Snapshot;
  onRefresh: () => void;
  disabled: boolean;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
  showCards?: boolean;
}) {
  const settled = ["completed", "incomplete", "failed", "cancelled"].includes(
    snapshot.status,
  );
  const hasResults = snapshot.artifacts.length > 0;
  return (
    <>
      {showCards && (
        <ArtifactCards
          artifacts={snapshot.artifacts}
          onUseReference={onUseReference}
          reuseDisabledReason={reuseDisabledReason}
        />
      )}
      {snapshot.mediaWarnings?.map((w) => (
        <div className="error" role="alert" key={w.artifactId}>
          {w.message}
        </div>
      ))}
      {settled && !hasResults && (
        <p className="assistant-text">
          No media files were returned for this response. The agent may have
          replied with text only, or generation may not have completed.
        </p>
      )}
      {(hasResults || settled) && (
        <button className="secondary" disabled={disabled} onClick={onRefresh}>
          Refresh media links
        </button>
      )}
    </>
  );
}
