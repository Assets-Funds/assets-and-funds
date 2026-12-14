/** Side, in pixels, of the stored profile picture. */
export const AVATAR_SIDE = 256;

/**
 * Largest centred square of an image.
 *
 * @param width - Image width in pixels.
 * @param height - Image height in pixels.
 * @returns Top-left corner and side of the square to crop.
 */
export function squareCrop(
  width: number,
  height: number,
): { x: number; y: number; side: number } {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

/** Up to two initials of a name, for when there is no picture. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Crops an image file to a square and shrinks it to a small JPEG data URL, so it fits in the
 * `image` column of the user without a file store.
 *
 * @param file - Image chosen by the user.
 * @returns The JPEG as a data URL.
 */
export async function toAvatarDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const { x, y, side } = squareCrop(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIDE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas unavailable");
  context.drawImage(bitmap, x, y, side, side, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
