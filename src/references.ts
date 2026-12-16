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
    mediaIssue(reference) ||
    (failed
      ? "The preview could not load. Check the source or remove this reference."
      : undefined)
  );
}

export function referenceIssue(reference: Reference, now = Date.now()) {
  if (!supportedReferenceMime(reference.mime))
    return "Use a JPEG, PNG, WebP, MP4, or WebM reference.";
  return mediaIssue(reference, now);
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
  return [...current, reference];
}

export function removeReference(current: Reference[], index: number) {
  return current.filter((_, i) => i !== index);
}

export function generatedReference(
  file: { url: string; mime_type: string; url_expires_at?: string | null },
  name: string,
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
    url_expires_at: file.url_expires_at,
  };
}

// Only new submissions use this projection. Frozen retry bodies stay untouched.
export function referenceInputs(references: Reference[]) {
  return references.map(({ url, mime }) => ({ url, mime }));
}

export function editReady(references: Reference[], readyImages: Reference[]) {
  const images = references.filter((ref) => ref.mime.startsWith("image/"));
  return (
    images.length > 0 &&
    images.every((ref) => readyImages.includes(ref)) &&
    references.every((ref) => !referenceIssue(ref))
  );
}
