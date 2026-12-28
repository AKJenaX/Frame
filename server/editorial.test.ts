import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Welcome, examples } from "../src/Welcome.js";
import { resultLabel } from "../src/MediaResults.js";
import type { Turn } from "../src/types.js";

test("welcome loads one panorama and three real draft actions without a submission", () => {
  const html = renderToStaticMarkup(
    createElement(Welcome, {
      disabled: false,
      children: "composer",
      onChoose: () => assert.fail("no automatic draft"),
    }),
  );
  assert.equal(html.match(/class="art-print"/g)?.length, 3);
  assert.match(html, /dawn\.webp/);
  assert.doesNotMatch(html, /aurora\.webp|tidal\.webp/);
  assert.match(html, /Explore prompts/);
  assert.match(html, /Curated prompts/);
  for (const example of examples) assert.ok(html.includes(example.kind));
  assert.equal(examples.filter((e) => e.refine).length, 1);
});

test("labels describe supplied references without claiming the Agent edited them", () => {
  const t: Turn = {
    id: "2",
    prompt: "Change the light",
    references: [],
    key: "key",
    mode: "agent",
  };
  assert.equal(resultLabel(t, 2), "Generated media #2");
  const source = {
    source: "generated",
    sourceRequest: 1,
    url: "https://example.invalid/test.png",
    mime: "image/png",
  } as const;
  assert.equal(
    resultLabel({ ...t, references: [source, source] }, 2),
    "Generated media #2 / References from #1",
  );
  assert.equal(
    resultLabel({ ...t, references: [{ ...source, sourceRequest: 3 }] }, 2),
    "Generated media #2 / With references",
  );
  assert.equal(
    resultLabel(
      {
        ...t,
        mode: "model",
        modelTask: { kind: "gpt-image-edit" } as Turn["modelTask"],
      },
      2,
    ),
    "Edit result #2",
  );
});
