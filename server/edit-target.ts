type EditReference = { mime: string };

export function validEditTarget(
  references: readonly EditReference[],
  index: number | undefined,
) {
  return (
    index === undefined ||
    (Number.isSafeInteger(index) &&
      index >= 0 &&
      references[index]?.mime.startsWith("image/") === true)
  );
}

// Both integrations accept ordered inputs and a text instruction. Frame's
// index is consumed here and is never sent as an undocumented provider field.
export function prepareEditInput<T extends EditReference>(
  prompt: string,
  references: readonly T[],
  index: number | undefined,
): { prompt: string; references: readonly T[] } {
  if (index === undefined) return { prompt, references };
  const target = references[index];
  if (!target?.mime.startsWith("image/"))
    throw new Error("The edit target must be an attached image.");
  const instruction =
    "Edit the first attached image as the base image." +
    (references.length > 1
      ? " Use all other attachments only as supporting references."
      : "");
  return {
    prompt: instruction + "\n\nEdit brief:\n" + prompt,
    references: [
      target,
      ...references.slice(0, index),
      ...references.slice(index + 1),
    ],
  };
}
