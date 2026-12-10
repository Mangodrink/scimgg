import { isNpcTargetable } from '../core/actors/NpcActor';
import type { EncounterCompletionOwnership } from '../core/encounters/types';
import { type EngineRunConfig, resolveRunBootstrap } from '../core/engineRunConfig';
import type { SimulationEngine } from '../core/SimulationEngine';
import { cloneCombatSupplies } from '../types/encounterLoadout';
import type { Inventory } from '../types/inventory';
import type { Coordinate } from '../types/simulation';
import { canonicalJson } from './canonicalJson';
import {
  type CyclePosition,
  type CycleSpawns,
  type JudgeResult,
  type JudgeUpdate,
  practicesOpenEnded,
  TechJudge,
} from './judge';
import {
  type AuthoredInput,
  type Sample,
  type SpawnedInput,
  type SpawnedTarget,
  TAKE_ACTION_TYPES,
  type Take,
  type TakeAction,
  type TakeInput,
  type Tech,
  type Tile,
  type Tip,
  WORLD_CLICK_ACTION_TYPES,
} from './model';
import { attemptTickBound, TrainingError } from './tech';

/** The engine surface training drives: read-only queries, the run reset and the player's own inputs. */
export type TrainingEngine = Pick<
  SimulationEngine,
  | 'reset'
  | 'getRunConfig'
  | 'getEncounterKind'
  | 'setInventory'
  | 'setEquipment'
  | 'setCombatSupplies'
  | 'applyPrepotEffects'
  | 'queueEncounterCommand'
  | 'setBossHp'
  | 'applyAction'
  | 'advanceTick'
  | 'didLastTickDiscardWalkTarget'
  | 'isWalkHeldNextTick'
  | 'getState'
  | 'getLastTickEvents'
  | 'currentTick'
>;

const TAKE_ACTIONS: ReadonlySet<string> = new Set(TAKE_ACTION_TYPES);
const WORLD_CLICKS: ReadonlySet<string> = new Set(WORLD_CLICK_ACTION_TYPES);

/**
 * Training owns completion, as the tutorials do: a defeat does not start the encounter's victory
 * sequence, so a drill publishes no fight result. Set by every baseline, never inherited from the
 * screen before.
 */
export const TRAINING_COMPLETION_OWNERSHIP: EncounterCompletionOwnership = 'external-owned';

/** Where the seek stopped: its last sample, which no judge observes, and the walk still in progress. */
export interface SeekBoundary {
  readonly sample: Sample;
  /**
   * The prefix's ground click still in force: the click target a live loop taking over must keep
   * sending, as the live one does until the next click or a discard. Null when there is none.
   */
  readonly walkTarget: Tile | null;
}

/**
 * Owns the one routine every attempt, pre-roll and CI run goes through: apply the Tech's baseline
 * at tick zero, queue its opening commands, then seek quietly to the authored tick. Retry is the
 * same routine again. Publishes nothing: no frames, sounds, recording or events leave it.
 */
export class TrainingDriver {
  /** The ground click being walked to, held across ticks as the live click target is. */
  private walkTarget: Coordinate | null = null;
  private standingOn: Coordinate = [0, 0];

  constructor(private readonly engine: TrainingEngine) {}

  applySituation(tech: Tech): SeekBoundary {
    const { engine } = this;
    const { situation } = tech;
    const { baseline } = situation;
    const fail = (where: string, expected: string, inspect: string): never => {
      throw new TrainingError(tech.id, where, expected, inspect);
    };

    const kind = engine.getEncounterKind();
    if (kind !== situation.encounter) {
      fail(
        'situation',
        `expected an engine running '${situation.encounter}', got '${kind}'`,
        'how the engine was built',
      );
    }
    const template = engine.getRunConfig();
    const templateBootstrap = template.bootstrap;
    if (templateBootstrap === undefined) {
      return fail('situation', 'expected the engine to describe its run bootstrap', 'the engine');
    }
    if (canonicalJson(templateBootstrap.encounterConfig ?? null) !== canonicalJson(situation.options ?? null)) {
      fail(
        'situation',
        `expected an engine built with encounter options ${canonicalJson(situation.options ?? null)}, got ${canonicalJson(templateBootstrap.encounterConfig ?? null)}`,
        'how the engine was built',
      );
    }

    const runConfig: EngineRunConfig = {
      completionOwnership: TRAINING_COMPLETION_OWNERSHIP,
      encounter: { kind: template.encounter.kind, seeds: { ...baseline.seeds } },
      bootstrap: {
        // The template contributes only what identifies this engine and encounter; every input is pinned.
        version: templateBootstrap.version,
        ...(templateBootstrap.encounterVersion === undefined
          ? {}
          : { encounterVersion: templateBootstrap.encounterVersion }),
        ...(templateBootstrap.encounterConfig === undefined
          ? {}
          : { encounterConfig: templateBootstrap.encounterConfig }),
        startPosition: [baseline.start[0], baseline.start[1]],
        baseStats: baseline.stats,
        enableIntro: false,
        mechanicsConfig: { ...baseline.mechanics },
        inventory: cloneInventory(baseline.inventory),
        equipment: { ...baseline.equipment },
        combatSupplies: cloneCombatSupplies(baseline.supplies),
        attackStylePerCategory: { ...baseline.attackStylePerCategory },
        prepotApplied: baseline.prepot,
        combatSeed: baseline.combatSeed,
      },
    };
    // `reset` silently starts a fresh, randomly seeded run from a bootstrap it cannot read.
    if (resolveRunBootstrap(runConfig) === null) {
      fail('situation baseline', 'expected a bootstrap this engine accepts', 'the baseline and the engine version');
    }

    engine.reset([baseline.start[0], baseline.start[1]], runConfig);
    // `reset` keeps the outgoing run's inventory and supplies and opens with nothing equipped. Same
    // order as a new run's construction: equipping resolves the attack style.
    engine.setInventory(cloneInventory(baseline.inventory));
    engine.setEquipment({ ...baseline.equipment });
    engine.setCombatSupplies(cloneCombatSupplies(baseline.supplies));
    if (baseline.prepot) engine.applyPrepotEffects();
    if (baseline.bossHp !== undefined) {
      // The engine's own boss-HP control, clamped to the boss's max HP: a different result is the baseline's error.
      const applied = engine.setBossHp(baseline.bossHp);
      if (applied !== baseline.bossHp) {
        fail(
          'situation baseline, tick 0',
          `expected the boss to start on ${baseline.bossHp} HP, but the engine set ${applied} (the boss's max HP, or no boss)`,
          'baseline.bossHp',
        );
      }
    }
    for (const [index, command] of baseline.openingCommands.entries()) {
      if (!engine.queueEncounterCommand(command)) {
        fail(
          'situation baseline',
          `expected '${kind}' to accept opening command ${command.type}`,
          `openingCommands[${index}]`,
        );
      }
    }
    this.walkTarget = null;

    // The whole effective payload, so a seed the baseline left out (and the encounter rolled) is caught.
    const pinned = engine.getRunConfig();
    const seeds = canonicalJson(pinned.encounter.seeds);
    if (engine.currentTick !== 0 || pinned.bootstrap?.combatSeed !== baseline.combatSeed) {
      fail(
        'situation baseline, tick 0',
        `expected tick 0 with combat seed ${baseline.combatSeed}, got tick ${engine.currentTick} and combat seed ${pinned.bootstrap?.combatSeed}`,
        'the baseline',
      );
    }
    if (seeds !== canonicalJson(baseline.seeds)) {
      fail(
        'situation baseline, tick 0',
        `expected the baseline to pin the encounter's whole seed payload: it gave ${canonicalJson(baseline.seeds)}, the encounter runs on ${seeds}`,
        'the baseline seeds',
      );
    }

    let sample = this.sampleNow();
    let prefixIndex = 0;
    while (engine.currentTick < situation.throughTick) {
      const next = engine.currentTick + 1;
      while (situation.prefix[prefixIndex]?.beforeTick === next) {
        this.apply(situation.prefix[prefixIndex].input);
        prefixIndex += 1;
      }
      const advanced = this.advance();
      if (advanced === null) {
        return fail(
          `situation, tick ${engine.currentTick}`,
          `expected the seek to reach tick ${situation.throughTick}, but the engine stopped advancing at tick ${engine.currentTick}`,
          "the situation's mechanics, prefix and throughTick",
        );
      }
      sample = advanced;
    }
    if (engine.currentTick !== situation.throughTick) {
      fail(
        `situation, tick ${engine.currentTick}`,
        `expected the seek to stop on tick ${situation.throughTick}`,
        'situation.throughTick',
      );
    }
    return { sample, walkTarget: this.walkTarget === null ? null : [this.walkTarget[0], this.walkTarget[1]] };
  }

  apply(input: TakeInput): void {
    const walk = applyTakeInput(this.engine, input);
    if (walk !== undefined) this.walkTarget = walk === null ? null : [walk[0], walk[1]];
  }

  /** Advances one tick; null when the engine did not advance (a death or the fight's end). */
  advance(): Sample | null {
    const { engine } = this;
    const before = engine.currentTick;
    engine.advanceTick(this.walkTarget ?? this.standingOn);
    if (engine.currentTick === before) return null;
    if (engine.didLastTickDiscardWalkTarget()) this.walkTarget = null;
    return this.sampleNow();
  }

  private sampleNow(): Sample {
    const state = this.engine.getState();
    this.standingOn = [state.playerPosition[0], state.playerPosition[1]];
    return {
      tick: state.currentTick,
      state,
      events: this.engine.getLastTickEvents(),
      walkHeld: this.engine.isWalkHeldNextTick(),
      walkTarget: this.walkTarget === null ? null : [this.walkTarget[0], this.walkTarget[1]],
    };
  }
}

/**
 * Applies one take input to the engine as the player's own: a walk is a ground click (attack target
 * dropped), clicking an NPC replaces the walk, each with its Ctrl run override (`ctrl`) set or
 * cleared as the live click handlers do, and a Take walks to the pile as the live Take click does.
 * Returns the new walk target, null when the walk ends, or undefined when the walk is unchanged; the
 * caller owns the target the next advances walk to, as the live click target does.
 */
export function applyTakeInput(
  engine: Pick<TrainingEngine, 'applyAction' | 'getState'>,
  input: TakeInput,
): Tile | null | undefined {
  if (input.kind === 'walk') {
    // A ground click, as the live click handler sends it.
    engine.applyAction({ type: 'ctrlClick', ctrlKey: input.ctrl === true });
    engine.applyAction({ type: 'attackTarget', targetId: null });
    return [input.to[0], input.to[1]];
  }
  const { action } = input;
  if (!TAKE_ACTIONS.has(action.type)) {
    throw new Error(`'${action.type}' is not a player input; a take cannot carry debug, reset or encounter commands`);
  }
  if (action.type === 'pickupGroundItem') return applyTake(engine, action.groundItemId);
  const worldClick = WORLD_CLICKS.has(action.type);
  if (input.ctrl === true && !worldClick)
    throw new Error(`'${action.type}' is not a world click; it cannot carry ctrl`);
  // An NPC click sets the run override as a ground click does. Only `ctrl` ever sets it, so for a take
  // without one this restates the engine's own state.
  if (worldClick) engine.applyAction({ type: 'ctrlClick', ctrlKey: input.ctrl === true });
  engine.applyAction(action);
  // Clicking an NPC replaces the walk, as it does live.
  return worldClick ? null : undefined;
}

/**
 * A Take, as `handleTakeGroundItem` sends it: no run override, the walk target on the pile's tile,
 * the attack target dropped (which drops a Take in flight), then the Take itself.
 */
function applyTake(engine: Pick<TrainingEngine, 'applyAction' | 'getState'>, groundItemId: string): Tile {
  const pile = engine.getState().groundItems.find((item) => item.id === groundItemId);
  if (pile === undefined) throw new Error(`no ground item '${groundItemId}' to take`);
  engine.applyAction({ type: 'ctrlClick', ctrlKey: false });
  engine.applyAction({ type: 'attackTarget', targetId: null });
  engine.applyAction({ type: 'pickupGroundItem', groundItemId });
  return [pile.position[0], pile.position[1]];
}

export interface PerformerContext {
  /** The last committed sample. */
  readonly sample: Sample;
  /** The cycle the next advance belongs to, or null while waiting for a start. */
  readonly position: CyclePosition | null;
  /** What that cycle has produced so far (`TechJudge.spawns`): where a take's spawned targets resolve. */
  readonly spawns: CycleSpawns;
  readonly nextTick: number;
}

/**
 * The ordered inputs for the next advance. Reads no DOM, wall clock or future randomness, and never
 * touches the engine.
 */
export type Performer = (context: PerformerContext) => readonly TakeInput[];

export const idle: Performer = () => [];

export function exampleTake(tech: Tech): Take {
  const take: Record<string, Take[string]> = {};
  if (tech.entry) take.entry = tech.entry.example;
  for (const section of tech.sections) take[section.id] = section.example;
  return take;
}

/**
 * Plays a take: each input before advancing its offset after the current cycle's start, a click on a
 * cycle-produced NPC resolved against what this cycle produced. A target the cycle has not produced is
 * the take's error, thrown as a `TrainingError` naming `owner` (the Tech) and where.
 */
export function scriptedPerformer(
  take: Take,
  owner?: Pick<Tech, 'id' | 'spawns'>,
  options: {
    /**
     * Certification: a decision that clicks an NPC the player could not click on its tell sample (the
     * one Guided holds on) fails by name. The scripted click itself bypasses the game's picker.
     */
    readonly clickableDecisions?: boolean;
  } = {},
): Performer {
  return ({ position, spawns, nextTick, sample }) => {
    if (position === null) return [];
    const offset = nextTick - position.startTick;
    const where = `${position.sectionId}, cycle ${position.cycle}, offset ${offset}`;
    return (take[position.sectionId] ?? [])
      .filter((input) => input.beforeOffset === offset)
      .map(({ input, decision }) => {
        const resolved = resolveInput(input, spawns);
        if (resolved === null) {
          throw new TrainingError(
            owner?.id ?? 'take',
            where,
            unresolvedTarget(input as SpawnedInput, spawns, owner),
            `the take's input at ${position.sectionId}, offset ${offset}, and the binding's spawn kind`,
          );
        }
        const unclickable =
          decision === undefined || !options.clickableDecisions ? null : unclickableTarget(resolved, sample);
        if (unclickable !== null) {
          throw new TrainingError(
            owner?.id ?? 'take',
            where,
            `expected the decision's target to be clickable on its tell sample (tick ${sample.tick}), but ${unclickableText(unclickable, clickedName(input, owner))}`,
            `the take's input at ${position.sectionId}, offset ${offset}: a decision clicks what the player can click on the sample that shows its tell`,
          );
        }
        return resolved;
      });
  };
}

/**
 * Why the player could not click the NPC `input` targets on `sample`, as the game's own picker
 * decides it (`isNpcTargetable`, the rule the engine and the UI share): `gone` when it is not in the
 * fight, `dead`, `not-yet` targetable, or `never` targetable. Null when they could, or when `input`
 * is not a click on an NPC.
 */
export type UnclickableTarget = 'gone' | 'dead' | 'not-yet' | 'never';

export function unclickableTarget(input: TakeInput, sample: Sample): UnclickableTarget | null {
  if (input.kind !== 'action' || !isWorldClick(input.action)) return null;
  const { targetId } = input.action;
  if (targetId === null) return null;
  const npc = sample.state.npcs.find((candidate) => candidate.id === targetId);
  if (npc === undefined) return 'gone';
  if (!npc.alive || npc.hp <= 0) return 'dead';
  if (npc.untargetable === true) return 'never';
  return isNpcTargetable(npc, sample.tick) ? null : 'not-yet';
}

/** {@link UnclickableTarget} in words, about `name` ("that void flare"). */
export function unclickableText(why: UnclickableTarget, name: string): string {
  switch (why) {
    case 'gone':
      return `${name} is not in the fight`;
    case 'dead':
      return `${name} is already dead`;
    case 'not-yet':
      return `${name} cannot be clicked yet`;
    case 'never':
      return `${name} cannot be clicked`;
  }
}

/** The NPC an input clicks, for a sentence: "that void flare" for a cycle-produced one, else its id. */
export function clickedName(input: AuthoredInput, owner?: Pick<Tech, 'spawns'>): string {
  if (input.kind === 'spawned') return `that ${owner?.spawns?.[input.target.spawned]?.name ?? input.target.spawned}`;
  if (input.kind === 'action' && isWorldClick(input.action)) return `'${input.action.targetId}'`;
  return 'its target';
}

function isWorldClick(action: TakeAction): action is Extract<TakeAction, { readonly targetId: unknown }> {
  return WORLD_CLICKS.has(action.type);
}

/**
 * The input as the engine takes it: a click on a cycle-produced NPC gets that NPC's id from `spawns`;
 * null when the cycle has not produced it. Any other input is returned as it is.
 */
export function resolveInput(input: AuthoredInput, spawns: CycleSpawns): TakeInput | null {
  if (input.kind !== 'spawned') return input;
  const targetId = spawnedId(input.target, spawns);
  if (targetId === null) return null;
  const ctrl = input.ctrl === true ? { ctrl: true as const } : {};
  // A world click's action is its target-less shape with the target filled in.
  return { kind: 'action', action: { ...input.action, targetId } as TakeAction, ...ctrl };
}

/** The NPC `target` names among what the cycle produced, or null when it has not produced it. */
export function spawnedId(target: SpawnedTarget, spawns: CycleSpawns): string | null {
  return spawns[target.spawned]?.[target.index] ?? null;
}

/** Why a spawned input could not be resolved, as a `TrainingError` expectation. */
export function unresolvedTarget(input: SpawnedInput, spawns: CycleSpawns, owner?: Pick<Tech, 'spawns'>): string {
  const { spawned, index } = input.target;
  const name = owner?.spawns?.[spawned]?.name ?? spawned;
  const produced = spawns[spawned]?.length ?? 0;
  return `expected ${name} ${index + 1} of this cycle (spawn kind '${spawned}', index ${index}), but the cycle has produced ${produced} so far`;
}

export interface AttemptTick {
  /** A view of the current tick; keep it only through `retainSample`. */
  readonly sample: Sample;
  /** The inputs applied before advancing `sample.tick`. */
  readonly inputs: readonly TakeInput[];
  /** The cycle those inputs belonged to. */
  readonly position: CyclePosition | null;
  readonly update: JudgeUpdate;
}

export interface Attempt extends JudgeResult {
  /** The last committed tick. */
  readonly endTick: number;
}

/** A learner's open-ended practice run: see {@link practicesOpenEnded}. */
export interface Practice {
  /** The caller's stop, read after each judged sample; the only end an open-ended drill has besides the fight's own. */
  readonly stopWhen: (update: JudgeUpdate) => boolean;
}

/**
 * One judged attempt on `engine`: the situation, then the performer's inputs applied before each
 * advance, judged once per committed tick until the Tech is decided and its last cycle has run out.
 * With `practice`, the judge runs in practice mode and the attempt also ends when the caller stops it.
 */
export function runAttempt(
  engine: TrainingEngine,
  tech: Tech,
  performer: Performer,
  onTick?: (tick: AttemptTick) => void,
  practice?: Practice,
): Attempt {
  const driver = new TrainingDriver(engine);
  let { sample } = driver.applySituation(tech);
  const judge = new TechJudge(tech, sample.tick, practice ? 'practice' : 'bounded');
  // Open-ended practice has no bound of its own: it runs until the caller stops it.
  const lastTick =
    practice && practicesOpenEnded(tech) ? Number.POSITIVE_INFINITY : sample.tick + attemptTickBound(tech);
  while (!judge.done) {
    // The judge's own bounds end every attempt by here; passing it is a judge bug, not a miss.
    if (sample.tick > lastTick) throw new Error(`${tech.id}: the attempt ran past its bound, tick ${lastTick}`);
    const position = judge.position;
    const inputs = performer({ sample, position, spawns: judge.spawns, nextTick: sample.tick + 1 });
    for (const input of inputs) driver.apply(input);
    const next = driver.advance();
    if (next === null) {
      judge.fightEnded(sample.tick);
      break;
    }
    sample = next;
    const update = judge.observe(sample);
    onTick?.({ sample, inputs, position, update });
    if (practice?.stopWhen(update) && !judge.done) judge.stop();
  }
  return { ...judge.result(), endTick: sample.tick };
}

function cloneInventory(inventory: Inventory): Inventory {
  return inventory.map((slot) => (slot === null ? null : { ...slot }));
}

/** `world`'s example without the decisions `tip` belongs to: what is played beside the tip's own rule. */
export function takeWithoutTip(world: Tech, tip: Tip): Take {
  const take = exampleTake(world);
  return Object.fromEntries(
    Object.entries(take).map(([span, inputs]) => [
      span,
      inputs.filter((input) => input.decision === undefined || !tip.decisions.includes(input.decision)),
    ]),
  );
}

/**
 * A player who answers the tip's decisions by following its rule and nothing else: the example's
 * other inputs as authored, and in place of the tip's decisions whatever `tip.follow` says on each
 * committed sample. Certification plays this in every world and requires a clean result, so a tip
 * that is not always true cannot ship.
 */
export function tipPerformer(world: Tech, tip: Tip): Performer {
  const others = scriptedPerformer(takeWithoutTip(world, tip), world);
  return (context) => [...others(context), ...tip.follow(context.sample)];
}
