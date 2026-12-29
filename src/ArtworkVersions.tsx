import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Artwork, EditSource } from "./artwork-index";
import { mediaIssue } from "./recovery";

export function artworkLabel(art: { name: string; request?: number }) {
  return art.request ? art.name + " · Request " + art.request : art.name;
}

export function VersionHistory({
  versions,
  current,
  onSelect,
}: {
  versions: Artwork[];
  current: Artwork;
  onSelect: (key: string) => void;
}) {
  return (
    <aside className="viewer-versions" aria-label="Version history">
      <h3>Version history</h3>
      <ol>
        {versions.map((art) => (
          <li key={art.key}>
            <button
              type="button"
              aria-current={art.key === current.key ? "true" : undefined}
              onClick={() => onSelect(art.key)}
            >
              <span>{artworkLabel(art)}</span>
              <small>
                {art.editSource
                  ? "Edited from " + artworkLabel(art.editSource)
                  : "Original"}
              </small>
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function ComparisonImage({ art, label }: { art: EditSource; label: string }) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const issue = mediaIssue(art.file);
  return (
    <figure className="comparison-image">
      <figcaption>
        <div>
          <strong>{label}</strong>
          <small>{artworkLabel(art)}</small>
        </div>
        {loaded && !failed && !issue && (
          <a
            href={art.file.url}
            target="_blank"
            rel="noreferrer"
            aria-label={"Open " + label.toLowerCase() + " in a new tab"}
          >
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        )}
      </figcaption>
      <div className="comparison-preview">
        {issue || failed ? (
          <p role="status">
            {issue ||
              "This image could not load. Refresh its link or reopen the result."}
          </p>
        ) : (
          <>
            {!loaded && <small role="status">Loading image…</small>}
            <img
              src={art.file.url}
              alt={label + " · " + artworkLabel(art)}
              referrerPolicy="no-referrer"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
            />
          </>
        )}
      </div>
    </figure>
  );
}

export function ArtworkComparison({
  current,
  source,
}: {
  current: Artwork;
  source: EditSource;
}) {
  return (
    <section
      className="artwork-comparison"
      aria-label="Compare edit with source"
    >
      <ComparisonImage
        key={"source:" + source.file.url}
        art={source}
        label="Source image"
      />
      <ComparisonImage
        key={"edit:" + current.file.url}
        art={current}
        label="Edited result"
      />
    </section>
  );
}
