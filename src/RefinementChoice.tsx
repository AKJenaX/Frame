import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

export type RefinementChoiceValue = "replace" | "keep";

type TargetLabel = { name: string; request?: number };

export function RefinementChoice({
  className,
  previous,
  next,
  icon,
  disabledReason,
  keepDisabledReason,
  onChoose,
}: {
  className: string;
  previous: TargetLabel;
  next: TargetLabel;
  icon?: ReactNode;
  disabledReason?: string;
  keepDisabledReason?: string;
  onChoose: (choice: RefinementChoiceValue) => void;
}) {
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLDialogElement>(null);
  const title = useId();
  const sameName = previous.name === next.name;
  const previousLabel = sameName
    ? previous.name +
      (previous.request ? " from request " + previous.request : " in draft")
    : previous.name;
  const nextLabel = sameName
    ? next.name +
      (next.request ? " from request " + next.request : " in the preview")
    : next.name;
  useLayoutEffect(() => {
    if (open && sheet.current && !sheet.current.open) sheet.current.showModal();
  }, [open]);

  function choose(choice: RefinementChoiceValue) {
    if (disabledReason || (choice === "keep" && keepDisabledReason)) return;
    sheet.current?.close();
    onChoose(choice);
  }

  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        disabled={!!disabledReason}
        title={disabledReason}
        onClick={() => setOpen(true)}
      >
        {icon}
        Switch target
      </button>
      {open &&
        createPortal(
          <dialog
            className="choice-sheet"
            ref={sheet}
            aria-labelledby={title}
            onClose={() => setOpen(false)}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              if (event.target === event.currentTarget) sheet.current?.close();
            }}
          >
            <div>
              <div className="sheet-top">
                <strong id={title}>Switch refinement target</strong>
                <button
                  type="button"
                  autoFocus
                  aria-label="Cancel switch"
                  onClick={() => sheet.current?.close()}
                >
                  <X size={18} />
                </button>
              </div>
              <div className="pick-menu">
                <button
                  type="button"
                  disabled={!!disabledReason}
                  onClick={() => choose("replace")}
                >
                  <span>
                    Replace {previousLabel} with {nextLabel}
                  </span>
                  <small>Remove {previousLabel} from this draft.</small>
                </button>
                <button
                  type="button"
                  disabled={!!disabledReason || !!keepDisabledReason}
                  onClick={() => choose("keep")}
                >
                  <span>Keep {previousLabel} as reference</span>
                  <small>
                    {keepDisabledReason ??
                      "Refine " +
                        nextLabel +
                        " and keep " +
                        previousLabel +
                        " attached."}
                  </small>
                </button>
              </div>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
