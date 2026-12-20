import { describe, it, expect } from 'vitest';
import { blobAlpha, makeBlobPixels, shadowFootprint } from './blobShadow.js';

describe('blob shadow (M6-08)', () => {
  it('is darkest at the centre, fades monotonically, and is gone at the rim', () => {
    expect(blobAlpha(0)).toBe(1);
    expect(blobAlpha(1)).toBe(0);
    expect(blobAlpha(1.5)).toBe(0);
    let prev = 1.01;
    for (let r = 0; r <= 1; r += 0.05) {
      const a = blobAlpha(r);
      expect(a).toBeLessThanOrEqual(prev);
      prev = a;
    }
  });

  it('texture is black, centred, symmetric, and transparent at the corners', () => {
    const size = 32;
    const px = makeBlobPixels(size);
    const at = (x, y) => px[(y * size + x) * 4 + 3];
    expect(px[0]).toBe(0); // red channel: black shadow
    expect(at(size / 2, size / 2)).toBeGreaterThan(240);
    expect(at(0, 0)).toBe(0);
    expect(at(size - 1, size - 1)).toBe(0);
    expect(at(4, 16)).toBe(at(size - 1 - 4, 16)); // mirror symmetry
    expect(at(16, 4)).toBe(at(16, size - 1 - 4));
  });

  it('is larger than the car, longer for tall vehicles, and shifted away from the sun', () => {
    const car = shadowFootprint({ x: 10, z: -5, width: 1.9, length: 4.6, height: 1.5 });
    const truck = shadowFootprint({ x: 10, z: -5, width: 2.5, length: 9, height: 2.8 });
    expect(car.sx).toBeGreaterThan(1.9);
    expect(car.sz).toBeGreaterThan(4.6);
    // The sun is toward +x,+z, so the shadow shifts toward -x,-z.
    expect(car.x).toBeLessThan(10);
    expect(car.z).toBeLessThan(-5);
    expect(10 - truck.x).toBeGreaterThan(10 - car.x); // taller: bigger offset
  });
});
