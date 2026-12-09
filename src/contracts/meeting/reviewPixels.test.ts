import { expect, it } from 'vitest';
import { reviewPixels } from './reviewPixels';

it('copies only cropped pixels and replaces even translucent redactions with opaque black', () => {
  const source = new Uint8ClampedArray([
    1, 2, 3, 4, 10, 11, 12, 13, 20, 21, 22, 23, 4, 5, 6, 7, 30, 31, 32, 33, 40,
    41, 42, 43,
  ]);
  const result = reviewPixels(
    source,
    3,
    2,
    { x: 1, y: 0, width: 2, height: 2 },
    [{ x: 0, y: 1, width: 2, height: 1 }],
  );
  expect([...result]).toEqual([
    10, 11, 12, 13, 20, 21, 22, 23, 0, 0, 0, 255, 40, 41, 42, 43,
  ]);
  expect([...source.slice(12, 16)]).toEqual([4, 5, 6, 7]);
});

it('rejects invalid dimensions and rectangles rather than returning unredacted pixels', () => {
  const pixels = new Uint8ClampedArray(16);
  const crop = { x: 0, y: 0, width: 2, height: 2 };
  expect(() =>
    reviewPixels(pixels, 2, 2, crop, [{ x: 1, y: 1, width: 2, height: 1 }]),
  ).toThrow('INVALID_REVIEW');
  expect(() => reviewPixels(pixels, 2, 2, { ...crop, x: 0.5 }, [])).toThrow(
    'INVALID_REVIEW',
  );
  expect(() => reviewPixels(pixels, 8192, 8192, crop, [])).toThrow(
    'INVALID_REVIEW',
  );
});
