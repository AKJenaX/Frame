import { useId, useMemo, useRef, useState, useEffect } from "react";
import { Download, X, Check } from "lucide-react";
import { artworkLabel } from "./ArtworkVersions";
import {
  APPROVAL_NOTE_LIMIT,
  approvedSelectId,
  resolveApprovedSelects,
  type ApprovedSelect,
} from "./approved-selects";
import { campaignExportIssue, exportCampaign } from "./campaign-export";
import { mediaIssue } from "./recovery";
import type { Conversation } from "./types";

export function ApprovedSelectsDialog({
  approved,
  conversations,
  onRemove,
  onSaveNote,
}: {
  approved: ApprovedSelect[];
  conversations: Conversation[];
  onRemove: (item: ApprovedSelect) => string | undefined;
  onSaveNote: (item: ApprovedSelect, note: string) => string | undefined;
}) {
  const title = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const exportRef = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<{ key: string; note: string }>();
  const items = useMemo(
    () => (open ? resolveApprovedSelects(approved, conversations) : []),
    [open, approved, conversations],
  );
  const blocked = items.some((item) => !!campaignExportIssue(item));
  useEffect(() => () => exportRef.current?.abort(), []);

  function closeNoteEditor(control: HTMLElement) {
    const row = control.closest("li");
    setEditor(undefined);
    requestAnimationFrame(() =>
      row?.querySelector<HTMLButtonElement>(".approval-note-trigger")?.focus(),
    );
  }

  async function download() {
    if (exportRef.current || !items.length || blocked) return;
    const controller = new AbortController();
    exportRef.current = controller;
    setWorking(true);
    setError("");
    setStatus("Downloading approved images…");
    const timeout = window.setTimeout(() => controller.abort("timeout"), 60000);
    try {
      const zip = await exportCampaign(items, {
        signal: controller.signal,
        onProgress: (done, total) =>
          setStatus("Downloaded " + done + " of " + total + " images."),
      });
      controller.signal.throwIfAborted();
      const url = URL.createObjectURL(zip);
      const link = document.createElement("a");
      link.href = url;
      link.download = "frame-campaign-selects.zip";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatus("Campaign ZIP downloaded.");
    } catch (err) {
      setStatus("");
      setError(
        controller.signal.reason === "timeout"
          ? "Export timed out. Try again when the images are available."
          : controller.signal.aborted
            ? ""
            : err instanceof Error
              ? err.message
              : "Could not export the set.",
      );
    } finally {
      clearTimeout(timeout);
      exportRef.current = null;
      setWorking(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="campaign-brief-trigger"
        aria-haspopup="dialog"
        onClick={() => {
          setError("");
          setStatus("");
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <Check size={14} aria-hidden="true" /> Approved selects (
        {approved.length})
      </button>
      <dialog
        className="modal campaign-brief-dialog approved-selects-dialog"
        ref={dialog}
        aria-labelledby={title}
        onClose={() => {
          exportRef.current?.abort();
          setEditor(undefined);
          setOpen(false);
        }}
      >
        <button
          type="button"
          className="modal-close icon-button"
          aria-label="Close approved selects"
          onClick={() => dialog.current?.close()}
        >
          <X size={19} aria-hidden="true" />
        </button>
        <h2 id={title}>Approved selects</h2>
        <p>
          Approve images in the artwork viewer and record why each one made the
          cut.
        </p>
        {items.length > 0 && (
          <ol className="approved-selects-list">
            {items.map((item) => {
              const art = item.artwork;
              const issue = campaignExportIssue(item);
              const label = art ? artworkLabel(art) : item.select.name;
              const key = approvedSelectId(item.select);
              return (
                <li className="campaign-reference-preview" key={key}>
                  {art && !mediaIssue(art.file) && (
                    <img
                      src={art.file.url}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div>
                    <strong>{label}</strong>
                    {item.conversation && <small>{item.conversation}</small>}
                    {issue && <small>{issue}</small>}
                    {item.select.note && editor?.key !== key && (
                      <p className="approval-note">
                        <strong>Approval note</strong>
                        {item.select.note}
                      </p>
                    )}
                    {editor?.key === key ? (
                      <form
                        className="approval-note-editor"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const issue = onSaveNote(item.select, editor.note);
                          setError(issue ?? "");
                          setStatus(
                            issue
                              ? ""
                              : editor.note.trim()
                                ? "Approval note saved."
                                : "Approval note cleared.",
                          );
                          if (!issue) closeNoteEditor(event.currentTarget);
                        }}
                      >
                        <label>
                          Why did you approve this image?
                          <textarea
                            rows={3}
                            maxLength={APPROVAL_NOTE_LIMIT}
                            autoFocus
                            aria-label={"Approval note for " + label}
                            value={editor.note}
                            onChange={(event) =>
                              setEditor({ key, note: event.target.value })
                            }
                          />
                        </label>
                        <button
                          type="submit"
                          className="secondary"
                          disabled={working}
                        >
                          Save note
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          onClick={(event) =>
                            closeNoteEditor(event.currentTarget)
                          }
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="campaign-brief-trigger approval-note-trigger"
                        aria-label={
                          (item.select.note ? "Edit" : "Add") +
                          " approval note for " +
                          label
                        }
                        disabled={working || !!editor}
                        onClick={() => {
                          setError("");
                          setStatus("");
                          setEditor({ key, note: item.select.note ?? "" });
                        }}
                      >
                        {item.select.note ? "Edit note" : "Add note"}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={"Remove approval for " + label}
                    disabled={working || editor?.key === key}
                    onClick={() => {
                      setStatus("");
                      setError(onRemove(item.select) ?? "");
                    }}
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        <div className="campaign-brief-actions">
          <button
            type="button"
            className="primary"
            disabled={working || !!editor || !items.length || blocked}
            onClick={() => void download()}
          >
            <Download size={16} aria-hidden="true" /> Export ZIP
          </button>
          {working && (
            <button
              type="button"
              className="secondary"
              onClick={() => exportRef.current?.abort()}
            >
              Cancel export
            </button>
          )}
        </div>
        {blocked && (
          <small>
            Refresh unavailable results or remove them from the set to export.
          </small>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          status && <p role="status">{status}</p>
        )}
      </dialog>
    </>
  );
}
