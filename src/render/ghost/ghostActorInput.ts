import type { GameEvent } from '../../core/events/types';
import type { PlayerAppearance, PlayerEquipment } from '../../rs/model/PlayerModelLoader';
import type { PrayerType } from '../../types/simulation';
import { describePlayerPrimaryEvents } from '../core/replayPrimaryCues';
import type { SpeechLine } from '../overlay/overheadSpeech';

/**
 * The render-owned input for the scene's one presentation-only secondary actor: a translucent
 * player body (the "ghost") replaying recorded per-tick actor facts beside the live player. It is
 * drawn only; it never enters simulation state, input, picking, audio or recordings.
 *
 * Producing it from per-tick facts (for example a training performance's frames):
 * - one {@link GhostFrame} per committed tick, ascending by `tick`, with the facts *after* that tick;
 * - `cues` from that tick's events through {@link ghostAnimationCues};
 * - `clicks` from the inputs applied before that tick;
 * - a new `identity` whenever the frames are replaced (a new example, a re-armed attempt).
 */
export interface GhostActorInput {
  /** Changes when the source is replaced: pose, cues and the loaded body are then rebuilt from scratch. */
  readonly identity: string;
  /** Ascending by `tick`. Ticks with no frame hold the frame before them, finished. */
  readonly frames: readonly GhostFrame[];
  /**
   * Whole ticks added to the scene's displayed tick (the simulation tick the live player is drawn
   * at) to choose the ghost's frame. 0 replays the frame of the displayed tick; a positive offset
   * leads the live fight. The live player's presentation clock only plays that frame's movement
   * through its tick: a hold or a paused transport that settles at the end of the tick completes
   * the frame and never shows the next one before the scene displays its tick.
   */
  readonly tickOffset: number;
  /** False keeps the source and its loaded body but draws nothing. */
  readonly visible: boolean;
  /** Overall translucency, 0..1, applied to every face of the body and its marks. */
  readonly opacity: number;
  /** A short name drawn with the ghost (and with its stand-in while the body loads). */
  readonly label?: string;
  /** The body's look; absent uses the live player's appearance. Gear comes from each frame. */
  readonly appearance?: PlayerAppearance;
  /** Tiles to mark as the ghost's upcoming steps. */
  readonly footprints?: readonly GhostTile[];
  /**
   * What the ghost says over its head, like an actor's overhead chat, in the frames' ticks: the line
   * `speechLineAt` picks for the displayed ghost tick (the one that picks the frame). Presentation
   * only: never chat, an event, a sound or a recording. Replacing the list under the same identity
   * changes the speech without rebuilding the body.
   */
  readonly speech?: readonly SpeechLine[];
}

export type GhostTile = readonly [number, number];

/** The ghost's facts after one committed tick: the same facts the live player is drawn from. */
export interface GhostFrame {
  readonly tick: number;
  /** Where the tick's movement started. */
  readonly previousTile: GhostTile;
  readonly tile: GhostTile;
  /** The tiles stepped this tick, in order (empty when standing). */
  readonly path: readonly GhostTile[];
  /** A forced move this tick, glided from `from` rather than walked. */
  readonly forcedMove?: { readonly from: GhostTile; readonly to: GhostTile };
  /** OSRS angle after the tick (0 = south, 512 = west, 1024 = north, 1536 = east). */
  readonly facing: number;
  readonly running: boolean;
  /** The actor attacked, if any: while set, `facing` wins over the step direction. */
  readonly attackTarget: string | null;
  /** The gear worn after the tick. A change reloads the ghost's body only. */
  readonly equipment: PlayerEquipment;
  /** The prayer drawn over the ghost's head, if it has an overhead icon. */
  readonly overheadPrayer: PrayerType | null;
  /** Animations started on this tick, in order; build with {@link ghostAnimationCues}. */
  readonly cues: readonly GhostAnimationCue[];
  /** Clicks applied before this tick; each draws the ghost's click cross on its tile as the tick starts. */
  readonly clicks: readonly GhostClickIntent[];
}

/** One animation the tick starts: the cue the replay plays for the player, with its candidate sequences. */
export interface GhostAnimationCue {
  readonly kind: 'attack' | 'consume' | 'block' | 'forced_move' | 'stumble';
  /** Candidate sequence ids, most specific first; the first frame-based one in the cache plays. */
  readonly sequenceIds: readonly number[];
}

export interface GhostClickIntent {
  readonly tile: GhostTile;
}

/**
 * The ghost's animation cues from one tick's player events (attacks, casts, eating, flinches), as
 * the replay derives the player's own: `equipment` is what is worn after the tick.
 */
export function ghostAnimationCues(
  events: readonly Omit<GameEvent, 'eventId'>[],
  equipment: PlayerEquipment,
): GhostAnimationCue[] {
  // The derivation reads payloads only, never event ids.
  const cues = describePlayerPrimaryEvents(events as readonly GameEvent[], equipment);
  const result: GhostAnimationCue[] = [];
  for (const cue of cues) {
    if (cue.kind === 'intro') continue;
    result.push({ kind: cue.kind, sequenceIds: cue.sequenceIds });
  }
  return result;
}
