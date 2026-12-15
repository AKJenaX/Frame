import { useLayoutEffect, useRef } from "react";
import { followAfterScroll } from "./scroll";

export function useConversationScroll(
  conversation: string | null,
  revision: unknown,
) {
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const previousTop = useRef(0);
  const previousConversation = useRef(conversation);
  const follow = () => {
    if (!following.current || !content.current) return;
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
    follow();
  }, [conversation, revision]);
  useLayoutEffect(() => {
    if (!content.current || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    });
    observer.observe(content.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [conversation]);
  return content;
}
