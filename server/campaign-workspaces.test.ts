import assert from "node:assert/strict";
import test from "node:test";
import {
  CAMPAIGN_BRIEF_KEY,
  saveCampaignBrief,
} from "../src/campaign-brief.js";
import { saveApprovedSelects } from "../src/approved-selects.js";
import { artworkIndex } from "../src/artwork-index.js";
import {
  CAMPAIGN_WORKSPACES_KEY,
  DEFAULT_CAMPAIGN_ID,
  campaignConversations,
  campaignVersions,
  emptyCampaignWorkspaces,
  nameCampaign,
  readCampaignWorkspaces,
  saveCampaignWorkspaces,
} from "../src/campaign-workspaces.js";
import { restoreHistory } from "../src/recovery.js";
import type { Conversation, Turn } from "../src/types.js";

function testStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
}

const brief = { keep: "Amber bottle", change: "Warm the light" };
const approved = [
  { conversationId: "original", artworkKey: "one", name: "Image 1" },
];

test("the default campaign adopts the legacy brief and selects without editing old storage", () => {
  const storage = testStorage();
  saveCampaignBrief(storage, brief);
  saveApprovedSelects(storage, approved);
  const workspace = readCampaignWorkspaces(storage);
  assert.equal(workspace.activeId, DEFAULT_CAMPAIGN_ID);
  assert.deepEqual(workspace.campaigns[0].brief, brief);
  assert.deepEqual(workspace.campaigns[0].approved, approved);
  saveCampaignWorkspaces(storage, workspace);
  assert.equal(storage.getItem(CAMPAIGN_BRIEF_KEY), JSON.stringify(brief));
  saveCampaignBrief(storage, { keep: "Legacy data", change: "" });
  assert.deepEqual(readCampaignWorkspaces(storage), workspace);
});

test("separately named campaigns keep independent briefs and selects across reload and rename", () => {
  const storage = testStorage();
  const starting = nameCampaign(
    emptyCampaignWorkspaces(),
    DEFAULT_CAMPAIGN_ID,
    "Spring",
  );
  const workspace = nameCampaign(starting, "summer", " Summer ");
  assert.deepEqual(workspace.campaigns[1].brief, { keep: "", change: "" });
  assert.deepEqual(workspace.campaigns[1].approved, []);
  workspace.campaigns[1].brief = brief;
  workspace.campaigns[1].approved = approved;
  saveCampaignWorkspaces(
    storage,
    nameCampaign(workspace, "summer", "Summer launch"),
  );
  const restored = readCampaignWorkspaces(storage);
  assert.equal(restored.activeId, "summer");
  assert.equal(restored.campaigns[1].name, "Summer launch");
  assert.deepEqual(restored.campaigns[1].brief, brief);
  assert.deepEqual(restored.campaigns[1].approved, approved);
  assert.deepEqual(restored.campaigns[0].brief, { keep: "", change: "" });
  assert.deepEqual(restored.campaigns[0].approved, []);
  assert.throws(
    () => nameCampaign(workspace, "other", "spring"),
    /already uses/,
  );
});

test("malformed metadata falls back safely without hiding legacy or orphaned accepted work", () => {
  const storage = testStorage();
  storage.setItem(
    CAMPAIGN_WORKSPACES_KEY,
    JSON.stringify({
      activeId: "missing",
      campaigns: [
        null,
        { id: "other", name: "Other", brief: null, approved: [null] },
      ],
    }),
  );
  const workspace = readCampaignWorkspaces(storage);
  assert.equal(workspace.activeId, DEFAULT_CAMPAIGN_ID);
  const chats = restoreHistory(
    JSON.stringify([
      {
        id: "legacy",
        title: "Existing",
        updated: 1,
        turns: [
          {
            id: "one",
            prompt: "Existing draft",
            key: "key",
            references: [],
            acceptedId: "resp_existing",
          },
        ],
      },
      {
        id: "orphan",
        title: "Recovered",
        campaignId: "missing",
        updated: 2,
        turns: [
          {
            id: "saved",
            prompt: "Saved draft",
            key: "key",
            references: [],
            acceptedId: "resp_saved",
          },
        ],
      },
      {
        id: "other",
        title: "Other",
        campaignId: "other",
        updated: 3,
        turns: [
          {
            id: "saved",
            prompt: "Saved draft",
            key: "key",
            references: [],
            acceptedId: "resp_saved",
          },
        ],
      },
    ]),
  );
  const recovered = campaignConversations(
    chats,
    DEFAULT_CAMPAIGN_ID,
    workspace.campaigns,
  );
  assert.deepEqual(
    recovered.map((chat) => chat.id),
    ["legacy", "orphan"],
  );
  assert.equal(recovered[0].turns[0].acceptedId, "resp_existing");
  assert.equal(recovered[1].turns[0].acceptedId, "resp_saved");
  assert.deepEqual(
    campaignConversations(chats, "other", workspace.campaigns).map(
      (chat) => chat.id,
    ),
    ["other"],
  );
});

test("the campaign version index only sees its conversations and preserves per-thread edit links", () => {
  function turn(id: string, source?: string): Turn {
    return {
      id,
      key: id,
      prompt: id,
      mode: "model",
      references: source
        ? [
            {
              url: "https://example.invalid/" + source + ".png",
              mime: "image/png",
              source: "generated",
              sourceRequest: 1,
            },
          ]
        : [],
      editTargetIndex: source ? 0 : undefined,
      modelTask: {
        id,
        mode: "model",
        kind: source ? "gpt-image-edit" : "image",
        status: "COMPLETED",
        model: source ? "openai/gpt-image-2/edit" : "fal-ai/flux/schnell",
        logs: [],
        artifacts: [
          {
            id,
            type: "fal.artifact",
            kind: "media",
            revision: 1,
            files: [
              {
                url: "https://example.invalid/" + id + ".png",
                mime_type: "image/png",
                role: "result",
              },
            ],
          },
        ],
      },
    };
  }
  const workspace = nameCampaign(emptyCampaignWorkspaces(), "other", "Other");
  const first = [turn("first"), turn("edited", "first")];
  const chats: Conversation[] = [
    { id: "one", title: "First", updated: 1, turns: first },
    {
      id: "two",
      title: "Other",
      updated: 2,
      campaignId: "other",
      turns: [turn("two"), turn("edited", "two")],
    },
  ];
  const [group] = campaignVersions(
    campaignConversations(chats, "other", workspace.campaigns),
  );
  assert.equal(group.chat.id, "two");
  assert.equal(group.versions.length, 1);
  assert.equal(
    group.versions[0].editSource?.artworkKey,
    artworkIndex(chats[1].turns)[0].key,
  );
  assert.notEqual(
    group.versions[0].editSource?.artworkKey,
    artworkIndex(first)[0].key,
  );
});
