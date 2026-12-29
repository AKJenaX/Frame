import type { Reference } from "./types";
import { REFERENCE_LIMIT, referenceIssue, referenceLabel } from "./references";

export const CAMPAIGN_BRIEF_KEY = "frame.campaign-brief.v1";
export const CAMPAIGN_INSTRUCTION_LIMIT = 500;

type CampaignReference = Pick<Reference, "url" | "name" | "url_expires_at"> & {
  mime: "image/jpeg" | "image/png" | "image/webp";
};
export type CampaignBrief = {
  keep: string;
  change: string;
  reference?: CampaignReference;
};

export function emptyCampaignBrief(): CampaignBrief {
  return { keep: "", change: "" };
}

export function campaignReference(
  ref: Reference,
): CampaignReference | undefined {
  if (
    ref.mime !== "image/jpeg" &&
    ref.mime !== "image/png" &&
    ref.mime !== "image/webp"
  )
    return;
  if (referenceIssue(ref)) return;
  return {
    url: ref.url,
    mime: ref.mime,
    name: referenceLabel(ref),
    url_expires_at: ref.url_expires_at,
  };
}

export function readCampaignBrief(
  storage: Pick<Storage, "getItem">,
): CampaignBrief {
  try {
    const raw = storage.getItem(CAMPAIGN_BRIEF_KEY);
    if (!raw) return emptyCampaignBrief();
    return parseCampaignBrief(JSON.parse(raw));
  } catch {
    return emptyCampaignBrief();
  }
}

export function parseCampaignBrief(value: unknown): CampaignBrief {
  if (!value || typeof value !== "object") return emptyCampaignBrief();
  const { keep, change, reference } = value as Partial<CampaignBrief>;
  const clean: CampaignBrief = {
    keep:
      typeof keep === "string" ? keep.slice(0, CAMPAIGN_INSTRUCTION_LIMIT) : "",
    change:
      typeof change === "string"
        ? change.slice(0, CAMPAIGN_INSTRUCTION_LIMIT)
        : "",
  };
  if (
    reference &&
    typeof reference.url === "string" &&
    (reference.mime === "image/jpeg" ||
      reference.mime === "image/png" ||
      reference.mime === "image/webp") &&
    (reference.url_expires_at == null ||
      (typeof reference.url_expires_at === "string" &&
        Number.isFinite(Date.parse(reference.url_expires_at))))
  ) {
    const url = URL.canParse(reference.url)
      ? new URL(reference.url)
      : undefined;
    if (url?.protocol === "https:" && !url.username && !url.password) {
      clean.reference = {
        url: reference.url,
        mime: reference.mime,
        name:
          typeof reference.name === "string"
            ? reference.name.slice(0, 260)
            : undefined,
        url_expires_at: reference.url_expires_at,
      };
    }
  }
  return clean;
}

export function restoreCampaignBriefSnapshot(
  value: unknown,
): CampaignBrief | undefined {
  if (
    value &&
    typeof value === "object" &&
    "keep" in value &&
    typeof value.keep === "string" &&
    "change" in value &&
    typeof value.change === "string"
  ) {
    return parseCampaignBrief(value);
  }
}

export function saveCampaignBrief(
  storage: Pick<Storage, "setItem">,
  brief: CampaignBrief,
) {
  storage.setItem(CAMPAIGN_BRIEF_KEY, JSON.stringify(brief));
}

export function hasCampaignBrief(brief: CampaignBrief) {
  return !!(brief.keep.trim() || brief.change.trim() || brief.reference);
}

export function planCampaignDraft(
  brief: CampaignBrief,
  draft: {
    prompt: string;
    references: readonly Reference[];
    promptLimit: number;
    textToImage: boolean;
  },
) {
  if (!hasCampaignBrief(brief))
    throw new Error("Save an instruction or an image first.");
  let reference: Reference | undefined;
  if (brief.reference) {
    const existing = draft.references.find(
      (ref) => ref.url === brief.reference?.url,
    );
    const issue =
      referenceIssue(brief.reference) || (existing && referenceIssue(existing));
    if (issue) throw new Error(issue);
    if (draft.textToImage)
      throw new Error(
        "Choose an image-editing model before applying a brief with an image.",
      );
    if (existing && !existing.mime.startsWith("image/"))
      throw new Error(
        "Remove the conflicting media attachment before applying this brief.",
      );
    if (!existing) {
      if (draft.references.length >= REFERENCE_LIMIT)
        throw new Error(
          "Remove a reference to make room for the campaign image.",
        );
      // The image is a supporting reference. Preserve any current edit target.
      reference = { ...brief.reference, source: "url" };
    }
  }

  const instructions = [
    brief.keep.trim() && "Keep: " + brief.keep.trim(),
    brief.change.trim() && "Change: " + brief.change.trim(),
  ].filter(Boolean);
  const block = instructions.length
    ? "Campaign brief\n" + instructions.join("\n")
    : "";
  const prompt =
    block &&
    !("\n\n" + draft.prompt.trim() + "\n\n").includes("\n\n" + block + "\n\n")
      ? [draft.prompt.trimEnd(), block].filter(Boolean).join("\n\n")
      : draft.prompt;
  if (prompt.length > draft.promptLimit)
    throw new Error(
      "Shorten the draft or brief to stay within the prompt limit.",
    );
  return { prompt, reference };
}
