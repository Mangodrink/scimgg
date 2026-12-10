import type { ActorId } from '../core/actors/types';
import type { DamageType } from '../core/combat/attackTypes';
import type { EncounterCommand } from '../core/encounters/commands';
import type { GameEvent } from '../core/events/types';
import type { EngineAction } from '../core/SimulationEngine';
import type { PlayerEquipment } from '../rs/model/PlayerModelLoader';
import type { CombatSupplies } from '../types/encounterLoadout';
import type { Inventory } from '../types/inventory';
import type { PlayerStats } from '../types/playerState';
import type { MechanicsConfig, PrayerType, SimulationState } from '../types/simulation';

/**
 * The training model. Vocabulary and time convention: `docs/architecture/training.md`.
 *
 * Time: a committed sample `T` is the state and events after advancing tick `T`; an input
 * `beforeTick: T + 1` is applied before advancing `T + 1`; a signal seen in sample `T` cannot
 * change tick `T`.
 */

export type Tile = readonly [number, number];

/**
 * One committed tick: the state and the ordered events after advancing `tick`. A sample handed to a
 * signal, goal or performer is a view of the current tick that the next advance changes (its
 * histories are the engine's own); keep one only through `retainSample`.
 */
export interface Sample {
  readonly tick: number;
  readonly state: SimulationState;
  readonly events: readonly GameEvent[];
  /**
   * A ground click made on this sample is already known not to move the player on the next tick
   * (actions locked, movement bound, or stunned; `SimulationEngine.isWalkHeldNextTick`).
   */
  readonly walkHeld: boolean;
  /**
   * The ground click still in force: the tile the next tick walks the player toward if no input is
   * made before it. The engine does not keep it; whoever advances the engine does (the driver, or
   * the live loop's click target), and gives it here. Null when there is none: nothing was clicked,
   * a click on an NPC replaced it, or the engine dropped it. Doing nothing is carrying on toward it,
   * which is not the same as a click on the tile the player stands on.
   */
  readonly walkTarget: Tile | null;
}

/**
 * The player's own controls a take may use. Debug (boss HP), reset and encounter commands are
 * deliberately absent: a take must be something the player could do.
 */
export const TAKE_ACTION_TYPES = [
  'protectionPrayer',
  'offensivePrayer',
  'independentPrayer',
  'quickPrayerToggle',
  'equipFromInventory',
  'equipAmmoFromInventory',
  'unequip',
  'unequipAmmo',
  'unequipQuiverAmmo',
  'itemAction',
  'specialAttackToggle',
  'runToggle',
  'castMarkOfDarkness',
  'castDeathCharge',
  'castThrall',
  'swapInventory',
  'attackTarget',
  'manualCast',
  'npcInteraction',
  'equipmentSlotClick',
  'attackStyleChange',
  'selectedSpellChange',
  'dropItem',
  'pickupGroundItem',
] as const satisfies readonly EngineAction['type'][];

export type TakeAction = Extract<EngineAction, { type: (typeof TAKE_ACTION_TYPES)[number] }>;

/** The actions made by clicking an NPC in the world: the only actions a click modifier applies to. */
export const WORLD_CLICK_ACTION_TYPES = [
  'attackTarget',
  'npcInteraction',
  'manualCast',
] as const satisfies readonly (typeof TAKE_ACTION_TYPES)[number][];

/**
 * A ground click (walk there, dropping any attack target) or one of the player's own actions.
 * `ctrl`: the world click was made with Ctrl held (the run override: walk when running, run when
 * walking). Only a walk or a world-click action (`WORLD_CLICK_ACTION_TYPES`) may carry it; `tech()`
 * refuses it anywhere else.
 */
export type TakeInput =
  | { readonly kind: 'walk'; readonly to: Tile; readonly ctrl?: true }
  | { readonly kind: 'action'; readonly action: TakeAction; readonly ctrl?: true };

/** A world click on an NPC: the actions a {@link SpawnedInput} can make, by type. */
type WorldClickAction = Extract<TakeAction, { type: (typeof WORLD_CLICK_ACTION_TYPES)[number] }>;

/** A world click without its target, which a {@link SpawnedTarget} names instead. */
export type SpawnedAction = WorldClickAction extends infer Action
  ? Action extends WorldClickAction
    ? Omit<Action, 'targetId'>
    : never
  : never;

/**
 * An NPC named by what its cycle produced rather than by a literal id: the `index`th (0-based) NPC of
 * the Tech's spawn kind `spawned` (`Tech.spawns`) since the cycle's start sample, that sample included.
 * NPCs a fight mints fresh ids for each time (a pair of flares per loop) are clicked through one.
 */
export interface SpawnedTarget {
  readonly spawned: string;
  readonly index: number;
}

/** A click on an NPC the cycle produced; resolved to that NPC's id as it is played, in whichever world. */
export interface SpawnedInput {
  readonly kind: 'spawned';
  readonly target: SpawnedTarget;
  readonly action: SpawnedAction;
  readonly ctrl?: true;
}

/** A take input as authored: one the engine takes as it is, or a click on an NPC the cycle produced. */
export type AuthoredInput = TakeInput | SpawnedInput;

/**
 * A kind of NPC an encounter produces, declared by the binding in its own terms. Generic code knows
 * only this: which NPCs of the kind a sample spawned.
 */
export interface SpawnKind {
  /** Singular, in the player's terms, for messages: "void flare". */
  readonly name: string;
  /** The ids of the NPCs of this kind that `sample` spawned, in spawn order; empty for none. */
  readonly spawnedIn: (sample: Sample) => readonly ActorId[];
}

/** Applied, in authored order, before advancing absolute tick `beforeTick`. */
export interface TickInput {
  readonly beforeTick: number;
  readonly input: TakeInput;
}

/** Applied, in authored order, before advancing the `beforeOffset`th tick after the section start was observed. */
export interface OffsetInput {
  readonly beforeOffset: number;
  readonly input: AuthoredInput;
  /** Marks a decision beat: the prompt for the choice this input makes. Unmarked inputs support it. */
  readonly decision?: string;
  /**
   * On a decision only: what the example's figure says for it, where that is not its prompt. A line
   * of its own (one sentence for two decisions that come too close together for two to be read), or
   * null: it says nothing, and the decision just before it speaks for both. The hold, the pointer and
   * the prompt keep `decision`. Absent, the prompt is said (`spokenLines`).
   */
  readonly say?: string | null;
}

/** Everything a take relies on, applied at tick zero from the encounter's defaults. */
export interface Baseline {
  /** The binding's narrowed options, merged over the encounter defaults. Never the player's toggles. */
  readonly mechanics: Readonly<Partial<MechanicsConfig>>;
  readonly seeds: Readonly<Record<string, unknown>>;
  readonly combatSeed: number;
  readonly start: Tile;
  readonly stats: PlayerStats;
  readonly inventory: Inventory;
  readonly equipment: PlayerEquipment;
  readonly supplies: CombatSupplies;
  readonly attackStylePerCategory: Readonly<Record<string, number>>;
  readonly prepot: boolean;
  /** Queued on the tick-zero boundary, so they run at the start of tick 1, as live. */
  readonly openingCommands: readonly EncounterCommand[];
  /**
   * The boss's HP at tick zero, set through the engine's own boss-HP control (`setBossHp`, clamped to
   * its max HP) after the loadout and before the opening commands; absent, the encounter's own.
   */
  readonly bossHp?: number;
  /**
   * The take relies on the game's item stats (equipment bonuses): a kill, a flare that must die to one
   * cast. The app always plays with them; a certification engine without them fights another fight,
   * so the contract tests certify such a take only on the game's item stats. Declare it only when that
   * is so: an undeclared take must pass with and without them.
   */
  readonly reliesOnItemStats?: true;
}

export interface Situation {
  /** The engine's encounter kind. */
  readonly encounter: string;
  /** Shared reading copy from the encounter binding. Not a simulation input. */
  readonly trainingMenu?: {
    readonly subtitle?: string;
    readonly summary: string;
    /**
     * One line per topic its Techs use, listed in the fight's teaching order (the order its path
     * introduces the mechanics): a chooser lists topics in this order (`topicOrder`).
     */
    readonly topics: Readonly<Record<string, string>>;
  };
  /** The encounter constructor config (a contract's invocations); the engine must have been built with it. */
  readonly options?: Readonly<Record<string, unknown>>;
  readonly baseline: Baseline;
  /** Inputs played quietly during the seek; every `beforeTick` is at most `throughTick`. */
  readonly prefix: readonly TickInput[];
  /** The last tick the seek commits. Teaching observes from sample `throughTick + 1`. */
  readonly throughTick: number;
}

/**
 * An encounter fact the binding declares, matched against one committed sample. It should match one
 * sample per occurrence (an event, not a standing condition): each match is a new occurrence.
 */
export interface Signal {
  /**
   * What it is, as a noun phrase the learner reads inside the framework's own sentences: a section's
   * start after "Waiting for" on the rail and before "did not come by tick N." when it never came
   * ("the void flares", "a Shadow Crash aimed at you"). Never a clause ("the void flares appear").
   */
  readonly name: string;
  readonly matches: (sample: Sample) => boolean;
}

/** A signal a section's cycles start on, with how many ticks a section waits for it before timing out. */
export interface Opportunity extends Signal {
  readonly within: number;
}

export interface CycleContext {
  /** The sample in which the cycle's start signal was observed. */
  readonly start: Sample;
  /** Ticks since the start sample: the sample being judged is `start.tick + offset`. */
  readonly offset: number;
}

/**
 * Why a required check went against the learner. `untipped`: this reason's cause is not the one the
 * check's tip answers (`Tip.checks`), so the miss is shown without the tip, and timed without it.
 */
export interface MissReason {
  readonly reason: string;
  readonly untipped?: true;
}

export type OutcomeObservation = { readonly passed: true } | ({ readonly passed: false } & MissReason);

/**
 * Declares a check advice rather than a requirement. It is observed exactly as a required check, but
 * it never counts against the attempt: it never fails a cycle, holds or explains in Guided, or opens
 * Review. When it goes against the learner they are told `advice` once, and the cycle's report counts
 * it apart from the misses. Absent, the check is required. Generic code never decides which checks
 * are reminders: the content author declares it on the check.
 */
export interface Reminder {
  /** One line of advice, said as it happens ("Keep attacking the boss between steps."). */
  readonly advice: string;
}

/** Something the engine resolved that decides the goal: a hit's `prayedCorrectly`, an encounter resolution fact. */
export interface Outcome {
  readonly name: string;
  readonly observe: (sample: Sample, cycle: CycleContext) => OutcomeObservation | null;
  /** Advice, not a requirement: see {@link Reminder}. An unmet one is never what the goal waits for. */
  readonly reminder?: Reminder;
  /**
   * The id of the Tech of the same encounter that practices this check's mechanic on its own, for a
   * lesson that checks it among others (the catalog validates it). After a miss on this check the
   * result offers that lesson (`ResultReceipt.practice`): an offer only, never required, counted or
   * gating anything, and not made inside that lesson itself. Ignored on a reminder.
   */
  readonly practicedIn?: string;
}

/**
 * Something the engine resolved that must not happen in the cycle: a received hit. Returns the reason
 * when it does: a string, or a {@link MissReason} when the reason declines the check's tip.
 */
export interface Hazard {
  readonly name: string;
  readonly observe: (sample: Sample, cycle: CycleContext) => string | MissReason | null;
  /** Advice, not a requirement: see {@link Reminder}. Only required hazards keep a goal open to its window's end. */
  readonly reminder?: Reminder;
  /** See {@link Outcome.practicedIn}. */
  readonly practicedIn?: string;
}

/** A method fact a checkpoint looks for. Events are consumed once; state facts satisfy one checkpoint per sample. */
export type CheckpointFact =
  | { readonly kind: 'tile'; readonly actor: ActorId; readonly tile: Tile }
  | { readonly kind: 'prayer'; readonly prayer: PrayerType }
  /**
   * The actor arrived on `to` straight from `from`: every committed tile since it last stood on `from`
   * lay on a shortest path to `to`. Matched only on the arrival sample, so waiting on `to` from before
   * the window is not the move.
   */
  | { readonly kind: 'moved'; readonly actor: ActorId; readonly from: Tile; readonly to: Tile }
  | {
      readonly kind: 'attack-started';
      readonly source: ActorId;
      readonly target?: ActorId;
      readonly style?: DamageType;
    };

export interface Checkpoint {
  readonly name: string;
  readonly fact: CheckpointFact;
  /** Inclusive, in ticks after the cycle's start sample. */
  readonly window: readonly [number, number];
  /** The reason given when the window closes unmet. */
  readonly miss: string;
  /** Advice, not a requirement: see {@link Reminder}. Still met in order, so a required checkpoint after it waits for it. */
  readonly reminder?: Reminder;
  /** See {@link Outcome.practicedIn}. */
  readonly practicedIn?: string;
}

/**
 * What counts. Checkpoints are met in order. The goal passes once every required expected outcome
 * has passed and every checkpoint is met (or, for a reminder, met or missed), and, when it has
 * required hazards, once its window has ended too. Reminders never fail it. It needs at least one
 * required check.
 */
export interface Goal {
  readonly expect: readonly Outcome[];
  readonly avoid: readonly Hazard[];
  readonly checkpoints: readonly Checkpoint[];
  /** The cycle's length in ticks after its start sample; an unmet goal fails here. */
  readonly within: number;
  readonly timeout: string;
  /** Neutral counts shown in each cycle's report and never judged: no target, threshold or best. */
  readonly measures?: readonly Measure[];
}

/**
 * A named count per cycle, for the report only: `observe` gives what one sample adds (a whole number,
 * 0 for nothing), summed over every sample the cycle observes, after its verdict too.
 */
export interface Measure {
  readonly name: string;
  readonly observe: (sample: Sample, cycle: CycleContext) => number;
}

/** Ends a repeated section; when it does not come within `within` ticks of the section's start, the section ends with `onTimeout`. */
export interface UntilRule {
  readonly signal: Signal;
  readonly within: number;
  readonly onTimeout: { readonly passed: true } | { readonly passed: false; readonly reason: string };
  /**
   * What the learner is told, in one line, when this signal ends the Tech and the attempt passes
   * ("The boss is dead: the phase is over."). Only on the last section; not said when `within` runs out.
   */
  readonly ending?: string;
}

/**
 * The encounter fact that ends open-ended practice of a repeating last section ("the boss is
 * defeated"): after it, no cycle of the section can come.
 */
export interface EndsWhen {
  readonly signal: Signal;
  /** What the learner is told, in one line, when it ends the practice ("The boss is dead: the phase is over."). */
  readonly ending?: string;
}

export interface Section {
  readonly id: string;
  /**
   * What the learner calls this part of the drill ("Opening", "Loop"), shown wherever a cycle of it is
   * named: by the name alone when it plays once, else with the cycle's number ("Cycle 5"). Absent,
   * a cycle is called "Cycle" and numbered.
   */
  readonly name?: string;
  /**
   * The encounter opportunity each cycle starts on. Its next occurrence settles the open cycle, even
   * after the last counted one, so no cycle is judged on the next one's evidence.
   */
  readonly start: Opportunity;
  /** Cycles to play; 1 when neither this nor `until` is given. */
  readonly count?: number;
  readonly until?: UntilRule;
  /**
   * Only on a last section that repeats (`count` above 1, no `until`). In open-ended practice, the
   * sample it matches is judged as usual, then the practice ends: cycles already decided keep their
   * verdicts, the open undecided one closes interrupted (no verdict, not counted) and the session
   * shows `ending` before setting the fight up afresh. Anywhere else (a bounded attempt, or practice
   * still before the last section) it ends the attempt as the fight's end does.
   */
  readonly endsWhen?: EndsWhen;
  /** The example take for one cycle. */
  readonly example: readonly OffsetInput[];
  /** The section in one line. Decision beats carry their own prompts on the example's inputs. */
  readonly summary?: string;
  readonly goal: Goal;
}

/** Finding the rhythm: a candidate cycle starts on `acquire` and is locked once `corroborate` is met. */
export interface Entry {
  /** Bounded by `withinTicks`. */
  readonly acquire: Signal;
  /** Window relative to the candidate's start sample. */
  readonly corroborate: Checkpoint;
  /** The example take for one candidate cycle; a take keys it as `entry`. */
  readonly example: readonly OffsetInput[];
  readonly withinCycles: number;
  /** Ticks after the seek by which the rhythm must be found: the sample at that tick is the last judged. */
  readonly withinTicks: number;
}

/**
 * When the example stops matching the learner's world, for the ghost and the pointer: the example
 * was performed on its own world, and some encounters aim at the learner (a hazard on their own
 * tile), so from then on the example shows a different fight. Absent, the example always matches:
 * an encounter whose patterns do not depend on the learner needs nothing.
 */
export interface Comparability {
  /**
   * Observed on each committed sample of the learner's own fight while the example still matches:
   * a one-line reason, in player terms, once it no longer does; null while it does. `world` says
   * which variation is playing.
   */
  readonly diverged: (sample: Sample, world: WorldContext) => string | null;
  /**
   * Whether a section or cycle start (the start sample of section `sectionId`'s cycle `cycle`, or of
   * an entry candidate) brings the two worlds back in step. Absent: every start does.
   */
  readonly realigns?: (
    start: {
      readonly sectionId: string;
      readonly cycle: number;
      readonly sample: Sample;
    } & WorldContext,
  ) => boolean;
}

/**
 * A tip: a rule of thumb for when or how to answer one mechanic, short enough to repeat to a friend
 * ("Four tiles away: click toward it."). Unlike a prompt or a miss's reason it is certified: the
 * contract plays the lesson answering the tip's decisions by `follow` alone, in every world, and the
 * result must be clean. A tip that is not always true fails the build.
 *
 * It is shown, never required: with Guided's hold on a decision it belongs to, and as the advice with
 * a miss of a check it belongs to. Defined once by the binding for a mechanic and listed by each
 * lesson that has the mechanic (`Tech.tips`), so its words exist in one place.
 */
export interface Tip {
  /** One line, at most thirteen words (`TIP_READ_TICKS`): what a player could say to a friend. */
  readonly text: string;
  /** The required checks it is the advice for, by name. */
  readonly checks: readonly string[];
  /** The decisions it belongs to, by the example's prompt for them. */
  readonly decisions: readonly string[];
  /**
   * The rule itself, as something to do: the inputs a player following only this tip makes before
   * the next tick, read from the committed sample alone (never the example or the future). A rule
   * that is a rhythm counts ticks from a moment the fight fixes (a phase's first beat) and reads
   * nothing of what the boss is doing; any other rule reads the fight and no clock. Empty on a
   * sample the rule says nothing about.
   */
  readonly follow: (sample: Sample) => readonly TakeInput[];
}

/** Which world of a Tech is playing, for its shared binding code. */
export interface WorldContext {
  /** The variation playing, by name and index in `variations`; null for a Tech without variations. */
  readonly variation: { readonly name: string; readonly index: number } | null;
}

/**
 * Whether one marked input of a decision beat asks anything of the learner, judged on the committed
 * sample Guided would hold on (the tell). Guided holds only for the inputs that apply, and says briefly
 * why it did not hold for the others. The goal judges the cycle the same either way.
 */
export type BeatApplicability =
  /** The learner has to make it: Guided holds for it. */
  | { readonly kind: 'applies' }
  /** The decision's purpose is already met as the learner stands (the right protection is already up). */
  | { readonly kind: 'satisfied'; readonly reason: string }
  /** The decision does not arise in the learner's fight as it stands (a crossing they are not placed to make). */
  | { readonly kind: 'not-applicable'; readonly reason: string }
  /**
   * The decision arises, but in the learner's fight its answer is another input than the example's
   * (the fight started the other attack on this tell): Guided holds for `input` and asks with
   * `prompt`, and a drill's prompt for the tell is `prompt` too. Watch, the ghost and the pointer keep
   * the example's own. `input` is taken exactly: it is never judged by an aim.
   */
  | { readonly kind: 'instead'; readonly input: TakeInput; readonly prompt: string }
  /**
   * The decision arises, but not yet in the learner's fight: it waits on something of theirs the
   * example had by this tell (a cast that has not left). It is asked again on every following tell
   * of the cycle, with that tick's sample, until it gets another answer; nothing is said meanwhile.
   * Guided then holds for it on the tell it applies on, and a drill's prompt comes then too. Watch,
   * the ghost and the pointer keep the example's own tick. A cycle's end drops it.
   */
  | { readonly kind: 'later' };

/** One marked input of a beat, on the sample Guided would hold on. */
export interface BeatContext extends WorldContext {
  readonly sectionId: string;
  readonly cycle: number;
  /** The input lands before advancing this offset of the cycle. */
  readonly offset: number;
  /** The tell: the learner's committed sample the beat would hold on. */
  readonly sample: Sample;
  /** The input as the example has it. */
  readonly input: OffsetInput;
  /** The same input in the learner's fight: a click on a cycle-produced NPC names the learner's own NPC. */
  readonly resolved: TakeInput;
}

/**
 * A binding's say on Guided's decision beats. Absent, or undefined for an input, Guided holds for every
 * marked input in authored order: whether an input still has a purpose is the lesson's to say, not an
 * equality in the state (a crossing is judged by its timing, not by standing on the marker). Opt-in
 * helpers for bindings live beside Guided (`protectionAlreadyActive` in `guided.ts`). Whether the
 * example still matches the learner's world (`Comparability`) does not decide this: it is about what
 * the ghost and the pointer can show. A binding whose beats stop making sense when its example
 * diverges says so here.
 */
export interface Guidance {
  /** Undefined: the input applies. */
  readonly applies?: (beat: BeatContext) => BeatApplicability | undefined;
  /**
   * What a marked ground click must accomplish against the mechanic this tell shows, so Guided takes
   * any click that does, not only the example's tile. Asked on the tell, after `applies` let the input
   * apply, and only for a beat whose one marked input is a ground click, with no other ground click in
   * the beat (any other beat stays exact). Undefined: the example's click, exactly, as without it.
   * Not applicable (the tell is absent, or the aim cannot be judged here): Guided does not hold for it.
   * Read what the aim needs from the sample now: the sample is only valid during the call.
   *
   * The aim is the learner's from wherever they stand, and a click is judged with whatever modifier
   * they use: Guided holds only when a click within reach answers it from their tile, passes over it
   * in silence when they answer it by staying put, and says so when nothing within reach does
   * (`applicableBeat`). Its instruction is shown wherever they stand, so it names no way that holds
   * only from the example's tile.
   */
  readonly groundClickAim?: (beat: BeatContext) => GroundClickAim | NotApplicable | undefined;
  /**
   * A ground click the learner's fight asks for on a tell where the example marks none. The example
   * needs no input there because where an earlier move left it already answers the mechanic (its
   * step into a wave also took it off the line of the Shadow Crash aimed a tick later); a learner
   * standing elsewhere does need one, and without this nothing would ask it of them. Asked on every
   * tell of a cycle on which the example makes no ground click, with that tell's sample, like
   * `groundClickAim`; undefined when the tell shows no mechanic a ground click answers. The aim is
   * then asked as any other is: passed over in silence when staying put answers it (as it does for
   * the example), held and marked when a click does, and said when nothing does. `prompt` names the
   * decision as an example's prompt would (for a tip, and where a line refers to it).
   */
  readonly unmarkedGroundClick?: (
    tell: TellContext,
  ) => { readonly prompt: string; readonly aim: GroundClickAim | NotApplicable } | undefined;
}

/** One tell of a cycle, on the learner's committed sample, with no input of the example's in view. */
export interface TellContext extends WorldContext {
  readonly sectionId: string;
  readonly cycle: number;
  /** An input made on this tell lands before advancing this offset of the cycle. */
  readonly offset: number;
  readonly sample: Sample;
}

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

/**
 * What a ground click must accomplish on one tell: the hold's instruction, and the judgment of a
 * candidate click by where it moves the player. It states the purpose, never a list of tiles. The
 * contract: this ground click, left to take effect with no further corrective click, answers the
 * mechanic visible on this tell. The live fight still judges everything after.
 */
export interface GroundClickAim {
  /** The hold's instruction in the learner's terms, up to nine words ("North-south line: get clear to either side"). */
  readonly instruction: string;
  /**
   * The last tick whose sample `answeredBy` reads (an impact on tick I reads I - 1). The click is
   * projected only through it, so a long click is judged on what the mechanic reads, and reading
   * `move.at` past it throws. Absent, the projection runs to the end of the path.
   */
  readonly readsThrough?: number;
  /**
   * The tick the step marker shows the click's landing on, and lasts through, where that is earlier
   * than `readsThrough`: a hazard that goes on being checked after the step has landed is read to its
   * last check, but the marker is for the step. Absent, `readsThrough`.
   */
  readonly marksAt?: number;
  /**
   * The goal's checks this click answers, by name: the hazard it avoids, the outcome it earns. They
   * tie the aim to what the lesson judges, so the contract can play any accepted click (the marked
   * tile, from wherever a learner stands) and require that none of these then goes against them
   * through `readsThrough` and the tick after. Every shipped lesson's aims name theirs.
   */
  readonly checks?: readonly string[];
  /**
   * The tiles the lesson teaches for this mechanic as it stands in the learner's fight on this tell
   * (one tile to the side of this line of fireballs), in no order. The step marker takes one of them
   * when its click answers from where the learner stands and stands them on it in time; otherwise,
   * and when absent, the marker is the answering tile nearest the learner. Never the example's own
   * tiles: they are read from the tell's sample, like the rest of the aim.
   */
  readonly marks?: readonly Tile[];
  /**
   * The decision's tip (`Tip.decisions`) is not true of the learner's situation on this tell (its
   * rule, followed from where they stand, would not answer this): the hold is shown without it. As a
   * miss's reason can decline its check's tip (`MissReason.untipped`). The contract follows every
   * tip shown with a ground-click hold and requires that Guided takes what it says to do.
   */
  readonly untipped?: true;
  /**
   * Whether a click moving the player as `move` does accomplishes the aim. Every click is judged here,
   * the example's own included. A refusal says why in the learner's terms; it is shown, never a miss.
   */
  readonly answeredBy: (move: ProjectedMove) => GroundClickAnswer;
}

export type GroundClickAnswer = { readonly accepted: true } | { readonly accepted: false; readonly reason: string };

/** One tick of a projected ground click: the tile the player is read on once that tick has moved them. */
export interface ProjectedStep {
  readonly tick: number;
  readonly position: Tile;
  /** Every tile stepped onto that tick, in order, ending on `position` (two when running). */
  readonly steps: readonly Tile[];
}

/**
 * Where a ground click made on the tell takes the player, as the game moves them: the ordinary ground
 * path re-found each tick, one step a tick walking or two running (the run setting, flipped by the
 * click's Ctrl, while energy lasts), over the arena's collision. Assumes no further click.
 */
export interface ProjectedMove {
  /** The tell sample's tick: the click applies before the next. */
  readonly tellTick: number;
  readonly from: Tile;
  /** The tile clicked. */
  readonly to: Tile;
  /** Each tick that moves the player, from the tell's next until they stop (arrived, or blocked). */
  readonly ticks: readonly ProjectedStep[];
  /**
   * The tile a committed sample of `tick` shows for the player: `from` through the tell, then each
   * tick's position, then where they stopped. A mechanic that reads the player before the movement
   * of its own tick (an impact on tick I) reads `at(I - 1)`.
   */
  at(tick: number): Tile;
}

/**
 * One world of a lesson: an alternative the fight itself would deal (which way a burst opens, which
 * style opens the fight), named, with only what differs from the Tech's own world. The sections,
 * their starts, goals and summaries are the lesson's and are shared.
 */
export interface Variation {
  /** Shown in Watch and by the recorder; never before the fight shows it in a drill. */
  readonly name: string;
  /** This world's situation (other seeds, mechanic options or opening commands); absent, the Tech's own. */
  readonly situation?: Situation;
  /** This world's example for each section (and `entry`) it names, keyed as a take; the rest are the Tech's own. */
  readonly example?: Take;
}

/**
 * What the player wants from a Tech, in the order the picker groups them: `learn`, a path that builds
 * the real fight one mechanic at a time; `fight`, the real thing to its end; `drill`, one mechanic,
 * short and repeatable; `method`, a named way of playing the fight (a melee method, a cycle).
 */
export const TECH_PURPOSES = ['learn', 'fight', 'drill', 'method'] as const;
export type TechPurpose = (typeof TECH_PURPOSES)[number];

/** A validated Tech, as `tech()` returns it. */
export interface Tech {
  readonly id: string;
  readonly title: string;
  /** Bump when what counts changes (a check made a reminder or required included); progress is kept per goal version. */
  readonly goalVersion: number;
  /** Repository paths (optionally `#anchor`) of the committed facts the Tech relies on. */
  readonly evidence: readonly string[];
  readonly situation: Situation;
  readonly entry?: Entry;
  readonly sections: readonly Section[];
  /**
   * The method's static places: the tiles a player would mark for it (a lane's markers), drawn while
   * the learner's marked-tiles help is on. Never a timed hint such as the next tile to step on.
   */
  readonly places?: readonly Tile[];
  /**
   * Of `places`, the ones that are a cue rather than somewhere to stand: tiles a hazard is on at the
   * moment to act ("click when the wave reaches the two marked tiles"). Marked with the rest, under
   * the same help toggle; a presenter may give them another of the player's tile-marker colors.
   * Still static: never a timed hint.
   */
  readonly cuePlaces?: readonly Tile[];
  /**
   * The rules of thumb its mechanics have, each certified: see {@link Tip}. A binding defines one per
   * mechanic and every lesson with that mechanic lists the same one.
   */
  readonly tips?: readonly Tip[];
  /** When the example stops matching the learner's world; absent, it always does. */
  readonly comparability?: Comparability;
  /** Which decision beats Guided holds for; absent, the framework's defaults. */
  readonly guidance?: Guidance;
  /**
   * The kinds of NPC the encounter produces that the take clicks by what the cycle produced
   * (`clickSpawned`), keyed as `SpawnedTarget.spawned` names them; from the binding.
   */
  readonly spawns?: Readonly<Record<string, SpawnKind>>;
  /** What the player wants from it (see {@link TECH_PURPOSES}); its group in the picker. Absent, it is listed after the groups. */
  readonly purpose?: TechPurpose;
  /**
   * One short label for the mechanic or style it is about ("Shadow Crash", "Void flares", "Melee"),
   * shown with it. Techs of one topic are kept together within their group.
   */
  readonly topic?: string;
  /** One line: what the learner can do after it. */
  readonly about?: string;
  /**
   * The id of a Tech of the same encounter this one adds to. Within a group it orders a path; across
   * groups it is only the detail's "Builds on" / "Then" link. It never locks, gates or marks anything
   * complete.
   */
  readonly buildsOn?: string;
  /**
   * The lesson's worlds, at least two: a drill plays one per attempt, unannounced. Absent, the Tech's
   * own situation and examples are its one world. Run one through `techVariation`.
   */
  readonly variations?: readonly Variation[];
  /** Set only on a world `techVariation` made: its index in `variations`. */
  readonly variation?: number;
}

/** Ordered inputs per section id, relative to each cycle's start. */
export type Take = Readonly<Record<string, readonly OffsetInput[]>>;

export type FailureKind =
  | 'outcome'
  | 'hazard'
  | 'checkpoint'
  | 'timeout'
  | 'entry'
  | 'fight-ended'
  /** The attempt ended with no cycle judged (every one interrupted, or none started). */
  | 'nothing-judged';

export type Verdict =
  | {
      readonly passed: true;
      readonly tick: number;
      /** The last section's `until.ending`, when its signal ended the attempt. */
      readonly ending?: string;
    }
  | {
      readonly passed: false;
      readonly tick: number;
      readonly kind: FailureKind;
      /** The section (or `entry`) and the 1-based cycle the failure belongs to. */
      readonly sectionId: string;
      readonly cycle: number;
      /** Names the evidence that failed. */
      readonly evidence: string;
      readonly reason: string;
      /** The check's reason declined its tip ({@link MissReason}). Absent otherwise. */
      readonly untipped?: true;
    };

/** One cycle (or the entry, or the attempt) decided on one tick, as the judge reports it live. */
export type Decision =
  | { readonly passed: true; readonly tick: number; readonly sectionId: string; readonly cycle: number }
  | Extract<Verdict, { readonly passed: false }>;
