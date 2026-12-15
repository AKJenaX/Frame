import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StudioHero } from "../src/StudioHero.js";
import { PromptComposer } from "../src/PromptComposer.js";
import { ConnectionDialog } from "../src/ConnectionDialog.js";
import { ArtifactCards } from "../src/MediaResults.js";

function props() {
  return {
    prompt: "A cinematic city",
    onPrompt: (_value: string) => {},
    onSubmit: () => {},
    waiting: false,
    busy: false,
    uploading: false,
    cancelling: false,
    references: [],
    notice: "",
    error: "",
    onRemove: (_index: number) => {},
    onUpload: (_file: File) => {},
    fileInput: { current: null },
    canSend: true,
    canCancel: false,
    onCancel: () => {},
    urlOpen: false,
    onToggleUrl: () => {},
    url: "",
    onUrl: (_value: string) => {},
    mime: "image/png" as const,
    onMime: () => {},
    onAttachUrl: () => {},
  };
}
function find(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined {
  for (const child of Array.isArray(node) ? node : [node]) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    if (predicate(child)) return child;
    const match = find(child.props.children as ReactNode, predicate);
    if (match) return match;
  }
}

test("Model API composer labels its selected model, disables references and never submits on render", () => {
  let submitted = 0;
  const component = PromptComposer({
    ...props(),
    modelLabel: "FLUX Schnell",
    onSubmit: () => {
      submitted++;
    },
  });
  const html = renderToStaticMarkup(component);
  assert.match(html, /FLUX Schnell/);
  assert.match(html, /no Agent memory/);
  assert.doesNotMatch(html, /Agent chooses the model/);
  assert.equal(
    find(
      component,
      (e) => e.props["aria-label"] === "Upload image or video reference",
    )?.props.disabled,
    true,
  );
  assert.equal(
    find(component, (e) => e.props["aria-label"] === "Attach media URL")?.props
      .disabled,
    true,
  );
  assert.equal(submitted, 0);
  assert.equal(
    find(component, (e) => e.type === "textarea")?.props.maxLength,
    2000,
  );
  assert.equal(
    find(component, (e) => e.type === "input" && e.props.type === "file")?.props
      .disabled,
    true,
  );
});

test("decorative studio sculpture has a static server-rendered shape without canvas, WebGL or asset loading", () => {
  const html = renderToStaticMarkup(createElement(StudioHero));
  assert.match(html, /aria-hidden="true"/);
  assert.match(html, /frame-back/);
  assert.match(html, /frame-front/);
  assert.match(html, /data-visible="false"/);
  assert.doesNotMatch(html, /<canvas|<img|<video|<script/);
});

test("controlled composer preserves keyboard submission semantics and never submits while rendering", () => {
  let submissions = 0,
    changes = "";
  const node = PromptComposer({
    ...props(),
    onSubmit: () => submissions++,
    onPrompt: (value) => (changes = value),
  });
  assert.equal(submissions, 0);
  const textarea = find(node, (element) => element.type === "textarea")!;
  const keydown = textarea.props.onKeyDown as (event: unknown) => void;
  let prevented = 0;
  keydown({
    key: "Enter",
    shiftKey: true,
    nativeEvent: { isComposing: false },
    preventDefault: () => prevented++,
  });
  keydown({
    key: "Enter",
    shiftKey: false,
    nativeEvent: { isComposing: true },
    preventDefault: () => prevented++,
  });
  assert.equal(submissions, 0);
  keydown({
    key: "Enter",
    shiftKey: false,
    nativeEvent: { isComposing: false },
    preventDefault: () => prevented++,
  });
  assert.equal(submissions, 1);
  assert.equal(prevented, 1);
  (textarea.props.onChange as (event: unknown) => void)({
    target: { value: "Keep the city" },
  });
  assert.equal(changes, "Keep the city");
  const send = find(
    node,
    (element) => element.props["aria-label"] === "Send creative request",
  )!;
  assert.equal(send.props.type, "button");
  (send.props.onClick as () => void)();
  assert.equal(submissions, 2);
});

test("composer retains disabled input, cancellation and attachment-limit states", () => {
  const busy = renderToStaticMarkup(
    createElement(PromptComposer, { ...props(), busy: true, canCancel: false }),
  );
  assert.match(busy, /textarea[^>]+disabled/);
  assert.match(busy, /aria-label="Cancel generation"[^>]+disabled/);
  const waiting = renderToStaticMarkup(
    createElement(PromptComposer, {
      ...props(),
      waiting: true,
      canSend: false,
    }),
  );
  assert.match(waiting, /Answer the question above/);
  assert.match(waiting, /aria-label="Send creative request"[^>]+disabled/);
  const references = Array.from({ length: 4 }, (_, i) => ({
    url: `https://example.com/${i}.png`,
    mime: "image/png" as const,
    name: `Reference ${i}.png`,
    source: "upload" as const,
  }));
  const full = PromptComposer({ ...props(), references, urlOpen: true });
  assert.equal(
    find(
      full,
      (element) =>
        element.props["aria-label"] === "Upload image or video reference",
    )!.props.disabled,
    true,
  );
  assert.equal(
    find(full, (element) => element.props["aria-label"] === "Attach media URL")!
      .props.disabled,
    true,
  );
  const html = renderToStaticMarkup(full);
  assert.match(html, /Reference 3.png/);
  assert.match(html, /Remove reference 4/);
});

test("media cards retain original brief context without starting a request or duplicating the media", () => {
  const html = renderToStaticMarkup(
    createElement(ArtifactCards, {
      artifacts: [
        {
          id: "city",
          type: "fal.artifact",
          kind: "media",
          revision: 1,
          files: [
            {
              role: "result",
              url: "https://example.com/city.png",
              mime_type: "image/png",
            },
          ],
        },
      ],
      prompt: "Cinematic city <script>unsafe</script>",
      onUseReference: () => assert.fail("render must not reuse"),
    }),
  );
  assert.match(html, /Original creative brief/);
  assert.match(html, /Cinematic city &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.equal(html.split("<img").length - 1, 1);
  assert.match(html, /Use as reference/);
});

test("connection dialog retains accurate authorization and shared-workspace semantics", () => {
  const html = renderToStaticMarkup(
    createElement(ConnectionDialog, {
      detail: "Agent authorization unverified",
      protectedApi: true,
      token: "",
      onToken: () => {},
      onSave: () => assert.fail("must not save during rendering"),
      onClose: () => {},
    }),
  );
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.match(html, /Agent authorization unverified/);
  assert.match(html, /does not create an individual account/);
  assert.match(html, /type="password"/);
});
