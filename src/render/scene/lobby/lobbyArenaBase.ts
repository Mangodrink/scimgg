import { LOBBY_FLOOR_RADIUS } from '../../../encounters/lobby/metadata';
import { packHsl } from '../../../rs/util/ColorUtil';
import { ARENA_CENTER_X, ARENA_CENTER_Y, type EmbeddedMeshCommand, hash } from './lobbyConstants';
import { createLobbyMeshBuilder } from './lobbyMeshBuilder';

type Mesh = ReturnType<typeof createLobbyMeshBuilder>;

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

// Let one corner of the pane catch the sky. The adjoining faces
// overlap at a grazing angle, so the edges need no drawn grid.
function addGlassBlock(mesh: Mesh, dx: number, dy: number, z: number): void {
  const x = ARENA_CENTER_X + dx;
  const y = ARENA_CENTER_Y + dy;
  const seed = hash(dx, dy + LOBBY_FLOOR_RADIUS);
  const litSide = seed & 1 ? 1 : -1;
  const litEnd = seed & 2 ? 1 : -1;
  const side = packHsl(252, 64, 10);
  const edge = packHsl(252, 96, 12 + (seed % 20));
  const glint = packHsl(0, 96, 42 + (seed % 54));
  const top = packHsl(0, 96, 20 + (seed % 50));
  const alpha = 0.03 * Math.min(1, (LOBBY_FLOOR_RADIUS + 0.5 - Math.hypot(dx, dy)) / 4);
  const walls = mesh.vIdx();
  for (const [i, [u, v]] of corners.entries()) {
    const corner = u === litSide && v === litEnd ? glint : edge;
    const a = mesh.addVertex(x + u * 0.5, y + v * 0.5, z - 0.02, 0, 0, 1, corner, alpha);
    mesh.addVertex(x + u * 0.5, y + v * 0.5, z - 0.64, 0, 0, 1, side, alpha * 0.28);
    const b = walls + 2 * ((i + 1) % corners.length);
    mesh.indices.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const face = mesh.vIdx();
  for (const [u, v] of corners) {
    mesh.addVertex(x + u * 0.48, y + v * 0.48, z, 0, 0, 1, u === litSide && v === litEnd ? top : edge, alpha);
  }
  mesh.indices.push(face, face + 1, face + 2, face, face + 2, face + 3);
}

export function buildArenaFloor(baseZ: number): EmbeddedMeshCommand {
  const mesh = createLobbyMeshBuilder();
  for (let dx = -LOBBY_FLOOR_RADIUS; dx <= LOBBY_FLOOR_RADIUS; dx++) {
    for (let dy = -LOBBY_FLOOR_RADIUS; dy <= LOBBY_FLOOR_RADIUS; dy++) {
      if (dx * dx + dy * dy > LOBBY_FLOOR_RADIUS ** 2) continue;
      addGlassBlock(mesh, dx, dy, baseZ);
    }
  }
  return mesh.toCommand('lobby-arena-floor-tiles', 0, { depth: 'read', blend: 'normal' });
}
