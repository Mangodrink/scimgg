import { toElementClientPoint } from '../../util/viewportBounds';

/**
 * Where a world point (tile units, `+X` east and `+Y` north; a tile's center is `tile + 0.5`) is on
 * screen now, in CSS client pixels, through the mounted world view's own projection, camera and
 * canvas rect: null when it is off the canvas or behind the camera. Re-read on every call, so camera
 * moves, resizes and layout changes are always honored. Drawn nothing, dispatches nothing.
 */
export type WorldToClient = (worldX: number, worldY: number) => { readonly x: number; readonly y: number } | null;

/**
 * The client point of a canvas-local point (the CSS layout pixels a click is picked in, before any
 * transform of an ancestor), or null when there is none or it lies off the canvas. The inverse of the
 * views' `toElementLocalPoint` picking, so a point resolves where a click on it would land.
 */
export function canvasPointToClient(
  canvas: HTMLElement,
  local: { readonly x: number; readonly y: number } | null,
): { readonly x: number; readonly y: number } | null {
  if (local === null || !Number.isFinite(local.x) || !Number.isFinite(local.y)) return null;
  if (local.x < 0 || local.y < 0 || local.x > canvas.offsetWidth || local.y > canvas.offsetHeight) return null;
  const { clientX, clientY } = toElementClientPoint(canvas, local.x, local.y);
  return { x: clientX, y: clientY };
}
