import { useEffect, useRef } from "react";
import { ArrowUpRight, Sparkles, X } from "lucide-react";

export function ConnectionDialog({
  detail,
  protectedApi,
  reviewerLogin,
  token,
  onToken,
  onSave,
  onClose,
}: {
  detail: string;
  protectedApi: boolean;
  reviewerLogin?: boolean;
  token: string;
  onToken: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section
        className="modal"
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-title"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
          if (event.key !== "Tab") return;
          const controls = [
            ...(dialog.current?.querySelectorAll<HTMLElement>(
              "button:not(:disabled), input:not(:disabled), a[href]",
            ) || []),
          ];
          const first = controls[0],
            last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <button
          className="modal-close icon-button"
          aria-label="Close connection settings"
          onClick={onClose}
        >
          <X size={19} />
        </button>
        <span className="brand-icon">
          <Sparkles size={20} />
        </span>
        <h2 id="connect-title">Your studio connection.</h2>
        <p>{detail}</p>
        <p className="muted">
          Your fal API key belongs on the server.{" "}
          {reviewerLogin
            ? "You are signed in to the reviewer workspace. Conversation history stays in this browser."
            : protectedApi
              ? "This workspace requires a shared access token. It does not create an individual account."
              : "History is stored in this browser. Save media you want to keep; provider links may expire."}
        </p>
        {!reviewerLogin && (
          <>
            <label>
              Workspace access token
              <input
                type="password"
                value={token}
                onChange={(event) => onToken(event.target.value)}
                autoComplete="off"
                placeholder="Only if the server owner set one"
              />
            </label>
            <button className="primary" onClick={onSave}>
              Save & return <ArrowUpRight size={16} />
            </button>
          </>
        )}
      </section>
    </div>
  );
}
