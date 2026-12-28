import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";

export const scenes = [
  {
    kind: "Mountain passage",
    art: "dawn",
    layers: ["dawn", "valley", "pass"],
    refine: false,
    prompt:
      "Create a panoramic landscape in the style of a textured Japanese travel poster. A lone traveler with a red scarf looks across a lake toward a huge setting sun. Layer misty coral and indigo mountains, silhouetted pines and small birds. No text.",
  },
  {
    kind: "Polar night",
    art: "aurora",
    layers: ["aurora", "sails", "fjord"],
    refine: false,
    prompt:
      "Illustrate a wide Nordic fjord on a starry night. Two small ivory sailboats cross turquoise reflections beneath sweeping curtains of mint and violet aurora. Layer the navy mountains like a finely textured travel poster. No text.",
  },
  {
    kind: "Last light",
    art: "tidal",
    layers: ["tidal", "beacon", "shore"],
    refine: false,
    prompt:
      "Create a widescreen coastal travel poster. A white lighthouse with a copper red roof stands on a dark rocky headland. Seabirds glide through peach dusk above teal water, with distant cliffs and soft golden reflections. No text.",
  },
];

export function StudioHero({
  disabled,
  onUse,
}: {
  disabled: boolean;
  onUse: (scene: (typeof scenes)[number]) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [displayed, setDisplayed] = useState<number | null>(null);
  const [visited, setVisited] = useState(() => new Set([0]));
  const [error, setError] = useState(false);
  const scene = scenes[index];
  useEffect(() => {
    let cancelled = false;
    setError(false);

    Promise.all(
      scene.layers.map((layer) => {
        const image = new Image();
        image.src = "/inspiration/" + layer + ".webp";
        return image.decode();
      }),
    ).then(
      () => {
        if (cancelled) return;
        setVisited((previous) =>
          previous.has(index) ? previous : new Set(previous).add(index),
        );
        setDisplayed(index);
      },
      () => {
        if (!cancelled) setError(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [index, scene]);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = host.current!;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  function step(delta: number) {
    setIndex((i) => (i + delta + scenes.length) % scenes.length);
  }
  return (
    <>
      <div
        className="studio-hero"
        ref={host}
        aria-hidden="true"
        data-visible={visible}
        onPointerMove={(e) => {
          if (
            !visible ||
            e.pointerType !== "mouse" ||
            !matchMedia(
              "(min-width:761px) and (prefers-reduced-motion:no-preference)",
            ).matches
          )
            return;
          const el = e.currentTarget,
            b = el.getBoundingClientRect();
          el.style.setProperty(
            "--drift",
            String((2 * (e.clientX - b.left)) / b.width - 1),
          );
          el.style.setProperty(
            "--lift",
            String((2 * (e.clientY - b.top)) / b.height - 1),
          );
        }}
        onPointerLeave={(e) => {
          e.currentTarget.style.removeProperty("--drift");
          e.currentTarget.style.removeProperty("--lift");
        }}
      >
        {scenes.map(
          (item, i) =>
            visited.has(i) && (
              <div
                className="panorama"
                key={item.art}
                data-scene={item.art}
                data-active={i === displayed}
              >
                {item.layers.map((layer, n) => (
                  <div
                    key={layer}
                    className={["frame-back", "frame-core", "frame-front"][n]}
                    style={{
                      backgroundImage: "url(/inspiration/" + layer + ".webp)",
                    }}
                  />
                ))}
              </div>
            ),
        )}
      </div>
      <div
        className="scene-controls"
        role="group"
        aria-label="Inspiration scenes"
      >
        <span className="sr-only" aria-live="polite" aria-atomic="true">
          {error
            ? "Preview unavailable"
            : displayed !== index
              ? "Loading scene..."
              : scene.kind}
        </span>
        <div className="scene-nav" data-hint={scene.kind}>
          <button
            type="button"
            aria-label="Previous scene"
            onClick={() => step(-1)}
          >
            <ChevronLeft size={17} />
          </button>
          <span aria-label={`Scene ${index + 1} of ${scenes.length}`}>
            {scenes.map((item, i) => (
              <i key={item.art} data-current={i === index} />
            ))}
          </span>
          <button type="button" aria-label="Next scene" onClick={() => step(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
        <button
          className="scene-use"
          type="button"
          aria-busy={!error && index !== displayed}
          disabled={disabled || error || index !== displayed}
          onClick={() => onUse(scene)}
        >
          {error
            ? "Preview unavailable"
            : displayed !== null && index !== displayed
              ? "Loading scene..."
              : "Use scene prompt"}{" "}
          <ArrowUpRight size={15} />
        </button>
      </div>
    </>
  );
}
