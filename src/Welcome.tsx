import { useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ArrowRight, Search, X } from "lucide-react";
import { StudioHero, scenes } from "./StudioHero";

const refinementExample =
  "Edit the attached image. Keep the subject and framing, soften the shadows and add warm golden-hour light.";
export const examples = [
  {
    kind: "Product photography",
    prompt:
      "Generate a premium editorial product photo of an amber perfume bottle on a sculptural sandstone plinth, warm afternoon light, peach background, no text.",
    art: "amber",
  },
  {
    kind: "Imagined worlds",
    prompt:
      "Generate a cinematic still of a tiny modern house on a green hill beside a pink lake, soft lilac sky, surreal editorial landscape, wide composition.",
    art: "pavilion",
  },
  {
    kind: "Image refinement",
    refine: true,
    prompt: refinementExample,
    art: "bloom",
  },
];

type Example = (typeof examples)[number];
type Entry = Example | (typeof scenes)[number];
type Choices = { disabled: boolean; onChoose: (entry: Example) => void };
const collection: Entry[] = [...examples, ...scenes];

function PromptArt({ entry }: { entry: Entry }) {
  return "layers" in entry ? (
    <span className="prompt-landscape">
      {entry.layers.map((layer) => (
        <img
          key={layer}
          alt=""
          loading="lazy"
          src={"/inspiration/" + layer + ".webp"}
        />
      ))}
    </span>
  ) : (
    <img
      alt=""
      loading="lazy"
      decoding="async"
      src={"/inspiration/" + entry.art + ".jpg"}
    />
  );
}

function PromptLibrary({ disabled, onChoose }: Choices) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, search] = useState("");
  const [open, setOpen] = useState(false);
  const results = collection.filter((entry) =>
    (entry.kind + " " + entry.prompt)
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <button
        className="browse"
        type="button"
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        Explore prompts <ArrowRight size={16} />
      </button>
      <dialog
        ref={dialog}
        className="library"
        aria-labelledby="library-name"
        onClose={() => {
          setOpen(false);
          search("");
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <div className="library-content">
          <div className="folio-heading">
            <h2 id="library-name">Curated prompts</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Close prompt library"
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          </div>
          <p>
            Choose an example to load its prompt. Review the draft before
            sending.
          </p>
          <label className="library-search">
            <Search size={18} />
            <input
              type="search"
              aria-label="Search curated prompts"
              value={q}
              onChange={(e) => search(e.target.value)}
              placeholder="Search by subject, style or lighting…"
            />
          </label>
          {open && (
            <div className="library-grid">
              {results.map((entry) => (
                <button
                  className="library-entry"
                  type="button"
                  key={entry.art}
                  disabled={disabled}
                  onClick={() => {
                    dialog.current?.close();
                    onChoose(entry);
                  }}
                >
                  <PromptArt entry={entry} />
                  <strong>
                    {entry.kind}
                    <ArrowUpRight size={16} />
                  </strong>
                  <span>{entry.prompt}</span>
                </button>
              ))}
              {!results.length && (
                <p role="status">
                  No matching prompts. Try “light” or “mountain”.
                </p>
              )}
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}

export function Welcome({
  children,
  disabled,
  onChoose,
}: Choices & { children: ReactNode }) {
  function load(entry: Example) {
    onChoose(entry);
    document.getElementById("prompt")?.focus();
  }
  return (
    <div className="atelier">
      <section className="vista" aria-label="Featured illustration">
        <div className="masthead">
          <h1>
            Imagine it.<em>Frame it.</em>
          </h1>
          <p>Create an image or refine a reference.</p>
        </div>
        <StudioHero disabled={disabled} onUse={load} />
      </section>
      <div className="desk">{children}</div>
      <section className="folio" aria-label="Inspiration">
        <div className="folio-heading">
          <h2>Inspiration</h2>
          <PromptLibrary disabled={disabled} onChoose={load} />
        </div>
        <div className="folio-grid">
          {examples.map((entry) => (
            <button
              type="button"
              className="art-print"
              key={entry.art}
              disabled={disabled}
              aria-description={entry.prompt}
              data-hint={entry.prompt}
              onClick={() => load(entry)}
            >
              <PromptArt entry={entry} />
              <span>
                {entry.kind}
                <ArrowUpRight size={19} />
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
