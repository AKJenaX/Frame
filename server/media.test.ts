import { MediaFailure } from "../src/MediaResults.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MediaResults } from "../src/MediaResults.js";
import type { Snapshot } from "../src/types.js";
const snapshot: Snapshot = {
  id: "resp",
  status: "completed",
  fal: {
    phase: "finished",
    conversation_id: "c",
    sequence_number: 1,
    pending_input_ids: [],
    final_artifact_ids: [],
  },
  text: "",
  artifacts: [],
  output: [],
  pending: [],
  error: null,
};
test("missing result files remain visible with a read-only refresh action", () => {
  const html = renderToStaticMarkup(
    createElement(MediaResults, {
      snapshot: {
        ...snapshot,
        artifacts: [
          {
            id: "artifact_missing",
            type: "fal.artifact",
            kind: "media",
            media_type: "image",
            revision: 1,
          },
        ],
      },
      onRefresh: () => {},
      disabled: false,
    }),
  );
  assert.match(html, /artifact_missing/);
  assert.match(html, /no available result files/);
  assert.match(html, /Refresh media links/);
});
test("expired or unsafe result URLs display feedback instead of a broken or hidden media result", () => {
  const html = renderToStaticMarkup(
    createElement(MediaResults, {
      snapshot: {
        ...snapshot,
        artifacts: [
          {
            id: "a",
            type: "fal.artifact",
            kind: "media",
            revision: 1,
            files: [
              {
                role: "result",
                url: "https://example.com/expired",
                mime_type: "video/mp4",
                url_expires_at: "2000-01-01T00:00:00Z",
              },
            ],
          },
        ],
      },
      onRefresh: () => {},
      disabled: false,
    }),
  );
  assert.match(html, /link has expired/);
  assert.doesNotMatch(html, /<video/);
});

test("generated reference actions exist only for supported files and explain expiry/limit restrictions", () => {
  const artifacts = (mime: string, expires?: string): Snapshot["artifacts"] => [
    {
      id: "generated_city",
      type: "fal.artifact",
      kind: "media",
      revision: 1,
      files: [
        {
          role: "result",
          url: "https://example.com/city",
          mime_type: mime,
          url_expires_at: expires,
        },
      ],
    },
  ];
  const render = (mime: string, expires?: string, reason?: string) =>
    renderToStaticMarkup(
      createElement(MediaResults, {
        snapshot: { ...snapshot, artifacts: artifacts(mime, expires) },
        onRefresh: () => {},
        disabled: false,
        onUseReference: () =>
          assert.fail("rendering must not attach or submit media"),
        reuseDisabledReason: reason,
      }),
    );
  assert.match(render("image/png"), /Refine this image/);
  assert.match(render("video/mp4"), /Use as reference/);
  assert.doesNotMatch(
    render("image/gif"),
    /Refine this image|Use as reference/,
  );
  assert.match(
    render("image/png", "2000-01-01T00:00:00Z"),
    /disabled=""[^>]+title="This media link has expired/,
  );
  assert.match(
    render("video/mp4", undefined, "Use up to 4 references"),
    /disabled=""[^>]+title="Use up to 4 references/,
  );
});

test("only a transient preview failure offers media retry", () => {
  let retried = false;
  const retry = () => {
    retried = true;
  };
  const render = (issue?: string) =>
    renderToStaticMarkup(createElement(MediaFailure, { issue, retry }));
  assert.match(render(), /Retry media load/);
  assert.doesNotMatch(render("Expired link"), /Retry media load/);
  assert.equal(retried, false);
});
