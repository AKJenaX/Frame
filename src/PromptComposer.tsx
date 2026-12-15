import type { RefObject } from "react";
import {
  ArrowUp,
  Film,
  Image,
  Link,
  Paperclip,
  Sparkles,
  Square,
} from "lucide-react";
import type { Reference } from "./types";
import { ReferenceAttachments } from "./ReferenceAttachments";

type Props = {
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
  modelLabel?: string;
};

/** Controlled presentation; App retains command persistence and network actions. */
export function PromptComposer(props: Props) {
  const { busy, waiting, uploading, references } = props;
  return (
    <>
      <div className={`composer ${busy ? "is-processing" : ""}`}>
        <div className="composer-caption">
          <span>
            <Sparkles size={13} /> FROM IDEA TO IMAGE & MOTION
          </span>
          <span>FRAME STUDIO</span>
        </div>
        <label className="sr-only" htmlFor="prompt">
          Describe your creative idea
        </label>
        <textarea
          id="prompt"
          placeholder={
            waiting
              ? "Answer the question above to continue…"
              : "Describe a scene. Set a mood. Bring an idea to life…"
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
              props.onSubmit();
            }
          }}
        />
        <ReferenceAttachments
          references={references}
          disabled={busy || uploading}
          onRemove={props.onRemove}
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
              disabled={
                !!props.modelLabel ||
                busy ||
                uploading ||
                references.length >= 4
              }
              title="Upload a reference"
              aria-label="Upload image or video reference"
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
              disabled={
                !!props.modelLabel ||
                busy ||
                uploading ||
                references.length >= 4
              }
              onClick={props.onToggleUrl}
            >
              <Link size={17} />
            </button>
            <span className="tool-divider" />
            <span className="auto-label">
              <Sparkles size={13} />{" "}
              {props.modelLabel || "Agent chooses the model"}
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
              disabled={!props.canSend}
              onClick={props.onSubmit}
            >
              <ArrowUp size={20} />
            </button>
          )}
        </div>
        <input
          className="sr-only"
          disabled={
            !!props.modelLabel || busy || uploading || references.length >= 4
          }
          tabIndex={-1}
          ref={props.fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
          onChange={(event) => {
            if (event.target.files?.[0]) props.onUpload(event.target.files[0]);
            event.target.value = "";
          }}
        />
        {props.urlOpen && !props.modelLabel && (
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
              <option value="video/mp4">MP4 video</option>
              <option value="video/webm">WebM video</option>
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
          {props.modelLabel ? (
            "Model API · text only · no Agent memory · may incur charges"
          ) : uploading ? (
            "Uploading reference…"
          ) : (
            <>
              <Image size={12} /> Images <span className="hint-dot">·</span>
              <Film size={12} /> Videos <span className="hint-dot">·</span> Up
              to 4 references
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
