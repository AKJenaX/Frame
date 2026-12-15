import { useEffect, useRef, useState } from "react";

/** Decorative CSS sculpture. No canvas, WebGL, downloads or Agent requests. */
export function StudioHero() {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!host.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      className="studio-hero"
      ref={host}
      aria-hidden="true"
      data-visible={visible}
    >
      <div className="studio-grid" />
      <div className="sculpture-shadow" />
      <div className="aperture-float">
        <div className="aperture-scene">
          <div className="aperture-frame frame-back" />
          <div className="aperture-frame frame-front" />
          <div className="aperture-glass">
            <span />
            <i />
          </div>
        </div>
      </div>
      <span className="hero-coordinate">F / 01</span>
      <span className="hero-caption">A FRAME FOR WHAT’S NEXT</span>
    </div>
  );
}
