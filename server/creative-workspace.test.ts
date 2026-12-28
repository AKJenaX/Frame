import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { artworkIndex, artworkKey } from "../src/artwork-index";
import { ArtworkContext, InspectImage } from "../src/ArtworkViewer";
import { ArtifactCards } from "../src/MediaResults";
import { ReferenceAttachments } from "../src/ReferenceAttachments";
import { canDockComposer } from "../src/scroll";
import type { Turn } from "../src/types";

test("the draft leaves reading room when the keyboard opens or references grow", () => {
  assert.equal(canDockComposer(200, 740), true);
  assert.equal(canDockComposer(200, 395), false);
  assert.equal(canDockComposer(380, 740), false);
  assert.equal(canDockComposer(0, 0), false);
});

test("viewer keys match card slots across thumbnails, video, repeated URLs and requests", () => {
  const image = {
    role: "output",
    mime_type: "image/jpeg",
    url: "https://example.invalid/study.jpg",
  };
  const artifact = {
    id: "a:1",
    kind: "media",
    type: "fal.artifact",
    files: [
      { ...image, role: "thumbnail" },
      image,
      { ...image, mime_type: "video/mp4" },
      image,
    ],
  };
  const turns = ["first", "second"].map((id) => ({
    id,
    prompt: id,
    references: [],
    modelTask: { artifacts: [artifact] },
  })) as unknown as Turn[];
  const images = artworkIndex(turns);
  assert.deepEqual(
    images.map(({ key, request }) => [key, request]),
    [
      [artworkKey("first", "a:1", 0), 1],
      [artworkKey("first", "a:1", 2), 1],
      [artworkKey("second", "a:1", 0), 2],
      [artworkKey("second", "a:1", 2), 2],
    ],
  );
  assert.notEqual(artworkKey("first:a", "1", 0), images[0].key);
});

test("closed inspection controls never load a second copy or offer sample refinement", () => {
  const html = renderToStaticMarkup(
    createElement(InspectImage, { src: "/sample.jpg", alt: "Sample" }),
  );
  assert.match(html, /Preview image in studio/);
  assert.doesNotMatch(html, /<img|sample\.jpg|Refine/);
});

test("a pending file is labelled as local until the upload completes", () => {
  const html = renderToStaticMarkup(
    createElement(ReferenceAttachments, {
      references: [
        {
          source: "upload",
          mime: "image/jpeg",
          name: "Study.jpg",
          url: "",
          transfer: "uploading",
        },
      ],
      onRemove: () => assert.fail("unexpected removal"),
    }),
  );
  assert.match(html, /data-preview="pending"/);
  assert.match(html, /Uploading to fal storage/);
  assert.match(html, /Local file/);
  assert.doesNotMatch(html, /Uploaded reference|Preview unavailable/);
});

test("the selected refinement image has its own group without changing attachment indices", () => {
  const html = renderToStaticMarkup(
    createElement(ReferenceAttachments, {
      targetIndex: 1,
      references: [
        {
          source: "url",
          url: "https://example.invalid/support.jpg",
          mime: "image/jpeg",
          name: "Lighting reference",
        },
        {
          source: "generated",
          url: "https://example.invalid/edit.jpg",
          mime: "image/jpeg",
          name: "Image 2",
          sourceRequest: 1,
        },
      ],
      onRemove: () => assert.fail("render must not remove anything"),
    }),
  );
  assert.match(
    html,
    /Refinement target[\s\S]*Editing Image 2[\s\S]*Remove reference 2: Image 2/,
  );
  assert.match(
    html,
    /Additional references[\s\S]*Remove reference 1: Lighting reference/,
  );
});

test("the draft badge tracks stable artwork identity independently of the selection", () => {
  const file = {
    role: "result" as const,
    mime_type: "image/jpeg",
    url: "https://example.invalid/shared.jpg",
  };
  const html = renderToStaticMarkup(
    createElement(
      ArtworkContext.Provider,
      {
        value: {
          turns: [],
          draftTarget: {
            key: artworkKey("turn", "set", 1),
            url: file.url,
            name: "Image 2",
          },
          refine: () => assert.fail("render must not prepare a draft"),
        },
      },
      createElement(ArtifactCards, {
        metricTurn: { id: "turn", mode: "agent" },
        artifacts: [
          {
            id: "set",
            type: "fal.artifact",
            kind: "media",
            revision: 1,
            files: [file, file],
          },
        ],
      }),
    ),
  );
  assert.match(html, /aria-label="Select Image 1" aria-pressed="true"/);
  assert.match(
    html,
    /aria-label="Select Image 2, in draft" aria-pressed="false"/,
  );
  assert.equal(html.match(/class="artwork-draft-badge"/g)?.length, 1);
  assert.ok(html.indexOf("result-picker") < html.indexOf("result-stage"));
});

test("result actions distinguish continuing the draft from switching its target", () => {
  const file = {
    role: "result" as const,
    mime_type: "image/jpeg",
    url: "https://example.invalid/selected.jpg",
  };
  function render(targetSlot: number, targetUrl: string) {
    return renderToStaticMarkup(
      createElement(
        ArtworkContext.Provider,
        {
          value: {
            turns: [],
            draftTarget: {
              key: artworkKey("turn", "set", targetSlot),
              url: targetUrl,
              name: "Image " + (targetSlot + 1),
            },
            referenceLimitReason: (url) =>
              url !== file.url ? "Remove a reference first." : undefined,
            refine: () => assert.fail("render must not refine"),
          },
        },
        createElement(ArtifactCards, {
          metricTurn: { id: "turn", mode: "agent" },
          artifacts: [
            {
              id: "set",
              type: "fal.artifact",
              kind: "media",
              revision: 1,
              files: [
                file,
                { ...file, url: "https://example.invalid/other.jpg" },
              ],
            },
          ],
          onUseReference: () => assert.fail("render must not attach"),
        }),
      ),
    );
  }

  const current = render(0, file.url);
  assert.match(current, />Continue refinement<\/button>/);
  assert.doesNotMatch(current, /Switch target|stays attached/);
  const other = render(1, "https://example.invalid/other.jpg");
  assert.match(other, />Switch target<\/button>/);
  assert.match(other, /aria-haspopup="dialog"/);
  assert.doesNotMatch(other, /stays attached/);
});
