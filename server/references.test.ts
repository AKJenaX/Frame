import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Reference, Turn } from "../src/types.js";
import { ReferenceAttachments } from "../src/ReferenceAttachments.js";
import { ReuseReferenceButton } from "../src/MediaResults.js";
import {
  addReference,
  generatedReference,
  referenceInputs,
  referenceIssue,
  referenceLabel,
  referencePreviewIssue,
  removeReference,
} from "../src/references.js";
import { requestBody, restoreHistory } from "../src/recovery.js";

const image: Reference = {
  url: "https://example.com/photo.png",
  mime: "image/png",
  name: "Bengaluru skyline.png",
  source: "upload",
};
const video: Reference = {
  url: "https://example.com/clip.mp4",
  mime: "video/mp4",
  name: "Morning traffic.mp4",
  source: "upload",
};

test("image and video references retain filenames, source and preview identity in composer and submitted messages", () => {
  for (const editable of [true, false]) {
    const html = renderToStaticMarkup(
      createElement(ReferenceAttachments, {
        references: [image, video],
        onRemove: editable ? () => {} : undefined,
      }),
    );
    assert.match(html, /Bengaluru skyline.png/);
    assert.match(html, /Morning traffic.mp4/);
    assert.match(html, /Uploaded reference/);
    assert.match(html, /<img[^>]+alt="Image reference: Bengaluru skyline.png"/);
    assert.match(
      html,
      /<video[^>]+aria-label="Video reference: Morning traffic.mp4"[^>]+controls/,
    );
    assert.match(
      html,
      editable ? /Attached references/ : /Submitted references/,
    );
    assert.equal(
      html.includes("Remove reference 2: Morning traffic.mp4"),
      editable,
    );
  }
});

test("URL and legacy labels identify source without exposing signed query strings", () => {
  const reference: Reference = {
    url: "https://user:secret@example.com/reference%20city.png?token=private",
    mime: "image/png",
    source: "url",
  };
  assert.equal(referenceLabel(reference), "example.com / reference city.png");
  const html = renderToStaticMarkup(
    createElement(ReferenceAttachments, { references: [reference] }),
  );
  assert.match(html, /URL reference/);
  assert.match(html, /example.com \/ reference city.png/);
  assert.equal(
    referenceLabel({ ...image, name: undefined, url: "https://example.com/" }),
    "example.com",
  );
  assert.equal(
    referenceLabel({ ...image, name: undefined, url: "bad link" }),
    "Media reference",
  );
});

test("removal targets the selected attachment even when URLs are duplicated", () => {
  const duplicate = { ...image, name: "Second copy.png" };
  const original = [image, video, duplicate];
  assert.deepEqual(removeReference(original, 2), [image, video]);
  assert.deepEqual(removeReference(original, 0), [video, duplicate]);
  assert.equal(original.length, 3);
});

test("unavailable or expired previews preserve identity and removal instead of rendering broken media", () => {
  const reference = { ...image, url_expires_at: "2000-01-01T00:00:00Z" };
  const html = renderToStaticMarkup(
    createElement(ReferenceAttachments, {
      references: [reference],
      onRemove: () => {},
    }),
  );
  assert.match(html, /Preview unavailable/);
  assert.match(html, /Bengaluru skyline.png/);
  assert.match(html, /Remove reference 1/);
  assert.doesNotMatch(html, /<img/);
  assert.match(referencePreviewIssue(image, true)!, /could not load/);
  assert.equal(referencePreviewIssue(image, false), undefined);
});

test("every attachment source shares the four-reference limit and MIME/URL validation", () => {
  let refs: Reference[] = [];
  for (const reference of [
    image,
    video,
    { ...image, url: "https://example.com/link.png", source: "url" as const },
    generatedReference(
      { url: "https://example.com/result.png", mime_type: image.mime },
      "Generated city",
    ),
  ])
    refs = addReference(refs, reference);
  assert.equal(refs.length, 4);
  assert.throws(() => addReference(refs, video), /up to 4 references/);
  assert.throws(
    () => addReference([], { ...image, url: "http://example.com/photo.png" }),
    /HTTPS/,
  );
  assert.throws(
    () =>
      addReference([], { ...image, mime: "image/gif" as Reference["mime"] }),
    /JPEG/,
  );
  assert.throws(
    () =>
      addReference([], { ...image, url_expires_at: "2000-01-01T00:00:00Z" }),
    /expired/,
  );
});

test("generated image/video reuse only invokes the composer callback and preserves source/expiry", () => {
  let composer: Reference[] = [];
  for (const original of [image, video]) {
    const file = {
      url: original.url,
      mime_type: original.mime,
      role: "result" as const,
      url_expires_at: "2099-01-01T00:00:00Z",
    };
    const button = ReuseReferenceButton({
      file,
      name: "Generated city",
      onUseReference: (selected, name) => {
        composer = addReference(composer, generatedReference(selected, name));
      },
    });
    assert.equal(button.props.type, "button");
    assert.equal(
      button.props.children,
      original === image ? "Refine this image" : "Use as reference",
    );
    button.props.onClick();
    assert.equal(composer.at(-1)?.source, "generated");
    assert.equal(composer.at(-1)?.mime, original.mime);
    assert.equal(composer.at(-1)?.url_expires_at, file.url_expires_at);
  }
  assert.equal(composer.length, 2);
  const disabled = ReuseReferenceButton({
    file: { url: image.url, mime_type: image.mime, role: "result" },
    name: "Generated city",
    disabledReason: "Reference limit reached",
    onUseReference: () => assert.fail("disabled reuse must not dispatch"),
  });
  disabled.props.onClick();
  assert.equal(disabled.props.disabled, true);
});

test("reuse and new submissions reject expired, unsafe or unsupported media without replacing saved retries", () => {
  assert.throws(
    () =>
      generatedReference(
        {
          url: image.url,
          mime_type: image.mime,
          url_expires_at: "2000-01-01T00:00:00Z",
        },
        "Expired",
      ),
    /expired/,
  );
  assert.throws(
    () =>
      generatedReference(
        { url: "javascript:alert(1)", mime_type: image.mime },
        "Unsafe",
      ),
    /HTTPS/,
  );
  assert.throws(
    () =>
      generatedReference(
        { url: image.url, mime_type: "image/gif" },
        "Unsupported",
      ),
    /format/,
  );
  assert.match(
    referenceIssue({ ...image, url_expires_at: "2000-01-01T00:00:00Z" })!,
    /expired/,
  );
});

test("old conversations reopen with URL labels; new metadata persists separately from frozen SDK inputs", () => {
  const legacy: Turn = {
    id: "turn",
    prompt: "Refine the city",
    key: crypto.randomUUID(),
    references: [{ url: image.url, mime: image.mime }],
  };
  legacy.requestBody = requestBody(legacy);
  const modern: Turn = {
    ...legacy,
    id: "modern",
    references: [image, video],
    requestBody: undefined,
  };
  modern.requestBody = requestBody({
    ...modern,
    references: referenceInputs(modern.references),
  });
  const restored = restoreHistory(
    JSON.stringify([
      {
        id: "conversation",
        title: "City",
        updated: 1,
        turns: [legacy, modern],
      },
    ]),
  );
  assert.equal(
    referenceLabel(restored[0].turns[0].references[0]),
    "example.com / photo.png",
  );
  assert.equal(restored[0].turns[1].references[0].name, image.name);
  assert.equal(restored[0].turns[1].references[1].source, "upload");
  assert.equal(requestBody(restored[0].turns[0]), legacy.requestBody);
  assert.equal(requestBody(restored[0].turns[1]), modern.requestBody);
  assert.deepEqual(
    JSON.parse(modern.requestBody).references,
    referenceInputs([image, video]),
  );
  assert.doesNotMatch(modern.requestBody, /name|source|url_expires_at/);
});
