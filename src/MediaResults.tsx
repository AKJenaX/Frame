import { imageMounted, imageEnded, type MetricTurn } from "./execution-metrics";
import { Exposure } from "./Exposure";
import { ArtworkContext, InspectImage } from "./ArtworkViewer";
import {
  RefinementChoice,
  type RefinementChoiceValue,
} from "./RefinementChoice";
import { artworkKey } from "./artwork-index";
import { useContext, useState } from "react";
import { ExternalLink, Film, Image, ChevronDown } from "lucide-react";
import type { AgentArtifact } from "@fal-ai/client";
import type { Snapshot, Turn } from "./types";
import { supportedReferenceMime } from "./references";
import { mediaIssue } from "./recovery";
import { isEditingModel, isModelKind } from "./model";

// A submitted reference does not establish which edit the Agent actually made.
export function resultLabel(turn: Turn, request: number) {
  const kind = turn.modelTask?.kind;
  const prefix =
    turn.mode === "model" && isModelKind(kind) && isEditingModel(kind)
      ? "Edit result"
      : "Generated media";
  const sources = new Set<number>();
  for (const { source, sourceRequest } of turn.references) {
    if (
      source === "generated" &&
      sourceRequest !== undefined &&
      Number.isSafeInteger(sourceRequest) &&
      sourceRequest > 0 &&
      sourceRequest < request
    )
      sources.add(sourceRequest);
  }
  const basis = sources.size
    ? "References from " + Array.from(sources, (n) => "#" + n).join(", ")
    : turn.references.length
      ? "With references"
      : "";
  return [prefix + " #" + request, basis].filter(Boolean).join(" / ");
}

type MediaFileData = NonNullable<AgentArtifact["files"]>[number];
export type UseReference = (
  file: MediaFileData,
  name: string,
  artworkKey?: string,
  choice?: RefinementChoiceValue,
) => void;

export function ReuseReferenceButton({
  file,
  name,
  onUseReference,
  disabledReason,
  actionLabel,
}: {
  file: MediaFileData;
  name: string;
  onUseReference: UseReference;
  disabledReason?: string;
  actionLabel?: string;
}) {
  return (
    <button
      type="button"
      className="secondary"
      disabled={!!disabledReason}
      title={
        disabledReason ||
        actionLabel ||
        "Add this result to your draft. Review the instruction before sending."
      }
      onClick={() => {
        if (!disabledReason) onUseReference(file, name);
      }}
    >
      {actionLabel ??
        (file.mime_type.startsWith("image/")
          ? "Refine this image"
          : "Use as reference")}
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
function MediaFile({
  metricTurn,
  slot,
  itemKey,
  inDraft,
  file,
  name,
  onUseReference,
  reuseDisabledReason,
  label,
}: {
  metricTurn?: MetricTurn;
  slot: string;
  itemKey?: string;
  inDraft: boolean;
  file: MediaFileData;
  name: string;
  label?: string;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
}) {
  const [failed, setFailed] = useState(false),
    [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [dimensions, setDimensions] = useState("");
  const issue = mediaIssue(file);
  const session = useContext(ArtworkContext);
  const switching =
    file.mime_type.startsWith("image/") && !!session?.draftTarget && !inDraft;
  const previous = session?.draftTarget;
  const needsChoice = switching && previous && previous.url !== file.url;
  const request =
    (session?.turns.findIndex((turn) => turn.id === metricTurn?.id) ?? -1) + 1;
  const keepBlocked = session?.referenceLimitReason?.(file.url);
  const actionBlocked =
    reuseDisabledReason ||
    (!inDraft &&
      (issue ||
        (failed
          ? "This media could not load. Retry or refresh its links before reusing it."
          : !needsChoice && keepBlocked))) ||
    undefined;
  return (
    <div className="result" data-unavailable={!!issue || failed}>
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
                alt={name}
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
          </div>
        ) : file.mime_type.startsWith("video/") ? (
          <video
            key={attempt}
            controls
            playsInline
            aria-label="Generated video"
            onLoadedMetadata={(event) => {
              const duration = event.currentTarget.duration;
              if (Number.isFinite(duration) && duration > 0)
                setDimensions(duration.toFixed(1) + " s");
            }}
            src={file.url}
            preload="metadata"
            onError={() => {
              setDimensions("");
              setFailed(true);
            }}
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
            <strong>{label || "Generated media"}</strong>
            {inDraft && <span className="artwork-draft-badge">In draft</span>}
            {dimensions && <small>{dimensions}</small>}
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
        <div className="result-actions">
          {file.mime_type.startsWith("image/") && (
            <InspectImage
              src={file.url}
              alt={name}
              itemKey={itemKey}
              disabledReason={reuseDisabledReason}
              previewDisabled={!loaded || !!issue || failed}
              inToolbar
            />
          )}
          {onUseReference && supportedReferenceMime(file.mime_type) && (
            <section className="result-reference-action">
              {needsChoice ? (
                <RefinementChoice
                  className="secondary"
                  previous={previous}
                  next={{ name, request: request || undefined }}
                  disabledReason={actionBlocked}
                  keepDisabledReason={keepBlocked}
                  onChoose={(choice) =>
                    onUseReference(file, name, itemKey, choice)
                  }
                />
              ) : (
                <ReuseReferenceButton
                  file={file}
                  name={name}
                  onUseReference={(file, name) =>
                    onUseReference(file, name, itemKey)
                  }
                  disabledReason={actionBlocked}
                  actionLabel={
                    inDraft
                      ? "Continue refinement"
                      : switching
                        ? "Switch target"
                        : undefined
                  }
                />
              )}
              {actionBlocked && <small>{actionBlocked}</small>}
            </section>
          )}
        </div>
      </footer>
    </div>
  );
}
function ResultThumbnail({
  file,
  preview,
  label,
  selected,
  inDraft,
  onSelect,
}: {
  file: MediaFileData;
  preview?: MediaFileData;
  label: string;
  selected: boolean;
  inDraft: boolean;
  onSelect: () => void;
}) {
  const [failedUrls, setFailedUrls] = useState<string[]>([]);
  const candidate =
    preview && !mediaIssue(preview) && !failedUrls.includes(preview.url)
      ? preview
      : file.mime_type.startsWith("image/") && !mediaIssue(file)
        ? file
        : undefined;
  return (
    <button
      type="button"
      className="result-thumbnail"
      aria-label={"Select " + label + (inDraft ? ", in draft" : "")}
      aria-pressed={selected}
      onClick={(event) => {
        onSelect();
        event.currentTarget.closest(".result-layout")?.scrollIntoView({
          block: "nearest",
        });
      }}
    >
      <span className="result-thumbnail-image">
        {candidate && !failedUrls.includes(candidate.url) ? (
          <img
            src={candidate.url}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailedUrls((urls) => [...urls, candidate.url])}
          />
        ) : file.mime_type.startsWith("video/") ? (
          <Film size={19} aria-hidden="true" />
        ) : (
          <Image size={19} aria-hidden="true" />
        )}
        {inDraft && <span className="artwork-draft-badge">In draft</span>}
      </span>
      <span>{label}</span>
    </button>
  );
}

export function ArtifactCards({
  metricTurn,
  artifacts,
  prompt,
  label,
  onUseReference,
  reuseDisabledReason,
  artifactDetails,
}: {
  metricTurn?: MetricTurn;
  artifacts: AgentArtifact[];
  prompt?: string;
  label?: string;
  onUseReference?: UseReference;
  reuseDisabledReason?: string;
  artifactDetails?: (artifact: AgentArtifact) => string;
}) {
  const [selectedKey, setSelectedKey] = useState<string>();
  const draftTarget = useContext(ArtworkContext)?.draftTarget;
  if (!artifacts.length) return null;
  let images = 0;
  let videos = 0;
  let other = 0;
  const files = artifacts.flatMap((artifact) => {
    const results = (artifact.files || []).filter(
      (file) => file.role !== "thumbnail",
    );
    // An artifact thumbnail is safe to associate only with a single result.
    const preview =
      results.length === 1
        ? artifact.files?.find(
            (file) =>
              file.role === "thumbnail" && file.mime_type.startsWith("image/"),
          )
        : undefined;
    return results.map((file, slot) => ({
      artifact,
      file,
      preview,
      slot,
      key: artworkKey(metricTurn?.id ?? "", artifact.id, slot),
      name: file.mime_type.startsWith("image/")
        ? "Image " + ++images
        : file.mime_type.startsWith("video/")
          ? "Video " + ++videos
          : "File " + ++other,
    }));
  });
  const missing = artifacts.filter(
    (artifact) => !artifact.files?.some((file) => file.role !== "thumbnail"),
  );
  const selected =
    files.find(({ key }) => key === selectedKey) ??
    files.find(({ file }) => !mediaIssue(file)) ??
    files[0];
  const isDraftTarget = ({ key, file }: (typeof files)[number]) =>
    draftTarget?.key === key && draftTarget.url === file.url;
  return (
    <section
      className="request-results"
      aria-label={label || "Generated media"}
    >
      <header className="result-group-heading">
        <h3>{label || "Generated media"}</h3>
        <span>
          {files.length > 0 &&
            (files.length === 1 ? "1 result" : files.length + " results")}
        </span>
      </header>
      <div className="result-layout" data-has-picker={files.length > 1}>
        {files.length > 1 && (
          <div
            className="result-picker"
            role="group"
            aria-label="Choose artwork for this request"
          >
            {files.map((result) => (
              <ResultThumbnail
                key={result.key}
                label={result.name}
                file={result.file}
                preview={result.preview}
                selected={result.key === selected?.key}
                inDraft={isDraftTarget(result)}
                onSelect={() => setSelectedKey(result.key)}
              />
            ))}
          </div>
        )}
        {selected && (
          <div className="results result-stage">
            <MediaFile
              key={JSON.stringify([selected.key, selected.file.url])}
              metricTurn={metricTurn}
              slot={selected.artifact.id + ":" + selected.slot}
              itemKey={metricTurn && selected.key}
              inDraft={isDraftTarget(selected)}
              file={selected.file}
              label={selected.name}
              name={selected.name}
              onUseReference={onUseReference}
              reuseDisabledReason={reuseDisabledReason}
            />
          </div>
        )}
      </div>
      {missing.map((artifact) => (
        <div className="error" role="alert" key={artifact.id}>
          Artifact {artifact.id} has no available result files. It may still be
          processing, expired, or unavailable. Refresh media links to check
          again.
        </div>
      ))}
      {prompt && (
        <details className="result-context">
          <summary>
            Original creative brief <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <p>{prompt}</p>
        </details>
      )}
      {artifactDetails && (
        <details className="trace">
          <summary>Artifact details</summary>
          <ul>
            {artifacts.map((artifact) => (
              <li className="operation-id" key={artifact.id}>
                {artifactDetails(artifact)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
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
        <button
          className="secondary refresh-media"
          disabled={disabled}
          onClick={onRefresh}
        >
          Refresh media links
        </button>
      )}
    </>
  );
}
