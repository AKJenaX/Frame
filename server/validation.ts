import { validEditTarget } from "./edit-target.js";
import { z } from "zod";
export class InputError extends Error {
  constructor(
    public status: 400 | 413,
    message: string,
  ) {
    super(message);
  }
}
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const uploadCommand = z.object({
  name: z.string().min(1).max(200),
  mime: z.enum([
    "image/jpeg",
    "image/png",
    "image/webp",
    "video/mp4",
    "video/webm",
  ]),
  data: z.string(),
});
export function decodeUpload(data: string, mime: string): Buffer<ArrayBuffer> {
  if (data.length > 4 * Math.ceil(MAX_UPLOAD_BYTES / 3))
    throw new InputError(413, "Reference files must be 10 MB or smaller.");
  if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data))
    throw new InputError(
      400,
      "The reference contains empty or malformed base64 data.",
    );
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_UPLOAD_BYTES)
    throw new InputError(413, "Reference files must be 10 MB or smaller.");
  if (!bytes.length || bytes.toString("base64") !== data)
    throw new InputError(
      400,
      "The reference contains empty or malformed base64 data.",
    );
  const starts = (hex: string) =>
    bytes.subarray(0, hex.length / 2).equals(Buffer.from(hex, "hex"));
  const text = (start: number, end: number) =>
    bytes.toString("ascii", start, end);
  const matches =
    mime === "image/png"
      ? bytes.length >= 24 &&
        starts("89504e470d0a1a0a") &&
        text(12, 16) === "IHDR"
      : mime === "image/jpeg"
        ? bytes.length >= 4 && starts("ffd8ff")
        : mime === "image/webp"
          ? bytes.length >= 16 &&
            text(0, 4) === "RIFF" &&
            text(8, 12) === "WEBP" &&
            ["VP8 ", "VP8L", "VP8X"].includes(text(12, 16))
          : mime === "video/mp4"
            ? bytes.length >= 16 &&
              bytes.readUInt32BE(0) >= 16 &&
              bytes.readUInt32BE(0) <= bytes.length &&
              text(4, 8) === "ftyp" &&
              /^(isom|iso[2-9]|mp4[12]|avc1|M4V |M4VH|MSNV|dash|cmfc|cmfs)$/.test(
                text(8, 12),
              )
            : mime === "video/webm"
              ? bytes.length >= 8 &&
                starts("1a45dfa3") &&
                bytes.subarray(0, 4096).includes(Buffer.from("webm"))
              : false;
  if (!matches)
    throw new InputError(
      400,
      "The file signature does not match its declared media type. Choose a valid JPEG, PNG, WebP, MP4, or WebM file.",
    );
  return bytes;
}
export const reference = z.object({
  url: z
    .url()
    .refine((v) => v.startsWith("https://"), "Use a public HTTPS media URL."),
  mime: z.enum([
    "image/jpeg",
    "image/png",
    "image/webp",
    "video/mp4",
    "video/webm",
  ]),
});
export const command = z
  .object({
    prompt: z.string().trim().min(1).max(8000),
    previousId: z.string().max(200).optional(),
    references: z.array(reference).max(4).default([]),
    key: z.uuid(),
    editTargetIndex: z.number().int().nonnegative().optional(),
  })
  .refine(
    ({ references, editTargetIndex }) =>
      validEditTarget(references, editTargetIndex),
    {
      path: ["editTargetIndex"],
      message: "The edit target must be an attached image.",
    },
  );
export function safeUrl(value: string) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
export const answerCommand = z.object({
  key: z.uuid(),
  input_request_id: z.string().min(1).max(200),
  answer: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("approval"),
      decision: z.enum(["approve", "reject"]),
    }),
    z.object({
      kind: z.literal("answers"),
      answers: z
        .array(
          z
            .object({
              question_id: z.string().min(1).max(200),
              selected_option_ids: z.array(z.string().min(1).max(200)).max(20),
              text: z.string().max(2000).optional(),
            })
            .refine(
              (a) => a.selected_option_ids.length > 0 || !!a.text?.trim(),
              "Each question needs an answer.",
            ),
        )
        .min(1)
        .max(20),
    }),
  ]),
});
