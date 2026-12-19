import { modelChoices, Picker } from "../src/StudioControls.js";
import { MODEL_IDS, isEditingModel, isModelKind } from "../src/model.js";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createElement,
  isValidElement,
  type ReactNode,
  type ReactElement,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { editReady } from "../src/references.js";
import { StudioHero, scenes } from "../src/StudioHero.js";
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
  assert.match(html, /Text-to-image/);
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

test("image editing enables image attachment controls and excludes video inputs", () => {
  const html = renderToStaticMarkup(
    PromptComposer({
      ...props(),
      modelLabel: "openai/gpt-image-2/edit",
      modelEditing: true,
      urlOpen: true,
    }),
  );
  assert.match(html, /Image editing · attach 1–4 image references/);
  assert.match(html, /aria-label="Upload image reference"/);
  assert.match(html, /accept="image\/jpeg,image\/png,image\/webp"/);
  assert.doesNotMatch(html, /video\/mp4|video\/webm/);
});

test("scene gallery initially renders local artwork with no renderer or submission", () => {
  const html = renderToStaticMarkup(
    createElement(StudioHero, {
      disabled: false,
      onUse: () => assert.fail("render must not load a draft"),
    }),
  );
  assert.match(html, /aria-hidden="true"/);
  assert.match(html, /Use scene prompt/);
  assert.match(html, /Next scene/);
  assert.doesNotMatch(html, /3D layers|WebGL/);
  assert.match(html, /frame-back/);
  assert.match(html, /frame-front/);
  assert.match(html, /frame-core/);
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
  assert.match(
    html,
    /class="image-preview"[^>]+target="_blank"[^>]+rel="noreferrer"/,
  );
  assert.match(html, /data-loaded="false"/);
  assert.match(html, /Cinematic city &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.equal(html.split("<img").length - 1, 1);
  assert.match(html, /Refine this image/);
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

test("refinement keeps the draft and references and needs an explicit edit model in Model mode", () => {
  const draft = {
    ...props(),
    refining: true,
    references: [
      {
        url: "https://example.com/a.png",
        mime: "image/png" as const,
        name: "Original",
      },
      {
        url: "https://example.com/b.png",
        mime: "image/png" as const,
        source: "generated" as const,
        name: "Result",
      },
    ],
    onSubmit: () => assert.fail("Preparing a draft must never submit"),
  };
  const html = renderToStaticMarkup(PromptComposer(draft));
  assert.match(html, /REFINE THIS IMAGE/);
  assert.match(html, /what to change and what to keep/);
  assert.match(html, /Original/);
  assert.match(html, /Result/);
  assert.match(html, /A cinematic city/);
  const node = PromptComposer({ ...draft, modelLabel: "FLUX Schnell" });
  assert.match(renderToStaticMarkup(node), /Choose an Image editing model/);
  assert.equal(
    find(node, (e) => e.props["aria-label"] === "Send creative request")?.props
      .disabled,
    true,
  );
  const keydown = find(node, (e) => e.type === "textarea")!.props.onKeyDown as (
    e: unknown,
  ) => void;
  keydown({ key: "Enter", nativeEvent: {}, preventDefault() {} });
  const editing = PromptComposer({
    ...draft,
    modelLabel: "Editor",
    modelEditing: true,
  });
  assert.equal(
    find(editing, (e) => e.props["aria-label"] === "Send creative request")
      ?.props.disabled,
    false,
  );
});

test("composer distinguishes file transfer, link attachment and upload failures", () => {
  const render = (changes: Partial<ReturnType<typeof props>>) =>
    renderToStaticMarkup(PromptComposer({ ...props(), ...changes }));
  assert.match(render({}), /Selecting a file uploads it to fal storage/);
  assert.match(
    render({ urlOpen: true }),
    /HTTPS links attach without uploading/,
  );
  assert.match(
    render({ uploading: true }),
    /role="status">Uploading file to fal storage/,
  );
  assert.match(
    render({ error: "Upload failed. Try again." }),
    /role="alert">Upload failed/,
  );
});

test("studio styles disable motion on request and keep mobile editing in page flow", () => {
  const css = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  assert.match(
    css,
    /@media \(prefers-reduced-motion: reduce\)[^{]*\{[^}]*animation: none !important;[^}]*transition: none !important;/,
  );
  const art = readFileSync(
    new URL("../src/artwork.css", import.meta.url),
    "utf8",
  );
  assert.match(art, /prefers-reduced-motion: no-preference/);
  assert.match(art, /max-width: 760px/);
  assert.match(
    css,
    /\.bottom-composer\s*\{[^}]*position: static;[^}]*overflow: visible/,
  );
});

test("refinement requires a picture through edits, replacement and explicit exit", () => {
  let refining = true;
  const draft = () =>
    PromptComposer({
      ...props(),
      refining,
      onExitRefinement: () => {
        refining = false;
      },
      onSubmit: () => assert.fail("draft changes must not send"),
    });
  const sendDisabled = (node: ReactNode) =>
    find(node, (e) => e.props["aria-label"] === "Send creative request")?.props
      .disabled;
  for (const prompt of [
    "Edit the attached image.",
    "Edit the attached image gently.",
    "Completely different wording",
  ]) {
    assert.equal(
      sendDisabled(PromptComposer({ ...props(), refining, prompt })),
      true,
    );
  }
  const exit = find(draft(), (e) => e.props.className === "exit-edit")!;
  assert.equal(exit.props.type, "button");
  (exit.props.onClick as () => void)();
  assert.equal(sendDisabled(draft()), false);
});

test("only available, loaded images satisfy the edit requirement", () => {
  const image = {
    url: "https://example.com/image.png",
    mime: "image/png" as const,
  };
  assert.equal(editReady([], []), false);
  assert.equal(editReady([image], []), false);
  assert.equal(editReady([image], [image]), true);
  for (const ref of [
    { ...image, url: "http://example.com/a.png" },
    { ...image, url_expires_at: "2000-01-01T00:00:00Z" },
    { ...image, mime: "video/mp4" as const },
  ])
    assert.equal(editReady([ref], [ref]), false);
});

test("scene motion pauses outside the viewport and preview animation waits for loading", () => {
  const css = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  const art = readFileSync(
    new URL("../src/artwork.css", import.meta.url),
    "utf8",
  );
  assert.match(art, /animation-play-state: paused/);
  assert.match(art, /data-visible="true"[^}]*animation-play-state: running/);
  assert.match(css, /img\[data-loaded="false"\][^}]*aspect-ratio/);
  assert.match(css, /img\[data-loaded="true"\][^}]*animation: media-reveal/);
});

test("each scene has a distinct prompt and three local WebP layers", () => {
  assert.equal(new Set(scenes.map((s) => s.prompt)).size, scenes.length);
  for (const scene of scenes) {
    assert.ok(scene.prompt.trim());
    assert.equal(scene.layers.length, 3);
    for (const layer of scene.layers) {
      const bytes = readFileSync(
        new URL("../public/inspiration/" + layer + ".webp", import.meta.url),
      );
      assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
    }
  }
});

test("the model menu preserves the complete allowlist and separates editors", () => {
  assert.equal(modelChoices.length, 6);
  assert.deepEqual(
    new Set(modelChoices.map((c) => c.detail)),
    new Set(Object.values(MODEL_IDS)),
  );
  for (const option of modelChoices) {
    assert.ok(isModelKind(option.key));
    assert.equal(
      option.group,
      isEditingModel(option.key) ? "Image editing" : "Text to image",
    );
  }
});
test("the mode picker respects the busy lock and never infers an unknown saved mode", () => {
  const html = renderToStaticMarkup(
    createElement(Picker, {
      label: "Generation mode",
      disabled: true,
      value: "",
      onChoose: () => assert.fail("no automatic mode change"),
    }),
  );
  assert.match(html, /disabled=""/);
  assert.match(html, /Choose mode/);
  assert.doesNotMatch(html, /Creative agent|Direct model/);
});
