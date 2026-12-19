import { memo, useState } from "react";
import { MessageSquare } from "lucide-react";
import { mediaIssue } from "./recovery";
import { orderedOutput, safeArtifact } from "./output";
import type { Conversation } from "./types";

export function historyPeriod(updated: number, now = new Date()) {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (updated >= day.getTime()) return "Today";
  day.setDate(day.getDate() - 1);
  if (updated >= day.getTime()) return "Yesterday";
  day.setDate(day.getDate() - 6);
  return updated >= day.getTime() ? "Past week" : "Earlier";
}

export function historyPreview({ turns }: Conversation) {
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (!turn) continue;
    const artifacts =
      turn.modelTask?.artifacts ??
      (turn.snapshot
        ? orderedOutput(turn.snapshot).filter(
            (item) => item.type === "fal.artifact",
          )
        : []);
    if (!Array.isArray(artifacts)) continue;
    for (let j = artifacts.length - 1; j >= 0; j--) {
      const files = safeArtifact(artifacts[j])?.files?.filter(
        (file) => file.mime_type?.startsWith("image/") && !mediaIssue(file),
      );
      const preview =
        files?.find((file) => file.role === "thumbnail") ?? files?.[0];
      if (preview) return preview.url;
    }
  }
}

export const HistoryPreview = memo(function HistoryPreview({
  conversation,
}: {
  conversation: Conversation;
}) {
  const src = historyPreview(conversation);
  const [failed, setFailed] = useState<string>();
  return (
    <span className="history-preview" aria-hidden="true">
      {src && src !== failed ? (
        <img
          key={src}
          src={src}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          referrerPolicy="no-referrer"
          alt=""
          onError={() => setFailed(src)}
        />
      ) : (
        <MessageSquare size={16} />
      )}
    </span>
  );
});
