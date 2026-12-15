// Mesh builders take these peaks so the default draw reuses their native buffers.
export const AMBIENT_HAZE_ALPHA = 0.2;
export const STATUE_BEAMS_ALPHA = 0.15;
export const DEBRIS_ALPHA = 0.35;

export const LOBBY_EFFECT_TOGGLES = [
  { key: 'nebula', label: 'Nebula Clouds', defaultAlpha: 0.14 },
  { key: 'farStars', label: 'Far Stars', defaultAlpha: 1 },
  { key: 'midStars', label: 'Mid Stars', defaultAlpha: 0.9 },
  { key: 'closeStars', label: 'Close Stars', defaultAlpha: 0.7 },
  { key: 'shootingStars', label: 'Shooting Stars', defaultAlpha: 1 },
  { key: 'ambientHaze', label: 'Ambient Haze (atmosphere)', defaultAlpha: AMBIENT_HAZE_ALPHA },
  { key: 'arenaFloorTiles', label: 'Floor Tiles', defaultAlpha: 0.03 },
  { key: 'statueBeams', label: 'Statue Beams', defaultAlpha: STATUE_BEAMS_ALPHA },
  { key: 'plazaDust', label: 'Plaza Dust', defaultAlpha: 0.89 },
  { key: 'debris', label: 'Debris Chunks', defaultAlpha: DEBRIS_ALPHA },
  { key: 'fallenColumns', label: 'Fallen Columns', defaultAlpha: 0.16 },
];

export function getLobbyEffectDefaults(): Record<string, number> {
  return Object.fromEntries(LOBBY_EFFECT_TOGGLES.map(({ key, defaultAlpha }) => [key, defaultAlpha]));
}
