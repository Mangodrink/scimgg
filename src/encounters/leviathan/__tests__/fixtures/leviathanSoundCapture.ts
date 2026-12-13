// Server-sent sounds in the two Awakened packet logs (P1, a full kill, and P2) and the normal-mode one (N, leviathan-normal-packet-data-1.txt), recorded as `synth_sound` (bare) and `sound_area` (positioned, with a range) packets, checked against the 76 community recordings of 2026-11-25 to 2026-12-01 (`sound` and `area_sound` events). The logs are private and stay out of the repository; the counts are P1's unless another source is named.

/**
 * Each server sound's shape: `synth` is a bare `synth_sound`, `area` a `sound_area` with that range in tiles. Delays are client cycles. 1678 also loops 5 times, which the sim does not model. Every record agrees except 7031's range: 15 in P1 (86 of 86, the oldest log), 10 in P2 (13 of 13) and the recordings (3,236 of 3,236), so 10.
 */
export const LEVIATHAN_SERVER_SOUND_SHAPES = {
  1678: { kind: 'synth', delayCycles: 0 },
  3308: { kind: 'area', range: 5, delayCycles: 0 },
  7023: { kind: 'synth', delayCycles: 0 },
  7025: { kind: 'synth', delayCycles: 0 },
  7026: { kind: 'synth', delayCycles: 0 },
  7028: { kind: 'synth', delayCycles: 2 },
  7030: { kind: 'synth', delayCycles: 0 },
  7031: { kind: 'area', range: 10, delayCycles: 0 },
  7032: { kind: 'synth', delayCycles: 9 },
  7034: { kind: 'area', range: 15, delayCycles: 9 },
  7035: { kind: 'area', range: 5, delayCycles: 0 },
  7037: { kind: 'synth', delayCycles: 0 },
  7039: { kind: 'area', range: 3, delayCycles: 0 },
  7040: { kind: 'synth', delayCycles: 0 },
  7041: { kind: 'synth', delayCycles: 0 },
  7043: { kind: 'synth', delayCycles: 5 },
  7044: { kind: 'synth', delayCycles: 17 },
  7045: { kind: 'synth', delayCycles: 0 },
  7050: { kind: 'synth', delayCycles: 4 },
  7051: { kind: 'synth', delayCycles: 41 },
  7486: { kind: 'synth', delayCycles: 10 },
} as const;

export type LeviathanServerSoundId = keyof typeof LEVIATHAN_SERVER_SOUND_SHAPES;
