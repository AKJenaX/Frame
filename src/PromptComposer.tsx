import type { RefObject } from "react";
import {
  ArrowUp,
  Link,
  ImagePlus,
  Sparkles,
  Square,
  Info,
  CornerDownLeft,
  ChevronDown,
} from "lucide-react";
import type { Reference } from "./types";
import { ReferenceAttachments } from "./ReferenceAttachments";
import { refinementTargetIndex } from "./references";

type Props = {
  modeControls?: React.ReactNode;
  campaignControls?: React.ReactNode;
  campaignSummary?: React.ReactNode;
  policyNote?: React.ReactNode;
  refining?: boolean;
  targetUrl?: string;
  onExitRefinement?: () => void;
  onImageReady?: (ref: Reference, ready: boolean) => void;
  prompt: string;
  onPrompt: (value: string) => void;
  onSubmit: () => void;
  waiting: boolean;
  busy: boolean;
  uploading: boolean;
  cancelling: boolean;
  references: Reference[];
  notice: string;
  error: string;
  onRemove: (index: number) => void;
  onUpload: (file: File) => void;
  fileInput: RefObject<HTMLInputElement | null>;
  canSend: boolean;
  canCancel: boolean;
  onCancel: () => void;
  urlOpen: boolean;
  onToggleUrl: () => void;
  url: string;
  onUrl: (value: string) => void;
  mime: Reference["mime"];
  onMime: (value: Reference["mime"]) => void;
  onAttachUrl: () => boolean | void;
  modeUnknown?: boolean;
  modelLabel?: string;
  modelEditing?: boolean;
};

function focusLinkField(field: HTMLInputElement | null) {
  field?.focus();
}

function focusPromptOrLink() {
  const prompt = document.getElementById("prompt");
  if (prompt instanceof HTMLTextAreaElement && !prompt.disabled) prompt.focus();
  else document.getElementById("reference-link-trigger")?.focus();
}

/** Controlled presentation; App retains command persistence and network actions. */
export function PromptComposer(props: Props) {
  const { busy, waiting, uploading, references } = props;
  const textToImage = !!props.modelLabel && !props.modelEditing;
  const linkOpen = props.urlOpen && !textToImage;
  const imageTypes = "image/jpeg,image/png,image/webp";
  const refining = props.refining;
  const targetIndex = refining
    ? refinementTargetIndex(references, props.targetUrl)
    : undefined;
  const needsEditor = textToImage && (refining || references.length > 0);
  const needsImage =
    refining && !references.some((ref) => ref.mime.startsWith("image/"));
  const limit = props.modelLabel ? 2000 : 8000;
  const canSend =
    props.canSend &&
    !uploading &&
    !references.some((ref) => ref.transfer) &&
    !needsEditor &&
    !needsImage &&
    (!props.modelEditing ||
      (references.length > 0 &&
        references.every((ref) => ref.mime.startsWith("image/"))));
  return (
    <>
      <div className={`composer ${busy ? "is-processing" : ""}`}>
        <div className="composer-caption" hidden={!refining}>
          <span>
            <Sparkles size={13} />{" "}
            {refining ? "REFINE THIS IMAGE" : "IMAGE BRIEF"}
          </span>
          {refining ? (
            <button
              type="button"
              className="exit-edit"
              disabled={busy || uploading}
              onClick={props.onExitRefinement}
            >
              Exit refinement &amp; clear references
            </button>
          ) : null}
        </div>
        {(refining || needsEditor) && (
          <p className="edit-intent" role="status">
            {needsEditor && "Choose an Image editing model. "}
            {needsImage
              ? "Attach an image to refine."
              : "Describe what to change and what to keep, then press Send."}
          </p>
        )}
        <ReferenceAttachments
          references={references}
          targetIndex={targetIndex}
          disabled={busy}
          onRemove={props.onRemove}
          onLastRemove={focusPromptOrLink}
          onImageReady={props.onImageReady}
        />
        {props.notice && (
          <p className="reference-notice" role="status">
            {props.notice}
          </p>
        )}
        <label className="sr-only" htmlFor="prompt">
          Describe your creative idea
        </label>
        <div className="composer-writing-layout" data-campaign={!!props.campaignSummary}>
          <div className="writing-area">
            <span className="prompt-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <textarea
              id="prompt"
              aria-describedby="brief-notes"
              rows={2}
              placeholder={
                waiting
                  ? "Answer the question above to continue…"
                  : refining
                    ? "Keep the composition, soften the light…"
                    : references.length
                      ? "Describe how to use your references…"
                      : "Describe the world you want to create…"
              }
              value={props.prompt}
              disabled={busy || waiting}
              maxLength={limit}
              onChange={(event) => props.onPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  if (canSend) props.onSubmit();
                }
              }}
            />
            {props.prompt.length > 0 && (
              <small
                className="character-count"
                data-near-limit={props.prompt.length >= limit * 0.9}
              >
                {props.prompt.length} / {limit}
              </small>
            )}
          </div>
          {props.campaignSummary}
        </div>
        <div className="composer-tools">
          <div className="row">
            <div
              className="reference-tools"
              role="group"
              aria-label="Reference sources"
            >
              <button
                type="button"
                className="attachment-button"
                disabled={textToImage || busy || references.length >= 4}
                data-hint="Select a file to upload to fal or reuse a recent upload"
                aria-label={
                  props.modelEditing
                    ? "Upload image reference"
                    : "Upload image or video reference"
                }
                onClick={() => props.fileInput.current?.click()}
              >
                <ImagePlus size={17} />
                <span>Upload</span>
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Attach media URL"
                id="reference-link-trigger"
                data-hint="Attach an HTTPS link without uploading"
                aria-expanded={linkOpen}
                disabled={textToImage || busy || references.length >= 4}
                onClick={props.onToggleUrl}
              >
                <Link size={17} />
                <span>Link</span>
              </button>
            </div>
            {props.modeControls ?? (
              <span className="auto-label">
                <Sparkles size={13} />{" "}
                {props.modeUnknown
                  ? "Choose execution mode"
                  : props.modelLabel || "Agent chooses the model"}
              </span>
            )}
          </div>
          {busy ? (
            <button
              type="button"
              className="send stop"
              data-hint="Request cancellation"
              aria-label="Cancel generation"
              disabled={!props.canCancel}
              onClick={props.onCancel}
            >
              <Square size={14} />{" "}
              <span>{props.cancelling ? "Cancelling…" : "Cancel"}</span>
            </button>
          ) : (
            <button
              type="button"
              className="send"
              aria-label="Send creative request"
              disabled={!canSend}
              onClick={props.onSubmit}
            >
              <span>{refining ? "Refine" : "Send"}</span> <ArrowUp size={17} />
            </button>
          )}
        </div>
        <input
          className="sr-only"
          disabled={textToImage || busy || references.length >= 4}
          tabIndex={-1}
          ref={props.fileInput}
          type="file"
          accept={
            props.modelEditing
              ? imageTypes
              : imageTypes + ",video/mp4,video/webm"
          }
          onChange={(event) => {
            if (event.target.files?.[0]) props.onUpload(event.target.files[0]);
            event.target.value = "";
          }}
        />
        {linkOpen && (
          <form
            className="url-form"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.defaultPrevented) return;
              event.preventDefault();
              props.onToggleUrl();
              document.getElementById("reference-link-trigger")?.focus();
            }}
            onSubmit={(event) => {
              event.preventDefault();
              if (props.onAttachUrl()) focusPromptOrLink();
            }}
          >
            <label className="sr-only" htmlFor="reference-url">
              Public media URL
            </label>
            <input
              id="reference-url"
              ref={focusLinkField}
              type="url"
              required
              aria-describedby="link-explainer"
              placeholder="https://…/reference.png"
              value={props.url}
              onChange={(event) => props.onUrl(event.target.value)}
            />
            <select
              value={props.mime}
              onChange={(event) =>
                props.onMime(event.target.value as Reference["mime"])
              }
              aria-label="Reference media type"
            >
              <option value="image/png">PNG image</option>
              <option value="image/jpeg">JPEG image</option>
              <option value="image/webp">WebP image</option>
              {!props.modelEditing && (
                <>
                  <option value="video/mp4">MP4 video</option>
                  <option value="video/webm">WebM video</option>
                </>
              )}
            </select>
            <button
              className="secondary"
              disabled={references.length >= 4 || busy || uploading}
            >
              Attach
            </button>
            <small id="link-explainer">
              HTTPS links attach without uploading.
            </small>
          </form>
        )}
      </div>
      <div className="brief-notes" id="brief-notes">
        {props.campaignControls}
        {props.policyNote && (
          <div className="policy-note">
            <Info size={13} aria-hidden="true" />
            {props.policyNote}
          </div>
        )}
        <div className="composer-hint">
          <div className="source-guide">
            {references.some((ref) => ref.transfer === "checking") ? (
              <span role="status">Checking selected files for duplicates…</span>
            ) : uploading ? (
              <span role="status">Uploading file to fal storage…</span>
            ) : textToImage ? (
              "Text-to-image · prompt only"
            ) : (
              <details>
                <summary>
                  <ChevronDown size={13} />{" "}
                  {props.modelEditing
                    ? "Edit with 1–4 images"
                    : "Up to 4 references"}{" "}
                  · Files upload on selection
                </summary>
                <p>
                  {props.modelEditing
                    ? "Image editing · attach 1–4 image references"
                    : "Up to 4 references"}
                  {" · "}Selecting a file uploads it to fal storage unless
                  reused. HTTPS links attach without uploading.
                </p>
              </details>
            )}
          </div>
          <span className={busy ? "work-notice" : "shortcut-note"}>
            {busy ? (
              props.cancelling ? (
                "Requesting cancellation…"
              ) : (
                "Working on your idea…"
              )
            ) : (
              <>
                <kbd>
                  <CornerDownLeft size={11} /> Enter
                </kbd>{" "}
                to send · Shift + Enter for a new line
              </>
            )}
          </span>
        </div>
      </div>
      {props.error && (
        <div className="error" role="alert">
          {props.error}
        </div>
      )}
    </>
  );
}
