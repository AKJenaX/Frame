import type { Reference } from "./types";
import { mediaIssue } from "./recovery";

export const REFERENCE_LIMIT = 4;
export function supportedReferenceMime(
  mime: string,
): mime is Reference["mime"] {
  return [
    "image/jpeg",
    "image/png",
    "image/webp",
    "video/mp4",
    "video/webm",
  ].includes(mime);
}

export function referenceLabel(reference: Reference): string {
  if (reference.name?.trim()) return reference.name;
  try {
    const url = new URL(reference.url);
    if (url.protocol !== "https:") return "Media reference";
    const tail = url.pathname.split("/").filter(Boolean).at(-1);
    // Do not display signed query parameters or URL credentials as labels.
    return tail
      ? `${url.hostname} / ${decodeURIComponent(tail)}`
      : url.hostname;
  } catch {
    return "Media reference";
  }
}

export function referenceSource(reference: Reference) {
  const request = reference.sourceRequest;
  if (
    reference.source === "generated" &&
    typeof request === "number" &&
    Number.isSafeInteger(request) &&
    request > 0
  )
    return "Result from request " + request;
  return reference.source === "upload"
    ? "Uploaded reference"
    : reference.source === "generated"
      ? "Generated reference"
      : reference.source === "url"
        ? "URL reference"
        : "Media reference";
}

export function referencePreviewIssue(reference: Reference, failed = false) {
  return (
    referenceIssue(reference) ||
    (failed
      ? "The preview could not load. Check the source or remove this reference."
      : undefined)
  );
}

export function referenceIssue(reference: Reference, now = Date.now()) {
  if (reference.transfer === "unavailable")
    return "The preview could not load. Remove this reference or refresh its source.";
  if (reference.transfer) return "Wait for the reference upload to finish.";
  if (!supportedReferenceMime(reference.mime))
    return "Use a JPEG, PNG, WebP, MP4, or WebM reference.";
  const issue = mediaIssue(reference, now);
  if (issue) return issue;
  const link = new URL(reference.url);
  if (link.username || link.password)
    return "Use a public HTTPS URL without credentials.";
  if (
    reference.url_expires_at &&
    !Number.isFinite(Date.parse(reference.url_expires_at))
  )
    return "Invalid expiry information. Refresh the source.";
}

export function addReference(
  current: Reference[],
  reference: Reference,
  now = Date.now(),
): Reference[] {
  if (current.length >= REFERENCE_LIMIT)
    throw new Error(
      "Use up to 4 references per request. Remove one before adding another.",
    );
  const issue = referenceIssue(reference, now);
  if (issue) throw new Error(issue);
  if (current.some((item) => item.url === reference.url))
    throw new Error("This reference is already attached.");
  return [
    ...current,
    reference.localId
      ? reference
      : { ...reference, localId: crypto.randomUUID() },
  ];
}

export function removeReference(current: Reference[], index: number) {
  return current.filter((_, i) => i !== index);
}

export function generatedReference(
  file: { url: string; mime_type: string; url_expires_at?: string | null },
  name: string,
  sourceRequest?: number,
): Reference {
  if (!supportedReferenceMime(file.mime_type))
    throw new Error("This generated format cannot be used as a reference.");
  const issue = mediaIssue(file);
  if (issue) throw new Error(issue);
  return {
    url: file.url,
    mime: file.mime_type,
    name,
    source: "generated",
    sourceRequest,
    url_expires_at: file.url_expires_at,
  };
}

export function refinementTargetIndex(
  references: readonly Reference[],
  targetUrl?: string,
) {
  if (!targetUrl) return undefined;
  const index = references.findIndex(
    (ref) =>
      ref.url === targetUrl &&
      ref.source === "generated" &&
      ref.mime.startsWith("image/"),
  );
  return index >= 0 ? index : undefined;
}

// Only new submissions use this projection. Frozen retry bodies stay untouched.
export function referenceInputs(references: Reference[]) {
  return references.map(({ url, mime }) => ({ url, mime }));
}

export function referencesBlocked(refs: Reference[], ready: Reference[]) {
  return (
    refs.length > REFERENCE_LIMIT ||
    refs.some(
      (ref) =>
        referenceIssue(ref) ||
        (ref.source === "upload" && !ready.includes(ref)),
    )
  );
}

export function editReady(references: Reference[], readyImages: Reference[]) {
  const images = references.filter((ref) => ref.mime.startsWith("image/"));
  return (
    images.length > 0 &&
    images.every((ref) => readyImages.includes(ref)) &&
    references.every((ref) => !referenceIssue(ref))
  );
}
