export type PixelRect = { x: number; y: number; width: number; height: number };

/** Copy only the selected pixels and replace redactions with opaque black. */
export function reviewPixels(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  crop: PixelRect,
  redactions: readonly PixelRect[],
): Uint8ClampedArray {
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 8192 ||
    height > 8192 ||
    width * height > 32_000_000 ||
    source.length !== width * height * 4 ||
    redactions.length > 100 ||
    !validRect(crop, width, height) ||
    !redactions.every((rect) => validRect(rect, width, height))
  )
    throw new Error('INVALID_REVIEW');
  const result = new Uint8ClampedArray(crop.width * crop.height * 4);
  for (let row = 0; row < crop.height; row++) {
    const offset = ((crop.y + row) * width + crop.x) * 4;
    result.set(
      source.subarray(offset, offset + crop.width * 4),
      row * crop.width * 4,
    );
  }
  for (const rect of redactions) {
    const left = Math.max(rect.x, crop.x) - crop.x;
    const top = Math.max(rect.y, crop.y) - crop.y;
    const right = Math.min(rect.x + rect.width, crop.x + crop.width) - crop.x;
    const bottom =
      Math.min(rect.y + rect.height, crop.y + crop.height) - crop.y;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const offset = (y * crop.width + x) * 4;
        result[offset] = 0;
        result[offset + 1] = 0;
        result[offset + 2] = 0;
        result[offset + 3] = 255;
      }
    }
  }
  return result;
}

function validRect(rect: PixelRect, width: number, height: number): boolean {
  return (
    [rect.x, rect.y, rect.width, rect.height].every(Number.isSafeInteger) &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.width > 0 &&
    rect.height > 0 &&
    rect.x + rect.width <= width &&
    rect.y + rect.height <= height
  );
}
