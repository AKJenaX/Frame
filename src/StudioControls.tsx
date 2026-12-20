import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Layers, SlidersHorizontal, X } from "lucide-react";
import { MODEL_IDS, isEditingModel, type ModelKind } from "./model";

type Choice = { key: string; name: string; detail: string; group?: string };
const modelNames: Record<ModelKind, string> = {
  image: "FLUX Schnell",
  "flux-dev": "FLUX Dev",
  "nano-banana": "Nano Banana 2.1",
  "gpt-image": "GPT Image 2",
  "nano-banana-edit": "Nano Banana 2.1 · Edit",
  "gpt-image-edit": "GPT Image 2 · Edit",
};
const modes: Choice[] = [
  {
    key: "agent",
    name: "Creative agent",
    detail: "fal Agent SDK · Conversation, planning and follow-ups",
  },
  {
    key: "model",
    name: "Direct model",
    detail: "fal Model API · One image with a model you choose",
  },
];
export const modelChoices: Choice[] = ([false, true] as const).flatMap(
  (editing) =>
    (Object.keys(MODEL_IDS) as ModelKind[])
      .filter((k) => isEditingModel(k) === editing)
      .map((k) => ({
        key: k,
        name: modelNames[k],
        detail: MODEL_IDS[k],
        group: editing ? "Image editing" : "Text to image",
      })),
);

export function Picker({
  label,
  value,
  disabled,
  onChoose,
  models = false,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onChoose: (key: string) => void;
  models?: boolean;
}) {
  const options = models ? modelChoices : modes;
  const id = useId(),
    host = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    sheet = useRef<HTMLDialogElement>(null),
    menu = useRef<HTMLDivElement>(null);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    function sync() {
      setMobile(query.matches);
    }
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.key === value);
  const Icon = models ? SlidersHorizontal : Layers;
  function close() {
    setOpen(false);
    sheet.current?.close();
    trigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open) return;
    if (disabled) {
      setOpen(false);
      return;
    }
    const list = menu.current!,
      button = trigger.current!;
    function place() {
      if (mobile) return;
      const r = button.getBoundingClientRect(),
        space = window.innerHeight - r.bottom;
      const above = space < list.scrollHeight + 20 && r.top > space;
      list.style.left =
        Math.max(
          10,
          Math.min(
            r.left,
            document.documentElement.clientWidth - list.offsetWidth - 10,
          ),
        ) + "px";
      list.style.maxHeight = Math.max(96, (above ? r.top : space) - 18) + "px";
      list.style.top =
        (above ? r.top - list.offsetHeight - 7 : r.bottom + 7) + "px";
    }
    const dialog = sheet.current;
    dialog?.showModal();
    place();
    (
      list.querySelector<HTMLButtonElement>("[aria-checked=true]") ||
      list.querySelector("button")
    )?.focus({ preventScroll: true });
    list
      .querySelector("[aria-checked=true]")
      ?.scrollIntoView({ block: "nearest" });
    function dismiss(event: Event) {
      if (
        !host.current?.contains(event.target as Node) &&
        !dialog?.contains(event.target as Node) &&
        !list.contains(event.target as Node)
      )
        setOpen(false);
    }
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      dialog?.close();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open, disabled, mobile]);
  const choices = open && (
    <div
      id={id}
      className="pick-menu"
      role="menu"
      ref={menu}
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "Tab" && !mobile) {
          close();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
          return;
        }
        const items = Array.from(e.currentTarget.querySelectorAll("button"));
        const i = items.indexOf(e.target as HTMLButtonElement);
        const next: Record<string, number> = {
          ArrowDown: (i + 1) % items.length,
          ArrowUp: (i + items.length - 1) % items.length,
          Home: 0,
          End: items.length - 1,
        };
        if (Object.hasOwn(next, e.key)) {
          e.preventDefault();
          items[next[e.key]].focus();
        }
      }}
    >
      {options.map((o, i) => (
        <div role="none" key={o.key}>
          {(i === 0 || o.group !== options[i - 1].group) && (
            <div className="menu-group">{o.group || label}</div>
          )}
          <button
            type="button"
            tabIndex={
              mobile && (value === o.key || (!current && i === 0)) ? 0 : -1
            }
            role="menuitemradio"
            aria-checked={value === o.key}
            onClick={() => {
              if (!disabled && value !== o.key) onChoose(o.key);
              close();
            }}
          >
            {!models && (
              <span className="mode-symbol" aria-hidden="true">
                {o.key === "agent" ? <Layers size={18} /> : <SlidersHorizontal size={18} />}
              </span>
            )}
            <span className="choice-copy">
              {o.name}
              <small>{o.detail}</small>
            </span>
            {value === o.key && <Check size={16} />}
          </button>
        </div>
      ))}
    </div>
  );
  return (
    <div className="picker" ref={host}>
      <button
        type="button"
        ref={trigger}
        className="pick-trigger"
        aria-label={label + " · " + (current?.name || "Choose mode")}
        aria-haspopup={mobile ? "dialog" : "menu"}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onKeyDown={(e) => {
          if (["ArrowDown", "ArrowUp"].includes(e.key)) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        onClick={() => setOpen(!open)}
      >
        <Icon size={15} />
        <span>{current?.name || "Choose mode"}</span>
        <ChevronDown size={14} />
      </button>
      {open &&
        createPortal(
          mobile ? (
            <dialog
              className="choice-sheet"
              ref={sheet}
              aria-label={label}
              onCancel={close}
              onClick={(e) => {
                if (e.target === e.currentTarget) close();
              }}
            >
              <div>
                <div className="sheet-top">
                  <strong>{models ? "Choose a model" : "Choose a mode"}</strong>
                  <button
                    type="button"
                    aria-label="Close choices"
                    onClick={close}
                  >
                    <X size={18} />
                  </button>
                </div>
                {choices}
              </div>
            </dialog>
          ) : (
            choices
          ),
          document.body,
        )}
    </div>
  );
}

// Render outside the scrolling rail so hints are never clipped.
export function StudioHints() {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: number | undefined;
    function clear() {
      clearTimeout(timer);
      setTarget(null);
    }
    function show(event: Event) {
      if (!(event.target instanceof Element)) return;
      const node = event.target.closest<HTMLElement>("[data-hint]");
      if (
        !node ||
        node.querySelector(".rail-label")?.getClientRects().length ||
        (event instanceof PointerEvent && event.pointerType !== "mouse")
      )
        return;
      if (
        event instanceof PointerEvent &&
        event.relatedTarget instanceof Node &&
        node.contains(event.relatedTarget)
      )
        return;
      clear();
      timer = window.setTimeout(
        () => {
          if (node.isConnected) setTarget(node);
        },
        event.type === "focusin" ? 100 : 350,
      );
    }
    function leave(event: Event) {
      if (
        event instanceof PointerEvent &&
        event.relatedTarget instanceof Node &&
        event.target instanceof Element &&
        event.target.closest("[data-hint]")?.contains(event.relatedTarget)
      )
        return;
      clear();
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") clear();
    }
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    document.addEventListener("keydown", key);
    const hide = ["pointerout", "focusout", "pointerdown", "scroll"];
    hide.forEach((name) => document.addEventListener(name, leave, true));
    window.addEventListener("resize", clear);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", show);
      document.removeEventListener("keydown", key);
      hide.forEach((name) => document.removeEventListener(name, leave, true));
      window.removeEventListener("resize", clear);
    };
  }, []);
  useLayoutEffect(() => {
    if (!target || !tip.current) return;
    const b = target.getBoundingClientRect(),
      t = tip.current;
    const rail = target.closest(".sidebar");
    const x = rail
      ? rail.getBoundingClientRect().right + 12
      : b.left + (b.width - t.offsetWidth) / 2;
    const y = rail
      ? b.top + (b.height - t.offsetHeight) / 2
      : b.top > t.offsetHeight + 12
        ? b.top - t.offsetHeight - 8
        : b.bottom + 8;
    t.style.left =
      Math.max(
        8,
        Math.min(document.documentElement.clientWidth - t.offsetWidth - 8, x),
      ) + "px";
    t.style.top =
      Math.max(8, Math.min(innerHeight - t.offsetHeight - 8, y)) + "px";
  }, [target]);
  return target
    ? createPortal(
        <div
          className="studio-tip"
          data-rail={!!target.closest(".sidebar")}
          ref={tip}
          role="tooltip"
        >
          {target.dataset.hint}
        </div>,
        document.body,
      )
    : null;
}
