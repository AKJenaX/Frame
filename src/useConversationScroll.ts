import { useLayoutEffect, useRef } from "react";
import { canDockComposer, followAfterScroll } from "./scroll";

export function useConversationScroll(
  conversation: string | null,
  revision: unknown,
  sample = false,
  requestJump?: { id: string },
) {
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const previousTop = useRef(0);
  const previousConversation = useRef(conversation);
  const follow = () => {
    if (sample || !following.current || !content.current) return;
    // Instant scrolling avoids queued smooth-scroll animations during streaming,
    // including on mobile and for users who prefer reduced motion.
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "auto",
    });
    previousTop.current = window.scrollY;
  };
  useLayoutEffect(() => {
    const onScroll = () => {
      const root = document.documentElement;
      following.current = followAfterScroll(
        previousTop.current,
        {
          scrollTop: window.scrollY,
          scrollHeight: root.scrollHeight,
          clientHeight: root.clientHeight,
        },
        following.current,
      );
      previousTop.current = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    if (previousConversation.current !== conversation) {
      following.current = true;
      previousConversation.current = conversation;
    }
    if (sample) window.scrollTo(0, 0);
    else follow();
  }, [conversation, revision, sample]);
  useLayoutEffect(() => {
    if (!requestJump) return;
    const section = document.getElementById(requestJump.id);
    if (!section || !content.current?.contains(section)) return;
    following.current = false;
    section.focus({ preventScroll: true });
    section.scrollIntoView({ block: "center", behavior: "instant" });
    previousTop.current = window.scrollY;
  }, [requestJump]);
  useLayoutEffect(() => {
    if (!content.current || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const dock = content.current.closest("main")?.nextElementSibling;
    const root = document.documentElement;
    // A tall draft or open software keyboard can leave too little space.
    function measureDock() {
      if (
        !(dock instanceof HTMLElement) ||
        !dock.classList.contains("bottom-composer")
      )
        return;
      const height = dock.offsetHeight;
      const sticky =
        !sample &&
        canDockComposer(
          height,
          window.visualViewport?.height ?? window.innerHeight,
        );
      dock.dataset.docked = String(sticky);
      root.style.setProperty("--draft-height", (sticky ? height : 0) + "px");
    }
    const observer = new ResizeObserver(() => {
      measureDock();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    });
    observer.observe(content.current);
    if (dock) observer.observe(dock);
    measureDock();
    window.visualViewport?.addEventListener("resize", measureDock);
    return () => {
      observer.disconnect();
      window.visualViewport?.removeEventListener("resize", measureDock);
      root.style.removeProperty("--draft-height");
      cancelAnimationFrame(frame);
    };
  }, [conversation, sample]);
  return content;
}
