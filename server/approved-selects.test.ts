import assert from "node:assert/strict";
import test from "node:test";
import {
  APPROVAL_NOTE_LIMIT,
  APPROVED_SELECTS_KEY,
  readApprovedSelects,
  resolveApprovedSelects,
  saveApprovedSelects,
  updateApprovalNote,
  type ApprovedSelect,
  type ResolvedSelect,
} from "../src/approved-selects.js";
import { artworkKey } from "../src/artwork-index.js";
import {
  deleteCampaignConversation,
  emptyCampaignWorkspaces,
  nameCampaign,
  readCampaignWorkspaces,
  saveCampaignWorkspaces,
} from "../src/campaign-workspaces.js";
import { restoreHistory, STORE } from "../src/recovery.js";
import { campaignExportIssue, exportCampaign } from "../src/campaign-export.js";
import type { Conversation, Snapshot } from "../src/types.js";

const selection: ApprovedSelect = {
  conversationId: "campaign",
  artworkKey: artworkKey("request", "result", 0),
  name: "Image 1",
};
const oldUrl = "https://v3b.fal.media/files/original.png";
const newUrl = "https://v3b.fal.media/files/refreshed.png";
function conversation(url: string): Conversation {
  const artifact = {
    type: "fal.artifact",
    id: "result",
    kind: "media",
    revision: 1,
    files: [{ url, role: "result", mime_type: "image/png" }],
  } as Snapshot["artifacts"][number];
  return {
    id: "campaign",
    title: "Campaign",
    updated: 1,
    turns: [
      {
        id: "request",
        key: "fixture",
        prompt: "Image",
        references: [],
        snapshot: {
          id: "fixture",
          status: "completed",
          text: "",
          error: null,
          pending: [],
          fal: {
            phase: "finished",
            sequence_number: 1,
            conversation_id: "fixture",
            pending_input_ids: [],
            final_artifact_ids: ["result"],
          },
          output: [artifact],
          artifacts: [artifact],
        },
      },
    ],
  };
}

test("approvals persist by artwork identity, resolve refreshed links and keep missing entries visible", () => {
  const data = new Map<string, string>();
  const storage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  };
  saveApprovedSelects(storage, [selection]);
  assert.doesNotMatch(data.get(APPROVED_SELECTS_KEY)!, /https:/);
  const restored = readApprovedSelects(storage);
  assert.equal(
    resolveApprovedSelects(restored, [conversation(oldUrl)])[0].artwork?.file
      .url,
    oldUrl,
  );
  assert.equal(
    resolveApprovedSelects(restored, [conversation(newUrl)])[0].artwork?.file
      .url,
    newUrl,
  );
  assert.equal(resolveApprovedSelects(restored, [])[0].artwork, undefined);
  data.set(
    APPROVED_SELECTS_KEY,
    JSON.stringify([null, selection, selection, { artworkKey: "other" }]),
  );
  assert.deepEqual(readApprovedSelects(storage), [selection]);
});

test("campaign export contains the exact two approved image files in a ZIP", async () => {
  const [first] = resolveApprovedSelects([selection], [conversation(oldUrl)]);
  const second: ResolvedSelect = {
    ...first,
    artwork: {
      ...first.artwork!,
      number: 2,
      file: { ...first.artwork!.file, url: newUrl },
    },
  };
  const png = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10];
  const imageBytes = [
    Uint8Array.from([...png, 1]),
    Uint8Array.from([...png, 2]),
  ];
  const calls: string[] = [];
  const progress: number[] = [];
  const archive = await exportCampaign([first, second], {
    onProgress: (done) => progress.push(done),
    fetchImage: async (input, opts) => {
      assert.equal(opts?.credentials, "omit");
      assert.equal(opts?.redirect, "error");
      calls.push(String(input));
      return new Response(imageBytes[calls.length - 1]);
    },
  });
  assert.equal(archive.type, "application/zip");
  assert.deepEqual(calls, [oldUrl, newUrl]);
  assert.deepEqual(progress, [1, 2]);
  const bytes = new Uint8Array(await archive.arrayBuffer());
  const fields = new DataView(bytes.buffer);
  let offset = 0;
  for (let index = 0; index < 2; index++) {
    assert.equal(fields.getUint32(offset, true), 0x04034b50);
    const size = fields.getUint32(offset + 18, true);
    const nameLength = fields.getUint16(offset + 26, true);
    assert.equal(
      new TextDecoder().decode(
        bytes.slice(offset + 30, offset + 30 + nameLength),
      ),
      "0" + (index + 1) + "-request-1-image-" + (index + 1) + ".png",
    );
    const start = offset + 30 + nameLength;
    assert.deepEqual(bytes.slice(start, start + size), imageBytes[index]);
    offset = start + size;
  }
  assert.equal(fields.getUint32(offset, true), 0x02014b50);
  assert.equal(fields.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(fields.getUint16(bytes.length - 12, true), 2);
});

test("expired, external or missing selects block the whole set without downloading", async () => {
  const [valid] = resolveApprovedSelects([selection], [conversation(oldUrl)]);
  const [external] = resolveApprovedSelects(
    [selection],
    [conversation("https://example.invalid/external.png")],
  );
  const expired = {
    ...valid,
    artwork: {
      ...valid.artwork!,
      file: { ...valid.artwork!.file, url_expires_at: "2001-01-01T00:00:00Z" },
    },
  };
  const [missing] = resolveApprovedSelects([selection], []);
  assert.match(campaignExportIssue(external)!, /host/);
  for (const unavailable of [external, expired, missing]) {
    await assert.rejects(
      exportCampaign([valid, unavailable], {
        fetchImage: async () =>
          assert.fail("must validate the entire set up front"),
      }),
    );
  }
  await assert.rejects(
    exportCampaign([valid], {
      fetchImage: async () => new Response("<html>not an image</html>"),
    }),
    /image format/,
  );
});

test("approval notes persist by image identity and can be edited or cleared", () => {
  const other = { ...selection, conversationId: "another-campaign" };
  const original = [selection, other];
  const noted = updateApprovalNote(
    original,
    selection,
    "  Strong silhouette\\nGood space for copy.  ",
  )!;
  assert.equal(original[0].note, undefined);
  assert.equal(noted[0].note, "Strong silhouette\\nGood space for copy.");
  assert.equal(noted[1], other);

  let saved = "";
  const storage = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
  };
  saveApprovedSelects(storage, noted);
  const restored = readApprovedSelects(storage);
  assert.deepEqual(restored, noted);
  assert.equal(
    resolveApprovedSelects(restored, [conversation(newUrl)])[0].select.note,
    noted[0].note,
  );
  assert.deepEqual(updateApprovalNote(restored, selection, "   "), original);
  assert.equal(updateApprovalNote([other], selection, "Stale note"), undefined);
  assert.equal(
    updateApprovalNote(
      original,
      selection,
      "a".repeat(APPROVAL_NOTE_LIMIT + 1),
    )?.[0].note?.length,
    APPROVAL_NOTE_LIMIT,
  );
  saved = JSON.stringify([{ ...selection, note: { invalid: true } }]);
  assert.deepEqual(readApprovedSelects(storage), [selection]);
});

test("deleting a conversation removes its approved images and notes while the remaining selection stays exportable after reload", () => {
  const removed = conversation(oldUrl);
  const kept = { ...conversation(newUrl), id: "keep" };
  const extra = {
    ...conversation(newUrl),
    id: "other-campaign",
    campaignId: "other",
  };
  const initial = nameCampaign(
    emptyCampaignWorkspaces(),
    "other",
    "Other campaign",
  );
  const removedSelect = { ...selection, note: "Remove with its request" };
  const keptSelect = {
    ...selection,
    conversationId: kept.id,
    note: "Keep with its request",
  };
  const extraSelect = {
    ...selection,
    conversationId: extra.id,
    note: "Other campaign's note",
  };
  initial.campaigns[0].approved = [removedSelect, keptSelect];
  initial.campaigns[1].approved = [extraSelect];
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };

  deleteCampaignConversation(
    removed.id,
    [removed, kept, extra],
    initial,
    (chats) => storage.setItem(STORE, JSON.stringify(chats)),
    (workspaces) => saveCampaignWorkspaces(storage, workspaces),
  );
  const savedChats = restoreHistory(storage.getItem(STORE));
  const savedWorkspaces = readCampaignWorkspaces(storage);
  assert.deepEqual(
    savedChats.map((chat) => chat.id),
    [kept.id, extra.id],
  );
  assert.deepEqual(savedWorkspaces.campaigns[0].approved, [keptSelect]);
  assert.deepEqual(savedWorkspaces.campaigns[1].approved, [extraSelect]);
  const [remainingSelect] = resolveApprovedSelects(
    savedWorkspaces.campaigns[0].approved,
    savedChats,
  );
  assert.equal(campaignExportIssue(remainingSelect), undefined);
  assert.equal(remainingSelect.artwork?.file.url, newUrl);
  assert.deepEqual(initial.campaigns[0].approved, [removedSelect, keptSelect]);
});

test("a failed history write leaves approvals intact and a failed approval write restores history", () => {
  const chats = [conversation(oldUrl)];
  const workspaces = emptyCampaignWorkspaces();
  workspaces.campaigns[0].approved = [
    { ...selection, note: "Retain on failure" },
  ];
  let saveAttempts = 0;
  assert.throws(
    () =>
      deleteCampaignConversation(
        chats[0].id,
        chats,
        workspaces,
        () => {
          throw new Error("History changed");
        },
        () => {
          saveAttempts++;
        },
      ),
    /History changed/,
  );
  assert.equal(saveAttempts, 0);

  let saved = chats;
  assert.throws(
    () =>
      deleteCampaignConversation(
        chats[0].id,
        chats,
        workspaces,
        (next) => {
          saved = next;
        },
        () => {
          throw new Error("Storage full");
        },
      ),
    /conversation and its notes were kept/,
  );
  assert.equal(saved, chats);
  assert.equal(workspaces.campaigns[0].approved[0].note, "Retain on failure");
});
