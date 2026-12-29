import { mediaIssue } from "./recovery";
import { zipImages, type ZipImage } from "./campaign-zip";
import type { ResolvedSelect } from "./approved-selects";

// Direct, credential-free file downloads. The server CSP uses the same host policy.
const maxArchiveBytes = 80 * 1024 * 1024;
const extensions = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function campaignExportIssue(item: ResolvedSelect) {
  if (!item.artwork) return "Artwork is missing from this browser’s history.";
  const file = item.artwork.file;
  const issue = mediaIssue(file);
  if (issue) return "The image link is expired or unavailable.";
  if (!extensions.has(file.mime_type))
    return "This image format cannot be exported.";
  const url = new URL(file.url);
  if (
    url.username ||
    url.password ||
    url.port ||
    (url.hostname !== "fal.media" && !url.hostname.endsWith(".fal.media"))
  ) {
    return "This image host does not support ZIP export.";
  }
}

function matchesFormat(bytes: Uint8Array, extension: string) {
  const prefix = (...values: number[]) =>
    values.every((value, index) => bytes[index] === value);
  if (extension === "jpg") return prefix(0xff, 0xd8, 0xff);
  if (extension === "png")
    return prefix(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  return (
    prefix(0x52, 0x49, 0x46, 0x46) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

async function readImage(response: Response, budget: number) {
  if (!response.ok || !response.body)
    throw new Error("The image could not be downloaded.");
  if (Number(response.headers.get("content-length")) > budget) {
    await response.body.cancel().catch(() => {});
    throw new Error("The set exceeds the 80 MB export limit.");
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > budget)
        throw new Error("The set exceeds the 80 MB export limit.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export async function exportCampaign(
  items: ResolvedSelect[],
  options: {
    signal?: AbortSignal;
    fetchImage?: typeof fetch;
    onProgress?: (downloaded: number, total: number) => void;
  } = {},
) {
  if (!items.length) throw new Error("Approve at least one image first.");
  // Validate the entire set before fetching anything. A successful export
  // always contains every approved select.
  for (const item of items) {
    const issue = campaignExportIssue(item);
    if (issue) throw new Error(item.select.name + ": " + issue);
  }
  const images: ZipImage[] = [];
  let remaining = maxArchiveBytes;
  for (const item of items) {
    options.signal?.throwIfAborted();
    const { file, request, number } = item.artwork!;
    let response;
    try {
      response = await (options.fetchImage ?? fetch)(file.url, {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: options.signal,
      });
    } catch {
      options.signal?.throwIfAborted();
      throw new Error(
        item.select.name +
          ": the image host did not allow this download. Try opening the image individually.",
      );
    }
    const bytes = await readImage(response, remaining);
    const extension = extensions.get(file.mime_type)!;
    if (!matchesFormat(bytes, extension))
      throw new Error(
        item.select.name +
          ": the downloaded file did not match the image format.",
      );
    remaining -= bytes.length;
    const position = String(images.length + 1).padStart(2, "0");
    images.push({
      filename:
        position + "-request-" + request + "-image-" + number + "." + extension,
      bytes,
    });
    options.onProgress?.(images.length, items.length);
  }
  return zipImages(images);
}
