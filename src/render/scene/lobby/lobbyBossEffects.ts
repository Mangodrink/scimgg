import { LOBBY_BOSS_NPCS, type LobbyBossNpcDefinition } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { STATUE_BEAMS_ALPHA } from '../lobbyEffectConfig';
import { getLobbyBossCenter, LOBBY_DISPLAY_SIZE } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

type Station = Pick<LobbyBossNpcDefinition, 'facingAngle' | 'beamFocusForward' | 'displaySize'> & {
  x: number;
  y: number;
};

/** Contact belongs at the snapped center even when the model's face is forward of it. */
export function getStatueLights(
  stations: readonly Station[] = LOBBY_BOSS_NPCS.map((boss, i) => ({ ...boss, ...getLobbyBossCenter(i) })),
) {
  const lights = stations.map(({ x, y, facingAngle, beamFocusForward = 0, displaySize = LOBBY_DISPLAY_SIZE }) => {
    const angle = (facingAngle / 2048) * 2 * Math.PI;
    const focus = { x: x - Math.sin(angle) * beamFocusForward, y: y - Math.cos(angle) * beamFocusForward };
    return { x, y, focus, displaySize };
  });
  return lights.map((light) => {
    // With the soft chord falloff, the half-bright core is about one radius wide.
    // Leave a little dark space before the nearest optical midpoint.
    let radius = light.displaySize;
    for (const other of lights) {
      if (other === light) continue;
      const gap = Math.hypot(other.focus.x - light.focus.x, other.focus.y - light.focus.y);
      radius = Math.min(radius, gap / 2);
    }
    return { ...light, radius: radius * 0.96 };
  });
}

export const STATUE_LIGHTS = getStatueLights();

const crimson = packHsl(0, 144, 112);
const ember = packHsl(0, 80, 168);
const shade = packHsl(252, 128, 56);
const focusHeight = 1.1;
export const STATUE_LIGHT_TOP = 8;

// Keep the warm core behind the body. The shaft dissolves above the
// shoulders, with just a trace of reflected light below the glass.
const bands = [
  [-5.6, 0, shade],
  [-1.6, 0.22, crimson],
  [0, 0.42, crimson],
  [focusHeight, 1, ember],
  [2.4, 0.78, ember],
  [3.8, 0.4, crimson],
  [6, 0.12, shade],
  [STATUE_LIGHT_TOP, 0, shade],
] as const;

type StatueLight = ReturnType<typeof getStatueLights>[number];

// Use the same cross-section for a mote at its actual height and for the mesh.
export function lightAtHeight({ focus, radius }: Pick<StatueLight, 'focus' | 'radius'>, height: number) {
  // Lean through the optical focus and mirror the angle below the glass.
  // Equal offsets at each height preserve the spacing between neighbors.
  const shift = (Math.abs(height) - focusHeight) * 0.19;
  // Keep a broad, open end as the light fades out.
  const width = height < 0 ? 1 + height * 0.08 : 1 - 0.03 * Math.max(0, height - focusHeight);
  return { x: focus.x - shift, y: focus.y, radius: radius * width };
}

export function buildStatueBeams(baseZ: number, lights = STATUE_LIGHTS) {
  const mesh = createLobbyMeshBuilder();
  const sides = 32;
  for (const light of lights) {
    const first = mesh.vIdx();
    for (const [height, weight, color] of bands) {
      const alpha = weight * STATUE_BEAMS_ALPHA;
      const { x, y, radius } = lightAtHeight(light, height);
      const ring = mesh.vIdx();
      for (let s = 0; s < sides; s++) {
        const angle = (s * 2 * Math.PI) / sides;
        const nx = Math.cos(angle);
        const ny = Math.sin(angle);
        mesh.addVertex(x + nx * radius, y + ny * radius, baseZ + height, nx, ny, 0, color, alpha);
        if (ring === first) continue;
        const a = ring + s;
        const b = ring + ((s + 1) % sides);
        mesh.indices.push(a - sides, b - sides, b, a - sides, b, a);
      }
    }
  }
  const beam = mesh.toCommand('lobby-statue-beams', 7, {
    depth: 'read',
    blend: 'normal',
    shaderId: 'scene-effects',
    uniforms: { u_animParams: [11, 0, 0, 0] },
  });
  // Draw only the far wall so the models keep their native colors.
  beam.cullFace = 'front';
  return beam;
}
