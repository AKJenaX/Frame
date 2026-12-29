import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CreativeBrief } from "../src/CreativeBrief.js";
import {
  CAMPAIGN_BRIEF_KEY,
  campaignReference,
  parseCampaignBrief,
  planCampaignDraft,
  readCampaignBrief,
  saveCampaignBrief,
} from "../src/campaign-brief.js";
import type { Reference, Turn } from "../src/types.js";
import { requestBody, restoreHistory } from "../src/recovery.js";
import { modelRequestBody } from "../src/model.js";

const selected: Reference = {
  url: "https://example.invalid/approved.png",
  name: "Approved product photo",
  mime: "image/png",
  source: "generated",
  sourceRequest: 2,
  localId: "temporary",
};
const brief = {
  keep: "Amber bottle",
  change: "Warm the light",
  reference: campaignReference(selected),
};
const initial = {
  prompt: "Compose a square campaign.",
  references: [],
  promptLimit: 2000,
  textToImage: false,
};

test("campaign reference and instructions survive a fresh browser storage read", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  };
  saveCampaignBrief(storage, brief);
  assert.deepEqual(readCampaignBrief(storage), brief);
  assert.doesNotMatch(
    data.get(CAMPAIGN_BRIEF_KEY)!,
    /sourceRequest|localId|temporary/,
  );
  data.set(
    CAMPAIGN_BRIEF_KEY,
    JSON.stringify({
      ...brief,
      reference: { ...brief.reference, url: "invalid URL" },
    }),
  );
  assert.deepEqual(readCampaignBrief(storage), {
    keep: brief.keep,
    change: brief.change,
  });
});

test("applying a brief preserves prompt and target, allocating a reference only once", () => {
  const target: Reference = {
    ...selected,
    url: "https://example.invalid/target.png",
  };
  const result = planCampaignDraft(brief, { ...initial, references: [target] });
  assert.equal(
    result.prompt,
    initial.prompt +
      "\n\nCampaign brief\nKeep: Amber bottle\nChange: Warm the light",
  );
  assert.deepEqual(result.reference, { ...brief.reference, source: "url" });
  const repeated = planCampaignDraft(brief, {
    ...initial,
    prompt: result.prompt,
    references: [target, result.reference!],
  });
  assert.deepEqual(repeated, { prompt: result.prompt, reference: undefined });
  assert.equal(target.source, "generated");
});

test("expired media, a full reference set and incompatible modes block applying without changing the draft", () => {
  assert.throws(
    () =>
      planCampaignDraft(
        {
          ...brief,
          reference: {
            ...brief.reference!,
            url_expires_at: "2001-01-01T00:00:00.000Z",
          },
        },
        initial,
      ),
    /expired/,
  );
  assert.throws(
    () =>
      planCampaignDraft(brief, {
        ...initial,
        references: Array.from({ length: 4 }, (_, n) => ({
          ...selected,
          url: "https://example.invalid/" + n + ".png",
        })),
      }),
    /make room/,
  );
  assert.throws(
    () => planCampaignDraft(brief, { ...initial, textToImage: true }),
    /image-editing/,
  );
  assert.throws(
    () => planCampaignDraft(brief, { ...initial, promptLimit: 5 }),
    /prompt limit/,
  );
  assert.equal(
    campaignReference({ ...selected, transfer: "uploading" }),
    undefined,
  );
  assert.equal(
    campaignReference({ ...selected, mime: "video/mp4" }),
    undefined,
  );
  assert.equal(
    campaignReference({
      ...selected,
      url: "https://fixture:fixture@example.invalid/x.png",
    }),
    undefined,
  );
});

test("a saved request keeps the original brief and reference without changing either provider payload", () => {
  const active = parseCampaignBrief(brief);
  const agent: Turn = {
    id: "request",
    key: "key",
    prompt: "Draft text",
    mode: "agent",
    references: [],
  };
  const model = { ...agent, mode: "model", modelKind: "image" } as const;
  const campaignBriefSnapshot = parseCampaignBrief(active);
  const captured = {
    ...agent,
    campaignBriefSnapshot,
    requestBody: requestBody(agent),
  };
  active.keep = "Updated brief";
  active.reference!.name = "Replacement image";

  const [restored] = restoreHistory(
    JSON.stringify([
      {
        id: "chat",
        title: "Campaign",
        turns: [
          captured,
          agent,
          { ...agent, campaignBriefSnapshot: { keep: null } },
        ],
      },
    ]),
  );
  assert.deepEqual(restored.turns[0].campaignBriefSnapshot, brief);
  assert.equal(restored.turns[1].campaignBriefSnapshot, undefined);
  assert.equal(restored.turns[2].campaignBriefSnapshot, undefined);
  assert.equal(requestBody(restored.turns[0]), requestBody(agent));
  assert.equal(
    requestBody({ ...agent, campaignBriefSnapshot }),
    requestBody(agent),
  );
  assert.equal(
    modelRequestBody({ ...model, campaignBriefSnapshot }),
    modelRequestBody(model),
  );
});

test("brief snapshots preserve a deliberately empty brief and survive accepted task recovery", () => {
  const [restored] = restoreHistory(
    JSON.stringify([
      {
        id: "chat",
        title: "Campaign",
        turns: [
          {
            id: "valid",
            key: "key",
            prompt: "Draft",
            references: [],
            campaignBriefSnapshot: { keep: "", change: "" },
          },
          {
            id: "damaged",
            acceptedId: "resp_accepted",
            references: null,
            campaignBriefSnapshot: brief,
          },
        ],
      },
    ]),
  );
  assert.deepEqual(restored.turns[0].campaignBriefSnapshot, {
    keep: "",
    change: "",
  });
  assert.equal(restored.turns[1].acceptedId, "resp_accepted");
  assert.deepEqual(restored.turns[1].campaignBriefSnapshot, brief);
});

test("request cards show the captured instructions and distinguish legacy history", () => {
  const current = renderToStaticMarkup(
    createElement(CreativeBrief, {
      prompt: "Draft",
      campaignBriefSnapshot: brief,
    }),
  );
  assert.match(current, /Campaign brief at send time/);
  assert.match(current, /Amber bottle/);
  assert.match(current, /Warm the light/);
  assert.match(current, /Approved product photo/);
  assert.doesNotMatch(current, /<img/);
  const legacy = renderToStaticMarkup(
    createElement(CreativeBrief, { prompt: "Legacy draft" }),
  );
  assert.doesNotMatch(legacy, /Campaign brief at send time/);
});
