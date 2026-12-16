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
  useEffect(() => {
    const element = host.current;
    if (!visible || !element) return;
    const interactive = window.matchMedia(
      "(min-width: 761px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
    );
    function reset() {
      element?.style.removeProperty("--pitch");
      element?.style.removeProperty("--yaw");
    }
    function tilt(event: PointerEvent) {
      if (!element || !interactive.matches || event.pointerType === "touch")
        return;
      const bounds = element.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      element.style.setProperty("--pitch", String(-y * 10) + "deg");
      element.style.setProperty("--yaw", String(x * 14) + "deg");
    }
    element.addEventListener("pointermove", tilt);
    element.addEventListener("pointerleave", reset);
    interactive.addEventListener("change", reset);
    return () => {
      element.removeEventListener("pointermove", tilt);
      element.removeEventListener("pointerleave", reset);
      interactive.removeEventListener("change", reset);
      reset();
    };
  }, [visible]);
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
          <div className="aperture-frame frame-core" />
          <div className="aperture-frame frame-front" />
          <div className="aperture-glass">
            <span />
            <i />
          </div>
        </div>
      </div>
    </div>
  );
}
