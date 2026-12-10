import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { getPlayerBlockAnimations, PLAYER_EAT_SEQ_ID } from '../../../data/weaponAnimations';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { PrayerType, type SimulationState } from '../../../types/simulation';
import { getReplayPresentation } from '../../core/replayPresentation';
import { playerAttackSequenceIds } from '../../core/replayPrimaryCues';
import { type GhostFrame, ghostAnimationCues } from '../ghostActorInput';
import { ghostClickCrosses, ghostFrameIndexAt, ghostPrimaryCues, sampleGhostPose } from '../ghostSampling';

function frame(tick: number, overrides: Partial<GhostFrame> = {}): GhostFrame {
  return {
    tick,
    previousTile: [10, 10],
    tile: [10, 10],
    path: [],
    facing: 0,
    running: false,
    attackTarget: null,
    equipment: {},
    overheadPrayer: null,
    cues: [],
    clicks: [],
    ...overrides,
  };
}

/** The replay presentation's own fixture: a two-step run north-east, then north. */
const RUN: Partial<GhostFrame> = {
  previousTile: [10, 10],
  tile: [11, 11],
  path: [
    [11, 10],
    [11, 11],
  ],
  facing: 1024,
  running: true,
};

describe('ghost pose sampling', () => {
  it.each([
    [0.25, [10.5, 10], 1536],
    [0.75, [11, 10.5], 1024],
    [1, [11, 11], 1024],
  ])('%s through tick 50 draws the frame exactly as replay draws the player', (progress, position, facing) => {
    const ghost = sampleGhostPose([frame(50, RUN)], 50, progress);
    const state: SimulationState = {
      ...new SimulationEngine({ encounter: new LobbyEncounter() }).getState(),
      currentTick: 50,
      playerPreviousPosition: [10, 10],
      playerPosition: [11, 11],
      playerMovementPath: [
        [11, 10],
        [11, 11],
      ],
      playerFacingAngle: 1024,
      playerIsRunning: true,
    };
    const replay = getReplayPresentation({ history: [{ state, events: [] }], playheadMs: progress * 600 } as never, {
      state,
      events: [],
      frameIndex: 0,
    });

    expect(ghost?.visual.position).toEqual(position);
    expect(ghost?.visual.facingAngle).toBe(facing);
    expect(ghost?.visual).toEqual(replay.playerVisual);
  });

  it('runs while moving and stands once the step completes', () => {
    expect(sampleGhostPose([frame(50, RUN)], 50, 0.5)?.visual).toMatchObject({ isRunning: true, simIsMoving: true });
    expect(sampleGhostPose([frame(50, RUN)], 51, 0.5)?.visual).toMatchObject({ isRunning: false, simIsMoving: false });
  });

  it('faces its recorded facing over the step direction while it holds an attack target', () => {
    const attacking = sampleGhostPose([frame(50, { ...RUN, attackTarget: 'boss', facing: 512 })], 50, 0.25);
    expect(attacking?.visual.position).toEqual([10.5, 10]);
    expect(attacking?.visual.facingAngle).toBe(512);
  });

  it('holds the frame before a gap or past the end, finished, and has nothing before the first frame', () => {
    const frames = [frame(10, RUN), frame(14, { tile: [3, 4], previousTile: [3, 4] })];
    expect(sampleGhostPose(frames, 9, 1)).toBeNull();
    expect(ghostFrameIndexAt(frames, 12)).toBe(0);
    expect(sampleGhostPose(frames, 12, 0.5)).toMatchObject({
      frameIndex: 0,
      progress: 1,
      visual: { position: [11, 11] },
    });
    expect(sampleGhostPose(frames, 14, 0.2)).toMatchObject({ frameIndex: 1, visual: { position: [3, 4] } });
    expect(sampleGhostPose(frames, 99, 0)).toMatchObject({ frameIndex: 1, progress: 1 });
    expect(sampleGhostPose(frames, Number.NaN, 0)).toBeNull();
    expect(sampleGhostPose(frames, 10, Number.NaN)).toBeNull();
  });

  it('completes the displayed tick’s frame at the end of its tick and never shows the next frame early', () => {
    const frames = [
      frame(19, { tile: [20, 20], previousTile: [20, 20], overheadPrayer: PrayerType.ProtectMagic }),
      frame(20, { ...RUN, overheadPrayer: PrayerType.ProtectRange, clicks: [{ tile: [11, 11] }] }),
    ];
    // A hold or a paused transport settles the clock at the end of tick 19 while 19 is displayed.
    for (const progress of [0.999, 1, 1.5]) {
      const held = sampleGhostPose(frames, 19, progress);
      expect(held).toMatchObject({
        frameIndex: 0,
        progress: Math.min(progress, 1),
        tickProgress: Math.min(progress, 1),
      });
      expect(held?.frame.overheadPrayer).toBe(PrayerType.ProtectMagic);
      expect(held?.visual.position).toEqual([20, 20]);
      expect(ghostClickCrosses(held!)).toEqual([]);
    }
    // Only once tick 20 is displayed does its frame start, from its own beginning.
    const next = sampleGhostPose(frames, 20, 0);
    expect(next).toMatchObject({ frameIndex: 1, progress: 0, visual: { position: [10, 10] } });
    expect(next?.frame.overheadPrayer).toBe(PrayerType.ProtectRange);
    expect(ghostClickCrosses(next!)).toEqual([{ tile: [11, 11], spriteFrame: 0 }]);
    expect(sampleGhostPose(frames, 19, -0.5)).toMatchObject({ frameIndex: 0, tickProgress: 0 });
  });

  it('samples a backwards jump the same as a fresh one: the pose has no history', () => {
    const frames = [frame(10, RUN), frame(11, { previousTile: [11, 11], tile: [12, 11], path: [[12, 11]] })];
    const forward = sampleGhostPose(frames, 11, 0.5);
    sampleGhostPose(frames, 10, 0.2);
    expect(sampleGhostPose(frames, 11, 0.5)).toEqual(forward);
  });
});

describe('ghost click crosses', () => {
  const clicked = [frame(20, { clicks: [{ tile: [5, 6] }] })];

  it('plays the world click sprite’s four 100 ms frames from the start of the tick its click was applied before', () => {
    expect(ghostClickCrosses(sampleGhostPose(clicked, 20, 0)!)).toEqual([{ tile: [5, 6], spriteFrame: 0 }]);
    expect(ghostClickCrosses(sampleGhostPose(clicked, 20, 150 / 600)!)).toEqual([{ tile: [5, 6], spriteFrame: 1 }]);
    expect(ghostClickCrosses(sampleGhostPose(clicked, 20, 399 / 600)!)).toEqual([{ tile: [5, 6], spriteFrame: 3 }]);
    expect(ghostClickCrosses(sampleGhostPose(clicked, 20, 401 / 600)!)).toEqual([]);
  });

  it('is not shown again by a frame held past its tick', () => {
    expect(ghostClickCrosses(sampleGhostPose(clicked, 25, 0)!)).toEqual([]);
  });
});

describe('ghost animation cues', () => {
  const weapon = 4151;
  const event = (payload: Record<string, unknown>) =>
    ({ tick: 7, ...payload }) as unknown as Omit<GameEvent, 'eventId'>;

  it('selects the same sequences the replay selects for the player: attack, eat and flinch, without the intro', () => {
    const cues = ghostAnimationCues(
      [
        event({ type: 'intro_started', animationSeqId: 1 }),
        event({ type: 'item_consumed' }),
        event({ type: 'hit_applied', targetId: 'player' }),
        event({
          type: 'attack_started',
          sourceId: 'player',
          targetId: 'boss',
          weaponId: weapon,
          attackKind: 'melee_slash',
        }),
      ],
      { weapon },
    );

    expect(cues).toEqual([
      { kind: 'consume', sequenceIds: [PLAYER_EAT_SEQ_ID] },
      { kind: 'block', sequenceIds: getPlayerBlockAnimations(weapon, undefined) },
      {
        kind: 'attack',
        sequenceIds: playerAttackSequenceIds({ kind: 'weapon', weaponId: weapon, attackKind: 'melee_slash' }),
      },
    ]);
  });

  it('ignores other actors’ attacks and hits', () => {
    expect(
      ghostAnimationCues(
        [
          event({ type: 'attack_started', sourceId: 'boss', targetId: 'player' }),
          event({ type: 'hit_applied', targetId: 'boss' }),
        ],
        {},
      ),
    ).toEqual([]);
  });

  it('feeds every frame’s cues to the primary timeline at the frame’s own tick', () => {
    const cues = ghostPrimaryCues([
      frame(3, { cues: [{ kind: 'attack', sequenceIds: [1, 2] }] }),
      frame(4),
      frame(5, {
        cues: [
          { kind: 'consume', sequenceIds: [9] },
          { kind: 'block', sequenceIds: [8] },
        ],
      }),
    ]);
    expect(cues).toEqual([
      { frameIndex: 0, tick: 3, value: { tick: 3, kind: 'attack', sequenceIds: [1, 2] } },
      { frameIndex: 2, tick: 5, value: { tick: 5, kind: 'consume', sequenceIds: [9] } },
      { frameIndex: 2, tick: 5, value: { tick: 5, kind: 'block', sequenceIds: [8] } },
    ]);
  });

  it('carries the overhead prayer as recorded', () => {
    expect(sampleGhostPose([frame(1, { overheadPrayer: PrayerType.ProtectMagic })], 1, 0.5)?.frame.overheadPrayer).toBe(
      PrayerType.ProtectMagic,
    );
  });
});
