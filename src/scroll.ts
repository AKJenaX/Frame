export type ScrollPosition = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};
export function nearBottom(position: ScrollPosition, threshold = 120) {
  return (
    position.scrollHeight -
      position.clientHeight -
      Math.max(0, position.scrollTop) <=
    threshold
  );
}

export function followAfterScroll(
  previousTop: number,
  position: ScrollPosition,
  following: boolean,
) {
  if (nearBottom(position, 2)) return true;
  if (position.scrollTop < previousTop - 1) return false;
  return nearBottom(position) || following;
}

// Leave most of the visible viewport available for the conversation.
export function canDockComposer(height: number, viewport: number) {
  return height > 0 && height <= viewport * 0.45;
}
