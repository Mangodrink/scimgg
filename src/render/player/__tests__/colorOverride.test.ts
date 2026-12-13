import { describe, expect, it } from 'vitest';
import { applyColorOverride } from '../colorOverride';

const pack = (h: number, s: number, l: number) => (h << 10) | (s << 7) | l;
const unpack = (v: number) => [(v >> 10) & 63, (v >> 7) & 7, v & 127];

describe('applyColorOverride', () => {
  it('blends each channel toward the override by amount / 128', () => {
    const [out] = applyColorOverride(Float32Array.of(pack(41, 2, 20)), [9, 7, 70, 64]);
    expect(unpack(out)).toEqual([25, 4, 45]);
  });

  it('reaches the override at 128 and leaves the colour at 0', () => {
    const source = Float32Array.of(pack(41, 2, 20));
    expect(unpack(applyColorOverride(source, [9, 7, 70, 128])[0])).toEqual([9, 7, 70]);
    expect(applyColorOverride(source, [9, 7, 70, 0])[0]).toBe(source[0]);
  });

  it('keeps a channel whose override is -1, uncoloured entries and textured vertices', () => {
    const [out] = applyColorOverride(Float32Array.of(pack(41, 2, 20)), [-1, -1, 84, 64]);
    expect(unpack(out)).toEqual([41, 2, 52]);
    const kept = applyColorOverride(Float32Array.of(-1, pack(41, 2, 20)), [9, 7, 70, 128], Float32Array.of(0, 3));
    expect(Array.from(kept)).toEqual([-1, pack(41, 2, 20)]);
  });
});
