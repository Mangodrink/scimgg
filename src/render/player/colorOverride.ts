/**
 * A model's colour override, as the client draws a glow or flash on an actor: packed-HSL hue (0–63), saturation (0–7)
 * and lightness (0–127) to blend each face colour toward, and how far, out of 128. A channel of -1 is left alone.
 * The recorder logs the same four values as an actor's `tint`.
 */
export type ColorOverride = readonly [hue: number, saturation: number, lightness: number, amount: number];

const blend = (value: number, target: number, amount: number): number =>
  target < 0 ? value : value + (((target - value) * amount) >> 7);

/**
 * `hsl` (packed 6-bit hue, 3-bit saturation, 7-bit lightness per vertex) blended toward `override`. Negative entries
 * (no colour) and textured vertices (`textureIds` above 0, whose colour is only their shading) are kept.
 */
export function applyColorOverride(
  hsl: Float32Array,
  [hue, saturation, lightness, amount]: ColorOverride,
  textureIds?: Float32Array,
): Float32Array {
  const result = new Float32Array(hsl.length);
  for (let i = 0; i < hsl.length; i++) {
    const packed = hsl[i];
    if (packed < 0 || (textureIds !== undefined && textureIds[i] > 0)) {
      result[i] = packed;
      continue;
    }
    const h = blend((packed >> 10) & 63, hue, amount);
    const s = blend((packed >> 7) & 7, saturation, amount);
    const l = blend(packed & 127, lightness, amount);
    result[i] = (h << 10) | (s << 7) | l;
  }
  return result;
}
