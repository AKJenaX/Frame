import { createContext, useContext, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Maximize2,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { artworkIndex, artworkVersions, type Artwork } from "./artwork-index";
import { ArtworkComparison, VersionHistory } from "./ArtworkVersions";
import {
  RefinementChoice,
  type RefinementChoiceValue,
} from "./RefinementChoice";
import { mediaIssue } from "./recovery";
import { supportedReferenceMime } from "./references";
import type { Turn } from "./types";

// Only the open viewer indexes the conversation. No prefetching signed URLs.
export const ArtworkContext = createContext<{
  turns: Turn[];
  approvedKeys?: ReadonlySet<string>;
  approve?: (art: Artwork, shouldApprove: boolean) => string | undefined;
  draftTarget?: { url: string; key?: string; name: string; request?: number };
  referenceLimitReason?: (url: string) => string | undefined;
  refine: (art: Artwork, choice?: RefinementChoiceValue) => void;
} | null>(null);

export function InspectImage({
  src,
  alt,
  itemKey,
  disabledReason,
  inToolbar = false,
  previewDisabled = false,
}: {
  src: string;
  alt: string;
  itemKey?: string;
  disabledReason?: string;
  inToolbar?: boolean;
  previewDisabled?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  return (
    <>
      <button
        type="button"
        className={inToolbar ? "inspect-print inspect-action" : "inspect-print"}
        aria-label="Preview image in studio"
        disabled={previewDisabled}
        onClick={() => {
          setExpanded(true);
          dialog.current?.showModal();
        }}
      >
        <Maximize2 size={16} />
        <span>Inspect</span>
      </button>
      <dialog
        className="print-view"
        ref={dialog}
        aria-label="Image preview"
        onClose={() => setExpanded(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {expanded && (
          <Viewer
            src={src}
            alt={alt}
            itemKey={itemKey}
            disabledReason={disabledReason}
            close={close}
          />
        )}
      </dialog>
    </>
  );
}

function Viewer({
  src,
  alt,
  itemKey,
  disabledReason,
  close,
}: {
  src: string;
  alt: string;
  itemKey?: string;
  disabledReason?: string;
  close: () => void;
}) {
  const session = useContext(ArtworkContext);
  const turns = session?.turns;
  const images = useMemo(
    () => (itemKey && turns ? artworkIndex(turns) : []),
    [itemKey, turns],
  );
  const [key, select] = useState(itemKey);
  const index = images.findIndex((item) => item.key === key);
  const current = images[index];
  const url = current?.file.url ?? src;
  const [zoom, setZoom] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const source = current?.editSource;
  const comparing = !!source && comparisonOpen;
  const versions = useMemo(
    () => (current ? artworkVersions(images, current) : []),
    [images, current],
  );
  const hasHistory = !!source || versions.length > 1;
  const [loaded, setLoaded] = useState("");
  const [failed, setFailed] = useState("");
  const unavailable = current
    ? mediaIssue(current.file)
    : key
      ? "This artwork is no longer in this conversation."
      : undefined;
  const error =
    unavailable ||
    (failed === url
      ? "Preview unavailable. Close to refresh the media link."
      : "");
  const ready = loaded === url && !error;
  const approved = !!current && !!session?.approvedKeys?.has(current.key);
  const canRefine =
    current && session && supportedReferenceMime(current.file.mime_type);
  const inDraft =
    current &&
    current.key === session?.draftTarget?.key &&
    current.file.url === session?.draftTarget?.url;
  const switching = !!session?.draftTarget && !inDraft;
  const previous = session?.draftTarget;
  const needsChoice =
    switching && previous && previous.url !== current?.file.url;
  const keepBlocked =
    current && session?.referenceLimitReason?.(current.file.url);
  const actionBlocked =
    disabledReason || (!needsChoice && keepBlocked) || undefined;
  function selectArtwork(next: string) {
    if (next === key) return;
    setApprovalError("");
    setZoom(false);
    setFailed("");
    setLoaded("");
    setComparisonOpen(false);
    select(next);
  }
  const move = (step: number) => {
    const next = images[index + step];
    if (next) selectArtwork(next.key);
  };
  return (
    <div
      className="viewer-layout"
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          zoom ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          index < 0
        )
          return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          move(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="viewer-tools">
        <strong aria-live="polite">
          {current
            ? "Request #" + current.request
            : itemKey
              ? "Artwork"
              : "Sample artwork"}
        </strong>
        <button
          type="button"
          disabled={!ready || comparing}
          aria-label={zoom ? "Fit image" : "Zoom in"}
          onClick={() => setZoom(!zoom)}
        >
          {zoom ? <ZoomOut size={19} /> : <ZoomIn size={19} />}
        </button>
        {!error &&
          (new URL(url, location.href).origin === location.origin ? (
            <a href={url} download aria-label="Download image">
              <Download size={19} />
            </a>
          ) : (
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              aria-label="Open full image to save"
              title="Open full image to save"
            >
              <ExternalLink size={18} />
            </a>
          ))}
        <button
          autoFocus
          type="button"
          aria-label="Close preview"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div
        className="viewer-artwork"
        data-has-history={hasHistory && historyOpen}
      >
        {comparing && current && source ? (
          <ArtworkComparison current={current} source={source} />
        ) : (
          <div
            key={key ?? url}
            className="viewer-image"
            data-zoomed={zoom}
            tabIndex={zoom ? 0 : undefined}
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            {error ? (
              <p role="alert">{error}</p>
            ) : (
              <>
                {!ready && <span role="status">Loading image…</span>}
                <img
                  src={url}
                  alt={
                    current ? "Artwork from request " + current.request : alt
                  }
                  onLoad={() => setLoaded(url)}
                  onError={() => setFailed(url)}
                />
              </>
            )}
          </div>
        )}
        {hasHistory && historyOpen && current && (
          <VersionHistory
            versions={versions}
            current={current}
            onSelect={selectArtwork}
          />
        )}
      </div>
      {current && (
        <div className="viewer-caption">
          {images.length > 1 && (
            <div className="viewer-step">
              <button
                type="button"
                aria-label="Previous artwork"
                aria-disabled={!index}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={19} />
              </button>
              <span aria-live="polite">
                {index + 1} / {images.length}
              </span>
              <button
                type="button"
                aria-label="Next artwork"
                aria-disabled={index === images.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          )}
          <div className="viewer-brief" title={current.prompt}>
            {current.prompt}
          </div>
          {session?.approve && (
            <button
              type="button"
              className="viewer-version-action viewer-approve"
              aria-label="Approve image"
              aria-pressed={approved}
              disabled={!approved && (!ready || !!unavailable)}
              onClick={() =>
                setApprovalError(session.approve?.(current, !approved) ?? "")
              }
            >
              <Check size={15} aria-hidden="true" />{" "}
              {approved ? "Approved" : "Approve"}
            </button>
          )}
          {approvalError && <small role="alert">{approvalError}</small>}
          {hasHistory && (
            <button
              type="button"
              className="viewer-version-action"
              aria-pressed={historyOpen}
              onClick={() => setHistoryOpen(!historyOpen)}
            >
              Version history
            </button>
          )}
          {source && (
            <button
              type="button"
              className="viewer-version-action"
              aria-pressed={comparing}
              onClick={() => {
                setZoom(false);
                if (comparing) setLoaded("");
                setComparisonOpen(!comparisonOpen);
              }}
            >
              Compare with source
            </button>
          )}
          {canRefine &&
            (needsChoice ? (
              <RefinementChoice
                className="viewer-refine"
                previous={previous}
                next={current}
                icon={<Sparkles size={16} />}
                disabledReason={
                  actionBlocked ||
                  (!ready ? "Wait for the preview to load." : undefined)
                }
                keepDisabledReason={keepBlocked}
                onChoose={(choice) => {
                  close();
                  session.refine(current, choice);
                }}
              />
            ) : (
              <button
                type="button"
                className="viewer-refine"
                disabled={(!ready && !inDraft) || !!actionBlocked}
                title={actionBlocked}
                onClick={() => {
                  if ((!ready && !inDraft) || actionBlocked) return;
                  close();
                  session.refine(current);
                }}
              >
                <Sparkles size={16} />
                {inDraft
                  ? "Continue refinement"
                  : switching
                    ? "Switch target"
                    : "Refine"}
              </button>
            ))}
          {canRefine && actionBlocked && <small>{actionBlocked}</small>}
        </div>
      )}
    </div>
  );
}
