import {
  readApprovedSelects,
  parseApprovedSelects,
  type ApprovedSelect,
} from "./approved-selects";
import {
  emptyCampaignBrief,
  parseCampaignBrief,
  readCampaignBrief,
  type CampaignBrief,
} from "./campaign-brief";
import { artworkIndex } from "./artwork-index";
import type { Conversation } from "./types";

export const CAMPAIGN_WORKSPACES_KEY = "frame.campaign-workspaces.v1";
export const DEFAULT_CAMPAIGN_ID = "default";
export const CAMPAIGN_NAME_LIMIT = 64;

export type Campaign = {
  id: string;
  name: string;
  brief: CampaignBrief;
  approved: ApprovedSelect[];
};

export type CampaignWorkspaces = {
  activeId: string;
  campaigns: Campaign[];
};

export function emptyCampaignWorkspaces(): CampaignWorkspaces {
  return {
    activeId: DEFAULT_CAMPAIGN_ID,
    campaigns: [
      {
        id: DEFAULT_CAMPAIGN_ID,
        name: "First campaign",
        brief: emptyCampaignBrief(),
        approved: [],
      },
    ],
  };
}

export function readCampaignWorkspaces(
  storage: Pick<Storage, "getItem">,
): CampaignWorkspaces {
  const initial = emptyCampaignWorkspaces();
  try {
    const raw = storage.getItem(CAMPAIGN_WORKSPACES_KEY);
    if (raw === null) {
      initial.campaigns[0].brief = readCampaignBrief(storage);
      initial.campaigns[0].approved = readApprovedSelects(storage);
      return initial;
    }
    const saved = JSON.parse(raw) as Partial<CampaignWorkspaces> | null;
    if (!Array.isArray(saved?.campaigns)) return initial;
    const campaigns = new Map<string, Campaign>();
    for (const item of saved.campaigns) {
      if (
        typeof item?.id !== "string" ||
        !item.id ||
        item.id.length > 128 ||
        typeof item.name !== "string" ||
        !item.name.trim() ||
        campaigns.has(item.id)
      )
        continue;
      campaigns.set(item.id, {
        id: item.id,
        name: item.name.trim().slice(0, CAMPAIGN_NAME_LIMIT),
        brief: parseCampaignBrief(item.brief),
        approved: parseApprovedSelects(item.approved),
      });
    }
    if (!campaigns.has(DEFAULT_CAMPAIGN_ID))
      campaigns.set(DEFAULT_CAMPAIGN_ID, initial.campaigns[0]);
    return {
      activeId:
        typeof saved.activeId === "string" && campaigns.has(saved.activeId)
          ? saved.activeId
          : DEFAULT_CAMPAIGN_ID,
      campaigns: [...campaigns.values()],
    };
  } catch {
    return initial;
  }
}

export function saveCampaignWorkspaces(
  storage: Pick<Storage, "setItem">,
  workspaces: CampaignWorkspaces,
) {
  storage.setItem(CAMPAIGN_WORKSPACES_KEY, JSON.stringify(workspaces));
}

export function nameCampaign(
  workspaces: CampaignWorkspaces,
  id: string,
  proposedName: string,
): CampaignWorkspaces {
  const name = proposedName.trim();
  if (!name || name.length > CAMPAIGN_NAME_LIMIT)
    throw new Error("Enter a campaign name of 1 to 64 characters.");
  if (
    workspaces.campaigns.some(
      (campaign) =>
        campaign.id !== id &&
        campaign.name.toLowerCase() === name.toLowerCase(),
    )
  )
    throw new Error("A campaign already uses that name.");
  if (workspaces.campaigns.some((campaign) => campaign.id === id))
    return {
      ...workspaces,
      campaigns: workspaces.campaigns.map((campaign) =>
        campaign.id === id ? { ...campaign, name } : campaign,
      ),
    };
  return {
    activeId: id,
    campaigns: [
      ...workspaces.campaigns,
      { id, name, brief: emptyCampaignBrief(), approved: [] },
    ],
  };
}

export function campaignConversations(
  conversations: Conversation[],
  campaignId: string,
  campaigns: Campaign[],
) {
  const known = new Set(campaigns.map((campaign) => campaign.id));
  return conversations.filter(
    (chat) =>
      (chat.campaignId && known.has(chat.campaignId)
        ? chat.campaignId
        : DEFAULT_CAMPAIGN_ID) === campaignId,
  );
}

export function deleteCampaignConversation(
  id: string,
  conversations: Conversation[],
  workspaces: CampaignWorkspaces,
  saveHistory: (conversations: Conversation[]) => void,
  saveWorkspaces: (workspaces: CampaignWorkspaces) => void,
) {
  const remaining = conversations.filter((chat) => chat.id !== id);
  if (remaining.length === conversations.length) return;

  let approvalsRemoved = false;
  const campaigns = workspaces.campaigns.map((campaign) => {
    const approved = campaign.approved.filter(
      (select) => select.conversationId !== id,
    );
    if (approved.length === campaign.approved.length) return campaign;
    approvalsRemoved = true;
    return { ...campaign, approved };
  });

  // Commit history first. A stale tab or failed checkpoint must leave notes intact.
  saveHistory(remaining);
  if (!approvalsRemoved) return;
  try {
    saveWorkspaces({ ...workspaces, campaigns });
  } catch {
    try {
      saveHistory(conversations);
    } catch {
      throw new Error(
        "The conversation was deleted, but its approved selects could not be saved. Refresh Frame and remove any missing selects from the set.",
      );
    }
    throw new Error(
      "Could not update the approved set. The conversation and its notes were kept.",
    );
  }
}

export function campaignVersions(conversations: Conversation[]) {
  return [...conversations]
    .sort((a, b) => b.updated - a.updated)
    .flatMap((chat) => {
      const versions = artworkIndex(chat.turns).filter(
        (artwork) => artwork.editSource,
      );
      return versions.length ? [{ chat, versions }] : [];
    });
}
