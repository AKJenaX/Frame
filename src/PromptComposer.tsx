import type { RefObject } from "react";
import { ArrowUp, Link, Paperclip, Sparkles, Square } from "lucide-react";
import type { Reference } from "./types";
import { ReferenceAttachments } from "./ReferenceAttachments";

type Props = {
  refining?: boolean;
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
  onAttachUrl: () => void;
  modeUnknown?: boolean;
  modelLabel?: string;
  modelEditing?: boolean;
};

/** Controlled presentation; App retains command persistence and network actions. */
export function PromptComposer(props: Props) {
  const { busy, waiting, uploading, references } = props;
  const textToImage = !!props.modelLabel && !props.modelEditing;
  const imageTypes = "image/jpeg,image/png,image/webp";
  const refining = props.refining;
  const needsEditor = textToImage && (refining || references.length > 0);
  const needsImage =
    refining && !references.some((ref) => ref.mime.startsWith("image/"));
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
        <div className="composer-caption">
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
            {needsEditor && "Choose an Image editing model above. "}
            {needsImage
              ? "Attach an image to refine."
              : "Describe what to change and what to keep, then press Send."}
          </p>
        )}
        <label className="sr-only" htmlFor="prompt">
          Describe your creative idea
        </label>
        <textarea
          id="prompt"
          placeholder={
            waiting
              ? "Answer the question above to continue…"
              : refining
                ? "Keep the composition, soften the light…"
                : "Describe the image you want to create…"
          }
          value={props.prompt}
          disabled={busy || waiting}
          maxLength={props.modelLabel ? 2000 : 8000}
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
        <ReferenceAttachments
          references={references}
          disabled={busy}
          onRemove={props.onRemove}
          onImageReady={props.onImageReady}
        />
        {props.notice && (
          <p className="reference-notice" role="status">
            {props.notice}
          </p>
        )}
        <div className="composer-tools">
          <div className="row">
            <button
              type="button"
              className="attachment-button"
              disabled={textToImage || busy || references.length >= 4}
              title="Select a file to upload or reuse a recent upload"
              aria-label={
                props.modelEditing
                  ? "Upload image reference"
                  : "Upload image or video reference"
              }
              onClick={() => props.fileInput.current?.click()}
            >
              <Paperclip size={17} />
              <span>Add reference</span>
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Attach media URL"
              aria-expanded={props.urlOpen}
              disabled={textToImage || busy || references.length >= 4}
              onClick={props.onToggleUrl}
            >
              <Link size={17} />
            </button>
            <span className="tool-divider" />
            <span className="auto-label">
              <Sparkles size={13} />{" "}
              {props.modeUnknown
                ? "Choose execution mode"
                : props.modelLabel || "Agent chooses the model"}
            </span>
          </div>
          {busy ? (
            <button
              type="button"
              className="send stop"
              aria-label="Cancel generation"
              disabled={!props.canCancel}
              onClick={props.onCancel}
            >
              <Square size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="send"
              aria-label="Send creative request"
              disabled={!canSend}
              onClick={props.onSubmit}
            >
              <span>Send</span> <ArrowUp size={17} />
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
        {props.urlOpen && !textToImage && (
          <form
            className="url-form"
            onSubmit={(event) => {
              event.preventDefault();
              props.onAttachUrl();
            }}
          >
            <label className="sr-only" htmlFor="reference-url">
              Public media URL
            </label>
            <input
              id="reference-url"
              type="url"
              required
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
          </form>
        )}
      </div>
      <div className="composer-hint">
        <span>
          {references.some((ref) => ref.transfer === "checking") ? (
            <span role="status">Checking selected files for duplicates…</span>
          ) : uploading ? (
            <span role="status">Uploading file to fal storage…</span>
          ) : textToImage ? (
            "Text-to-image · prompt only"
          ) : (
            <>
              {props.modelEditing
                ? "Image editing · attach 1–4 image references"
                : "Up to 4 references"}
              <br />
              Selecting a file uploads it to fal storage unless a recent upload
              can be reused. HTTPS links attach without uploading.
            </>
          )}
        </span>
        <span>
          {busy
            ? props.cancelling
              ? "Requesting cancellation…"
              : "Working on your idea…"
            : "Enter to send · Shift + Enter for a new line"}
        </span>
      </div>
      {props.error && (
        <div className="error" role="alert">
          {props.error}
        </div>
      )}
    </>
  );
}
