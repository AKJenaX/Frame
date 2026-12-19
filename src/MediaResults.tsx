import { imageMounted, imageEnded, type MetricTurn } from "./execution-metrics";
import { Exposure } from "./Exposure";
import { useRef, useState } from "react";
import { ExternalLink, Film, Image, Maximize2, X } from "lucide-react";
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

export function MediaFailure({
  issue,
  retry,
}: {
  issue?: string;
  retry: () => void;
}) {
  return (
    <section className="error" role="alert">
      {issue ||
        "This media file could not load. The link may have expired, or the format or network may be unavailable."}
      {!issue && (
        <button type="button" className="secondary" onClick={retry}>
          Retry media load
        </button>
      )}
      <p>
        Use Refresh media links below to re-read this result. This does not
        generate or charge for new media.
      </p>
    </section>
  );
}
export function InspectImage({ src, alt }: { src: string; alt: string }) {
  const [expanded, setExpanded] = useState(false);
  const preview = useRef<HTMLDialogElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  return (
    <>
      <button
        className="inspect-print"
        type="button"
        aria-label="Preview image in studio"
        onClick={() => {
          setUnavailable(false);
          setExpanded(true);
          preview.current?.showModal();
        }}
      >
        <Maximize2 size={17} />
      </button>
      <dialog
        className="print-view"
        onClose={() => setExpanded(false)}
        aria-label="Image preview"
        ref={preview}
        onClick={(e) => {
          if (e.target === e.currentTarget) preview.current?.close();
        }}
      >
        <button
          type="button"
          aria-label="Close preview"
          onClick={() => preview.current?.close()}
        >
          <X size={20} />
        </button>
        {unavailable ? (
          <p role="alert">
            Preview unavailable. Close to return to the original artwork.
          </p>
        ) : (
          expanded && (
            <img src={src} alt={alt} onError={() => setUnavailable(true)} />
          )
        )}
      </dialog>
    </>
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
  const [dimensions, setDimensions] = useState("");
  const issue = mediaIssue(file);
  return (
    <div className="result">
      {!issue &&
        !failed &&
        (file.mime_type.startsWith("image/") ? (
          <div className="print">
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
                  setDimensions(
                    e.currentTarget.naturalWidth +
                      " × " +
                      e.currentTarget.naturalHeight,
                  );
                  setLoaded(true);
                }}
                loading="lazy"
                onError={(e) => {
                  imageEnded(e.currentTarget, false);
                  setDimensions("");
                  setFailed(true);
                }}
              />
              {!loaded && (
                <span className="image-loading" role="status">
                  <Exposure /> <span>Loading preview…</span>
                </span>
              )}
            </a>
            {loaded && (
              <InspectImage src={file.url} alt="Generated creative result" />
            )}
          </div>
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
        <MediaFailure
          issue={issue || undefined}
          retry={() => {
            setLoaded(false);
            setFailed(false);
            setAttempt((a) => a + 1);
          }}
        />
      )}
      <footer className="result-footer">
        <div className="media-bar">
          <span>
            {file.mime_type.startsWith("video/") ? (
              <Film size={14} />
            ) : (
              <Image size={14} />
            )}{" "}
            Generated media{dimensions && " · " + dimensions}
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
            {!issue && !failed && reuseDisabledReason && (
              <small>{reuseDisabledReason}</small>
            )}
          </section>
        )}
      </footer>
      {prompt && (
        <details className="result-context">
          <summary>Original creative brief</summary>
          <p>{prompt}</p>
        </details>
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
