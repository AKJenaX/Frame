import { artworkIndex, type Artwork } from "./artwork-index";
import type { Conversation } from "./types";

export const APPROVED_SELECTS_KEY = "frame.approved-selects.v1";
export const APPROVED_SELECTS_LIMIT = 24;
export const APPROVAL_NOTE_LIMIT = 500;
export type ApprovedSelect = {
  conversationId: string;
  artworkKey: string;
  name: string;
  note?: string;
};

export function approvedSelectId(
  select: Pick<ApprovedSelect, "conversationId" | "artworkKey">,
) {
  return JSON.stringify([select.conversationId, select.artworkKey]);
}

export function readApprovedSelects(
  storage: Pick<Storage, "getItem">,
): ApprovedSelect[] {
  try {
    return parseApprovedSelects(
      JSON.parse(storage.getItem(APPROVED_SELECTS_KEY) ?? "[]"),
    );
  } catch {
    return [];
  }
}

export function parseApprovedSelects(raw: unknown): ApprovedSelect[] {
  if (!Array.isArray(raw)) return [];
  const entries = new Map<string, ApprovedSelect>();
  for (const entry of raw) {
    if (
      !entry ||
      typeof entry.conversationId !== "string" ||
      !entry.conversationId ||
      entry.conversationId.length > 256 ||
      typeof entry.artworkKey !== "string" ||
      !entry.artworkKey ||
      entry.artworkKey.length > 1024 ||
      typeof entry.name !== "string"
    )
      continue;
    const note = normalizeApprovalNote(entry.note);
    const select = {
      conversationId: entry.conversationId,
      artworkKey: entry.artworkKey,
      name: entry.name.slice(0, 120),
      ...(note ? { note } : {}),
    };
    entries.set(approvedSelectId(select), select);
    if (entries.size >= APPROVED_SELECTS_LIMIT) break;
  }
  return [...entries.values()];
}

function normalizeApprovalNote(value: unknown) {
  return typeof value === "string"
    ? value.trim().slice(0, APPROVAL_NOTE_LIMIT).trimEnd()
    : "";
}

export function updateApprovalNote(
  selects: ApprovedSelect[],
  target: ApprovedSelect,
  note: string,
) {
  const key = approvedSelectId(target);
  const index = selects.findIndex((entry) => approvedSelectId(entry) === key);
  if (index === -1) return;
  const next = [...selects];
  const { note: _previous, ...select } = selects[index];
  const clean = normalizeApprovalNote(note);
  next[index] = clean ? { ...select, note: clean } : select;
  return next;
}

export function saveApprovedSelects(
  storage: Pick<Storage, "setItem">,
  selects: ApprovedSelect[],
) {
  storage.setItem(APPROVED_SELECTS_KEY, JSON.stringify(selects));
}

export type ResolvedSelect = {
  select: ApprovedSelect;
  conversation?: string;
  artwork?: Artwork;
};

export function resolveApprovedSelects(
  selects: ApprovedSelect[],
  conversations: Conversation[],
): ResolvedSelect[] {
  const needed = new Set(selects.map((item) => item.conversationId));
  const matches = new Map(
    conversations
      .filter((chat) => needed.has(chat.id))
      .map((chat) => [
        chat.id,
        {
          title: chat.title,
          artwork: new Map(
            artworkIndex(chat.turns).map((art) => [art.key, art]),
          ),
        },
      ]),
  );
  return selects.map((select) => ({
    select,
    conversation: matches.get(select.conversationId)?.title,
    artwork: matches.get(select.conversationId)?.artwork.get(select.artworkKey),
  }));
}
