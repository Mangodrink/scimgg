import { packHsl } from '../../../rs/util/ColorUtil';

export function unpackHsl(packed: number): { h: number; s: number; l: number } {
  return {
    h: ((packed >> 10) & 0x3f) * 4,
    s: ((packed >> 7) & 0x07) * 32,
    l: (packed & 0x7f) * 2,
  };
}

export function jitterLuminance(packed: number, amount: number): number {
  const { h, s, l } = unpackHsl(packed);
  return packHsl(h, s, Math.max(0, Math.min(255, l + amount)));
}
