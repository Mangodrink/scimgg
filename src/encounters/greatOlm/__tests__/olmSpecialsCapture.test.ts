/**
 * The Great Olm's specials against the facts extracted from encounter recordings
 * (`fixtures/olmSpecialsCapture.ts`). Every special is cast the way the fight casts it (the Left
 * Claw's SPECIAL step, or a Head Phase head attack for Life Siphon) and observed through engine
 * events. The simulator picks tiles at random, so each case searches seeds for the recorded
 * geometry and then drives the player as the recording did.
 */
import { describe, expect, it } from 'vitest';
import type { EncounterGraphicCue, NpcProjectileCue } from '../../../core/events/encounterVisual';
import { CHAT_HIGHLIGHT_COLORS } from '../../../core/events/gameMessages';
import { type GameEvent, isCoreEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SEQS,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import {
  isOlmMainFloorTile,
  OLM_CLAW_SPECIAL,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_CRYSTAL_BURST_EVENT,
  type OlmClawSpecial,
} from '../constants';
import { olmFacedFloorIndexRange, pickStratifiedFloorTiles } from '../floorTargeting';
import { GreatOlmEncounter } from '../GreatOlmEncounter';
import {
  type CapturedBolt,
  CLAW_SPECIAL_SEQ_TICKS,
  CRYSTAL_BURST_SHATTER_GRAPHIC,
  FACED_FLOOR_INDEX_RANGES,
  FALLING_CRYSTAL_HIT,
  FALLING_CRYSTAL_PROJECTILE,
  FALLING_CRYSTAL_SHATTER_HEIGHT,
  HEAD_ACTION_SEQ_TICKS,
  HEAD_PHASE_CRYSTAL_WAVES,
  HEAD_PHASE_MESSAGE,
  HEAD_PHASE_OPENINGS,
  LIFE_SIPHON_CAST,
  LIFE_SIPHON_CAST_MESSAGE,
  LIFE_SIPHON_HIT_MESSAGE,
  LIFE_SIPHON_OTHER_PATTERN,
  PORTAL_CAST_MESSAGE,
  SOLO_CRYSTAL_BURSTS,
  SOLO_HEAD_TRACE,
  SOLO_HEAD_TRACE_START,
  SOLO_HEAD_TRACE_TICK_OFFSET,
  SOLO_LIGHTNING_HIT,
  SOLO_LIGHTNING_WAVES,
  SOLO_MAGE_HAND_DEATH,
  SOLO_PORTAL_CASTS,
  TRIPLE_CRYSTAL_BANDS,
} from './fixtures/olmSpecialsCapture';
import {
  type ChatLine,
  chatLinesOf,
  createOlmTestEngine,
  createOlmTestObjTypeLoader,
  floorIndexOf,
  floorIndexStrata,
  graphicsOf,
  headAttackedThisTick,
  isInFloorIndexStrata,
  olmState,
  projectilesOf,
  restoreArenaGlobalsAfterEach,
  tileOf,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

/** Inside the head's MIDDLE line of sight on the East wall, so every SPECIAL step fires. */
const STAND: Coordinate = [37, 41];
const SEED_LIMIT = 80;

function makeEngine(seed: number, mechanics: Partial<MechanicsConfig> = {}): SimulationEngine {
  return createOlmTestEngine(STAND, { olmAttacks: true, olmSpecials: true, infinitePrayer: true, ...mechanics }, seed);
}

const tick = (engine: SimulationEngine) => engine.getState().currentTick;
const position = (engine: SimulationEngine): Coordinate => [...engine.getState().playerPosition];
const sameTile = (a: Readonly<Coordinate>, b: Readonly<Coordinate>) => a[0] === b[0] && a[1] === b[1];
const chebyshev = (a: Readonly<Coordinate>, b: Readonly<Coordinate>) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const isBarrierColumn = (x: number) => x >= 31 && x <= 34;

function messagesOf(events: readonly GameEvent[]): string[] {
  return chatLinesOf(events).map((line) => line.text);
}

/** A recorded chat line as the simulator sends it: the colour tag becomes the segment's colour. */
function fromRecordedChat(line: string): ChatLine {
  const tag = '@mes_hl_red@';
  return line.startsWith(tag) ? { text: line.slice(tag.length), color: CHAT_HIGHLIGHT_COLORS.red } : { text: line };
}

const sourceTileOf = (projectile: NpcProjectileCue): Coordinate => [
  Math.floor(projectile.sourcePosition[0]),
  Math.floor(projectile.sourcePosition[1]),
];

function castsSpecial(events: readonly GameEvent[], special: OlmClawSpecial): boolean {
  return events.some((ev) => ev.type === OLM_CLAW_SPECIAL_EVENT && (ev as { special?: unknown }).special === special);
}

/**
 * Holds the player on `STAND` until the Left Claw casts `special`; returns the cast tick and the
 * player's start-of-tick tile on it.
 */
function standUntilCast(
  engine: SimulationEngine,
  special: OlmClawSpecial,
): { castTick: number; startTile: Coordinate } {
  for (let t = 0; t < 120; t++) {
    const startTile = position(engine);
    engine.advanceTick([...STAND]);
    if (castsSpecial(engine.getLastTickEvents(), special)) return { castTick: tick(engine), startTile };
  }
  throw new Error(`No special ${special} cast`);
}

/** Advances `count` ticks walking to `target`, returning each tick's events. */
function walk(engine: SimulationEngine, target: Coordinate, count: number): GameEvent[][] {
  const out: GameEvent[][] = [];
  for (let i = 0; i < count; i++) {
    engine.advanceTick([...target]);
    out.push(engine.getLastTickEvents());
  }
  return out;
}

/** A triple tile's band in {@link TRIPLE_CRYSTAL_BANDS}, or -1 outside them. */
function tripleBandOf([x, y]: Readonly<Coordinate>): number {
  const { originX, originY, rowLength, bands } = TRIPLE_CRYSTAL_BANDS;
  if (x < originX || x >= originX + rowLength) return -1;
  const i = rowLength * (y - originY) + (x - originX);
  return bands.findIndex(([lo, hi]) => i >= lo && i <= hi);
}

/** The head's attack and turn seqs (`7339`–`7347`), each followed by its idle seq. */
const HEAD_ACTION_SEQS: ReadonlySet<number> = new Set(
  Object.entries(OLM_SEQS.headNormal)
    .filter(([name]) => name.startsWith('attack') || name.startsWith('turn'))
    .map(([, seqId]) => seqId),
);

describe('Great Olm specials against the recordings', () => {
  describe('Head (solo)', () => {
    it('turns only on fresh claw hits: a hit before a shifted auto does not turn the head later (cEhyuva1@3208)', () => {
      const engine = new SimulationEngine({
        encounter: new GreatOlmEncounter(1),
        startPos: [...SOLO_HEAD_TRACE_START],
        objTypeLoader: createOlmTestObjTypeLoader(),
        // Every swing lands, so only the recorded hits are swung.
        combatRandom: () => 0.1,
        mechanics: {
          olmStartPhase: '1',
          olmSide: 'east',
          olmMageHandDead: true,
          olmAttacks: true,
          olmSpecials: false,
          infiniteHealth: true,
          infiniteStamina: true,
          infinitePrayer: true,
        },
      });
      engine.setEquipment({ weapon: 22978 });
      engine.setSelectedAttackStyleIndex(0);
      const first = SOLO_HEAD_TRACE[0].tick - SOLO_HEAD_TRACE_TICK_OFFSET;
      while (tick(engine) < first - 1) engine.advanceTick([...SOLO_HEAD_TRACE_START]);
      const heads: (number | null)[] = [];
      const swings: number[] = [];
      for (const step of SOLO_HEAD_TRACE) {
        engine.setAttackTarget(step.hit ? OLM_LEFT_CLAW_ACTOR_ID : null);
        engine.advanceTick([...step.end]);
        expect(tick(engine) + SOLO_HEAD_TRACE_TICK_OFFSET).toBe(step.tick);
        const head = olmState(engine).head;
        heads.push(head.seqStartTick === tick(engine) && HEAD_ACTION_SEQS.has(head.seqId) ? head.seqId : null);
        if (engine.getLastTickEvents().some((ev) => isCoreEvent(ev, 'attack_started'))) swings.push(step.tick);
      }
      expect(swings).toEqual(SOLO_HEAD_TRACE.filter((s) => s.hit).map((s) => s.tick));
      // From the 3217 turn on; before it the simulated head has its own history.
      const from = SOLO_HEAD_TRACE.findIndex((s) => s.tick === 3217);
      expect(heads.slice(from)).toEqual(SOLO_HEAD_TRACE.slice(from).map((s) => s.head));
    });

    it(`returns the head to its idle seq ${HEAD_ACTION_SEQ_TICKS} ticks after each attack or turn (133/133)`, () => {
      const engine = makeEngine(1);
      const heads: { seqId: number; seqStartTick: number }[] = [];
      for (let t = 0; t < 80; t++) {
        engine.advanceTick([...STAND]);
        heads[tick(engine)] = { ...olmState(engine).head };
      }
      const starts = heads.flatMap((h, t) => (h && h.seqStartTick === t && HEAD_ACTION_SEQS.has(h.seqId) ? [t] : []));
      expect(starts.length).toBeGreaterThan(5);
      for (const t of starts.filter((t) => heads[t + HEAD_ACTION_SEQ_TICKS])) {
        expect(heads[t + HEAD_ACTION_SEQ_TICKS - 1], `action at ${t}`).toMatchObject({ seqStartTick: t });
        const after = heads[t + HEAD_ACTION_SEQ_TICKS];
        expect(after.seqStartTick, `action at ${t}`).toBe(t + HEAD_ACTION_SEQ_TICKS);
        expect(HEAD_ACTION_SEQS.has(after.seqId), `action at ${t}`).toBe(false);
      }
    });
  });

  describe('Teleport Portal (solo)', () => {
    /** The portal of the cast `seed` makes, read off its first tile graphic at cast + 2. */
    function portalOf(seed: number, mechanics: Partial<MechanicsConfig>): Coordinate {
      const engine = makeEngine(seed, mechanics);
      standUntilCast(engine, OLM_CLAW_SPECIAL.TELEPORT_PORTALS);
      const [tileGraphic] = graphicsOf(walk(engine, STAND, 2)[1], OLM_SPOTANIMS.portalWhite).filter(
        (g) => g.target.kind === 'tile',
      );
      if (!tileGraphic) throw new Error('No portal tile graphic at cast + 2');
      return tileOf(tileGraphic.target);
    }

    /**
     * Casts with `seed`, then walks onto the tile the recording started `T + 8` on, relative to the
     * portal; null when that is not a floor tile or the walk does not get there by the end of `T + 7`.
     */
    function portalRun(seed: number, cast: (typeof SOLO_PORTAL_CASTS)[number]) {
      const mechanics = { olmMageHandDead: cast.mageHandDown };
      const portal = portalOf(seed, mechanics);
      const start: Coordinate = [
        portal[0] + cast.startTileAtTeleport[0] - cast.portal[0],
        portal[1] + cast.startTileAtTeleport[1] - cast.portal[1],
      ];
      if (!isOlmMainFloorTile(...start)) return null;
      const engine = makeEngine(seed, mechanics);
      const { castTick } = standUntilCast(engine, OLM_CLAW_SPECIAL.TELEPORT_PORTALS);
      const claw = { ...olmState(engine).leftClaw };
      const byOffset: GameEvent[][] = [engine.getLastTickEvents(), ...walk(engine, start, 7)];
      if (!sameTile(position(engine), start)) return null;
      byOffset.push(...walk(engine, start, 1));
      const tileAfterTeleport = position(engine);
      byOffset.push(...walk(engine, start, 1));
      return { engine, castTick, claw, portal, byOffset, tileAfterTeleport };
    }

    it.each(SOLO_PORTAL_CASTS)('reproduces $source', (cast) => {
      let run: ReturnType<typeof portalRun> = null;
      for (let seed = 1; seed <= SEED_LIMIT && !run; seed++) run = portalRun(seed, cast);
      if (!run) {
        throw new Error(
          `No seed in 1..${SEED_LIMIT} has a floor tile at the recorded offset from the portal that the player reaches by T + 7`,
        );
      }
      const { engine, castTick, claw, portal, byOffset, tileAfterTeleport } = run;

      const offsetsWith = (pick: (events: GameEvent[]) => boolean) =>
        byOffset.flatMap((events, k) => (pick(events) ? [k] : []));
      const onPlayer = (events: GameEvent[]) =>
        graphicsOf(events, OLM_SPOTANIMS.portalWhite).some((g) => g.target.kind === 'attached');
      const onPortal = (events: GameEvent[]) =>
        graphicsOf(events, OLM_SPOTANIMS.portalWhite).some(
          (g) => g.target.kind === 'tile' && sameTile(tileOf(g.target), portal),
        );

      expect(claw).toMatchObject({ seqId: cast.clawSeq, seqStartTick: castTick });
      expect(messagesOf(byOffset[0])).toContain(PORTAL_CAST_MESSAGE);
      expect(offsetsWith(onPlayer)).toEqual(
        [...cast.playerGraphicOffsets, ...cast.playerGraphicOverwrittenOffsets].sort((a, b) => a - b),
      );
      expect(offsetsWith(onPortal)).toEqual(cast.portalGraphicOffsets);
      for (const events of byOffset) {
        for (const g of graphicsOf(events, OLM_SPOTANIMS.portalWhite)) {
          expect(g).toMatchObject({ delayCycles: 0, height: 0 });
        }
      }
      expect(offsetsWith((events) => messagesOf(events).includes(cast.resultMessage))).toEqual([cast.resultOffset]);
      const fromPortal = (tile: Coordinate, of: Coordinate) => [tile[0] - of[0], tile[1] - of[1]];
      expect(fromPortal(tileAfterTeleport, portal)).toEqual(fromPortal(cast.tileAfterTeleport, cast.portal));

      const warps = engine
        .getState()
        .damageHistory.filter((h) => h.source === 'OlmPortal')
        .map((h) => ({ offset: h.tick - castTick, amount: h.baseDamage }));
      expect(warps).toEqual(cast.warpHit ? [cast.warpHit] : []);
    });
  });

  describe('Mage Hand death (solo)', () => {
    it(`starts the fall a tick after a lone lethal hit and grips on the next heartbeat after it (${SOLO_MAGE_HAND_DEATH.source})`, () => {
      const rec = SOLO_MAGE_HAND_DEATH;
      // P1's SPECIAL steps are 19 mod 16: the recorded 2985 Lightning is sim tick 19.
      const offset = rec.previousSpecial - 19;
      const run = (castTick: number) => {
        const engine = new SimulationEngine({
          encounter: new GreatOlmEncounter(1),
          startPos: [...STAND],
          objTypeLoader: createOlmTestObjTypeLoader(),
          combatRandom: () => 0.1,
          mechanics: {
            olmStartPhase: '1',
            olmSide: 'east',
            olmAttacks: true,
            olmSpecials: true,
            infiniteHealth: true,
            infiniteStamina: true,
            infinitePrayer: true,
          },
        });
        const world = Reflect.get(engine, 'worldState') as WorldState;
        engine.setEquipment({ weapon: 12899 });
        engine.setSelectedAttackStyleIndex(0);
        // Lowered HP only to make one cast lethal; the kill is a real hit.
        world.getNpc(OLM_RIGHT_CLAW_ACTOR_ID)!.vitals.hp = 1;
        const byTick = new Map<number, { right: number; left: number; specials: OlmClawSpecial[] }>();
        let death = -1;
        for (let t = 1; t <= 50; t++) {
          engine.setAttackTarget(t === castTick ? OLM_RIGHT_CLAW_ACTOR_ID : null);
          engine.advanceTick([...STAND]);
          const snap = olmState(engine);
          if (death < 0 && snap.rightClaw.state === 'defeated') death = tick(engine);
          const specials = engine
            .getLastTickEvents()
            .filter((ev) => ev.type === OLM_CLAW_SPECIAL_EVENT)
            .map((ev) => (ev as unknown as { special: OlmClawSpecial }).special);
          byTick.set(tick(engine), {
            right: snap.rightClaw.seqStartTick === tick(engine) ? snap.rightClaw.seqId : -1,
            left: snap.leftClaw.seqStartTick === tick(engine) ? snap.leftClaw.seqId : -1,
            specials,
          });
        }
        return { death, byTick };
      };
      let found: ReturnType<typeof run> | null = null;
      for (let castTick = 10; castTick <= 21 && !found; castTick++) {
        const r = run(castTick);
        if (r.death === rec.death - offset) found = r;
      }
      if (!found) throw new Error(`No cast tick in 10..21 kills the Mage Hand on sim tick ${rec.death - offset}`);
      const at = (recTick: number) => found.byTick.get(recTick - offset)!;
      expect(at(rec.death).right).toBe(-1);
      expect(at(rec.fall).right).toBe(OLM_SEQS.rightClaw.fall);
      expect(at(rec.grip).left).toBe(OLM_SEQS.leftClaw.crippleFromOpen);
      const specialTicks = [...found.byTick].flatMap(([t, v]) => (v.specials.length > 0 ? [t + offset] : []));
      expect(specialTicks).toContain(rec.previousSpecial);
      expect(specialTicks).not.toContain(rec.skippedSpecial);
      expect(specialTicks).toContain(rec.nextSpecial);
      // The rotation goes on from the previous special (recorded Lightning then Portals; the simulated
      // raid opened its rotation elsewhere).
      const [previous] = at(rec.previousSpecial).specials;
      expect(at(rec.nextSpecial).specials).toEqual([(previous + 1) % 4]);
    });
  });

  describe('Lightning (solo)', () => {
    /** Every bolt of the wave `engine` casts next, followed tick by tick through its graphics. */
    function castWave(engine: SimulationEngine) {
      standUntilCast(engine, OLM_CLAW_SPECIAL.LIGHTNING);
      const byOffset = [engine.getLastTickEvents(), ...walk(engine, STAND, 20)];
      const tracks = new Map<number, { offset: number; y: number }[]>();
      byOffset.forEach((events, offset) => {
        for (const g of graphicsOf(events, OLM_SPOTANIMS.lightning)) {
          expect(g).toMatchObject({ delayCycles: 0, height: 0 });
          const [x, y] = tileOf(g.target);
          tracks.set(x, [...(tracks.get(x) ?? []), { offset, y }]);
        }
      });
      const bolts = [...tracks].map(([x, steps]): CapturedBolt => {
        const dy = steps[1].y > steps[0].y ? 1 : -1;
        // One graphic a tick from the cast tick, one tile further each tick.
        expect(steps).toEqual(steps.map((_, k) => ({ offset: k, y: steps[0].y + k * dy })));
        return [x, dy, steps[0].y, steps[steps.length - 1].y];
      });
      return { bolts };
    }

    /** Every recorded column and direction `inColumn` keeps, each sent over the recorded rows by some seed. */
    function expectRecordedBolts(inColumn: (x: number) => boolean) {
      const expected = new Map<string, CapturedBolt>();
      for (const wave of SOLO_LIGHTNING_WAVES) {
        for (const bolt of wave.bolts) {
          if (inColumn(bolt[0])) expected.set(`${bolt[0]},${bolt[1]}`, bolt);
        }
      }
      expect(expected.size).toBeGreaterThan(0);
      const seen = new Set<string>();
      for (let seed = 1; seed <= SEED_LIMIT && seen.size < expected.size; seed++) {
        const { bolts } = castWave(makeEngine(seed));
        expect(new Set(bolts.map(([x]) => x)).size).toBe(4);
        for (const bolt of bolts) {
          const key = `${bolt[0]},${bolt[1]}`;
          const recorded = expected.get(key);
          if (!recorded) continue;
          expect(bolt, key).toEqual(recorded);
          seen.add(key);
        }
      }
      const unseen = [...expected.keys()].filter((key) => !seen.has(key));
      if (unseen.length > 0)
        throw new Error(`No seed in 1..${SEED_LIMIT} sends a bolt as column,dy ${unseen.join(' ')}`);
    }

    it('runs every recorded bolt outside the barrier columns over the recorded tiles, from the cast tick', () => {
      expectRecordedBolts((x) => !isBarrierColumn(x));
    });

    it('runs barrier-column bolts (x = 31..34) to and from the entrance row y = 34 (10/10 solo bolts)', () => {
      expectRecordedBolts(isBarrierColumn);
    });

    it.each([false, true])('plays the recorded claw seq for 3 ticks (mage hand down: %s)', (mageHandDown) => {
      const seqs = new Set(SOLO_LIGHTNING_WAVES.filter((w) => w.mageHandDown === mageHandDown).map((w) => w.clawSeq));
      expect(seqs.size).toBe(1);
      const engine = makeEngine(1, { olmMageHandDead: mageHandDown });
      const { castTick } = standUntilCast(engine, OLM_CLAW_SPECIAL.LIGHTNING);
      expect(olmState(engine).leftClaw).toMatchObject({ seqId: [...seqs][0], seqStartTick: castTick });
      walk(engine, STAND, CLAW_SPECIAL_SEQ_TICKS);
      expect(olmState(engine).leftClaw).toMatchObject({
        seqId: mageHandDown ? OLM_SEQS.leftClaw.crippledIdle : OLM_SEQS.leftClaw.idle,
        seqStartTick: castTick + CLAW_SPECIAL_SEQ_TICKS,
      });
    });

    /** The recorded hit: Protect from Magic on, standing on the recorded tile when the bolt reaches it. */
    function lightningHit() {
      const [x, dy] = SOLO_LIGHTNING_HIT.bolt;
      let seed = 1;
      while (!castWave(makeEngine(seed)).bolts.some((b) => b[0] === x && b[1] === dy)) {
        if (++seed > SEED_LIMIT)
          throw new Error(`No seed in 1..${SEED_LIMIT} sends a bolt in column ${x} with dy ${dy}`);
      }

      const engine = makeEngine(seed);
      const keepProtectMagic = () => {
        if (engine.getState().activePrayer !== PrayerType.ProtectMagic) {
          engine.queueProtectionPrayer(PrayerType.ProtectMagic);
        }
      };
      for (let t = 0; t < 120 && !castsSpecial(engine.getLastTickEvents(), OLM_CLAW_SPECIAL.LIGHTNING); t++) {
        keepProtectMagic();
        engine.advanceTick([...STAND]);
      }
      if (!castsSpecial(engine.getLastTickEvents(), OLM_CLAW_SPECIAL.LIGHTNING)) throw new Error('No lightning cast');
      const castTick = tick(engine);
      while (tick(engine) < castTick + SOLO_LIGHTNING_HIT.offset - 1) {
        keepProtectMagic();
        walk(engine, SOLO_LIGHTNING_HIT.startTile, 1);
      }
      expect(position(engine)).toEqual(SOLO_LIGHTNING_HIT.startTile);
      expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
      const lightningHits = () => engine.getState().damageHistory.filter((h) => h.source === 'OlmLightning');
      expect(lightningHits()).toEqual([]);

      const [events] = walk(engine, SOLO_LIGHTNING_HIT.startTile, 1);
      return { engine, castTick, events, hits: lightningHits() };
    }

    it(`hits on the recorded tick when the start-of-tick tile is the bolt's (${SOLO_LIGHTNING_HIT.source})`, () => {
      const { engine, castTick, hits } = lightningHit();
      expect(hits.map((h) => h.tick - castTick)).toEqual([SOLO_LIGHTNING_HIT.offset]);
      expect(engine.getState().activePrayer).toBeNull();
    });

    it('sends the recorded lines in order with the hit, the injury line in red (12/12 hits, each with a protection prayer on)', () => {
      const { events } = lightningHit();
      expect(chatLinesOf(events)).toEqual(SOLO_LIGHTNING_HIT.messages.map(fromRecordedChat));
    });
  });

  describe('Crystal Burst (solo)', () => {
    it.each(
      SOLO_CRYSTAL_BURSTS,
    )('puts the crystal on the start-of-tick tile and erupts it on the recorded tick ($source)', (burst) => {
      const engine = makeEngine(3, { olmMageHandDead: burst.mageHandDown });
      const { castTick, startTile } = standUntilCast(engine, OLM_CLAW_SPECIAL.CRYSTAL_BURST);
      expect(olmState(engine).leftClaw).toMatchObject({ seqId: burst.clawSeq, seqStartTick: castTick });

      // The recorded players had walked off before the eruption.
      const away: Coordinate = [STAND[0], STAND[1] - 3];
      const byOffset = [engine.getLastTickEvents(), ...walk(engine, away, burst.shatterOffset)];
      expect(olmState(engine).leftClaw.seqStartTick).toBe(castTick + CLAW_SPECIAL_SEQ_TICKS);
      expect(olmState(engine).leftClaw.seqId).toBe(
        burst.mageHandDown ? OLM_SEQS.leftClaw.crippledIdle : OLM_SEQS.leftClaw.idle,
      );

      const eruptions = byOffset.flatMap((events, k) =>
        events
          .filter((ev) => ev.type === OLM_CRYSTAL_BURST_EVENT)
          .map((ev) => ({ offset: k, position: (ev as { position?: unknown }).position })),
      );
      expect(eruptions).toEqual([{ offset: burst.eruptOffset, position: startTile }]);
      expect(engine.getState().damageHistory.some((h) => h.source === 'OlmCrystalBurst')).toBe(false);
    });

    it.each(
      SOLO_CRYSTAL_BURSTS,
    )('plays the shatter graphic on the tile a tick after the eruption, as the large crystal goes ($source)', (burst) => {
      const engine = makeEngine(3, { olmMageHandDead: burst.mageHandDown });
      const { startTile } = standUntilCast(engine, OLM_CLAW_SPECIAL.CRYSTAL_BURST);
      const away: Coordinate = [STAND[0], STAND[1] - 3];
      const byOffset = [engine.getLastTickEvents()];
      const shown: boolean[] = [olmState(engine).crystalBursts.length > 0];
      for (let k = 1; k <= burst.shatterOffset + 1; k++) {
        byOffset.push(...walk(engine, away, 1));
        shown.push(olmState(engine).crystalBursts.length > 0);
      }

      const shatters = byOffset.flatMap((events, k) =>
        graphicsOf(events, CRYSTAL_BURST_SHATTER_GRAPHIC.spotAnimId).map((g) => ({ offset: k, graphic: g })),
      );
      expect(shatters).toEqual([
        {
          offset: burst.shatterOffset,
          graphic: {
            spotAnimId: CRYSTAL_BURST_SHATTER_GRAPHIC.spotAnimId,
            target: { kind: 'tile', position: startTile },
            delayCycles: CRYSTAL_BURST_SHATTER_GRAPHIC.delayCycles,
            height: CRYSTAL_BURST_SHATTER_GRAPHIC.height,
          },
        },
      ]);
      // The burst (its 30033, then its 30034 on the eruption tick) is gone by the shatter.
      expect(shown.map((s, k) => (s ? k : -1)).filter((k) => k >= 0)).toEqual(
        Array.from({ length: burst.shatterOffset }, (_, k) => k),
      );
    });
  });

  describe('Falling crystals (Head Phase)', () => {
    /** Two tiles 7 apart, switched every 2 ticks, so the player is always mid-walk. */
    const PACE: readonly Coordinate[] = [
      [33, 40],
      [33, 47],
    ];

    /** Head Phase from the start, the player pacing so that start-of-tick and end-of-tick tiles differ. */
    function headPhaseWaves(seed: number, pace: readonly Coordinate[], waveCount: number) {
      const engine = makeEngine(seed, { olmStartPhase: 'head' });
      const waves: {
        tick: number;
        playerStart: Coordinate;
        projectiles: NpcProjectileCue[];
        shadows: EncounterGraphicCue[];
      }[] = [];
      const shatters = new Map<number, EncounterGraphicCue[]>();
      for (let t = 0; t < 2 * waveCount + 8; t++) {
        const playerStart = position(engine);
        engine.advanceTick([...pace[Math.floor(t / 2) % pace.length]]);
        const events = engine.getLastTickEvents();
        shatters.set(tick(engine), graphicsOf(events, OLM_SPOTANIMS.fallingCrystalShatter));
        const projectiles = projectilesOf(events, OLM_SPOTANIMS.fallingCrystal);
        if (projectiles.length > 0) {
          waves.push({
            tick: tick(engine),
            playerStart,
            projectiles,
            shadows: graphicsOf(events, OLM_SPOTANIMS.crystalShadow),
          });
        }
      }
      return { engine, waves: waves.slice(0, waveCount), shatters };
    }

    it('falls every 2 ticks, alternating 1 crystal on the start-of-tick tile with 3, each as recorded (LkQFdwRQ@4011)', () => {
      const firstSingle = HEAD_PHASE_CRYSTAL_WAVES.findIndex((w) => w.crystals.length === 1);
      const recorded = HEAD_PHASE_CRYSTAL_WAVES.slice(firstSingle);
      const { waves, shatters } = headPhaseWaves(5, PACE, recorded.length);

      expect(waves).toHaveLength(recorded.length);
      expect(waves[0].projectiles).toHaveLength(1);
      expect(waves.map((w) => w.tick - waves[0].tick)).toEqual(recorded.map((w) => w.offset - recorded[0].offset));
      expect(waves.map((w) => w.projectiles.length)).toEqual(recorded.map((w) => w.crystals.length));

      waves.forEach((wave, i) => {
        const targets = wave.projectiles.map((p) => tileOf(p.target));
        // A single crystal falls on a player's start-of-tick tile (1,370/1,370 recorded); solo, this player's.
        if (recorded[i].singleOn) expect(targets).toEqual([wave.playerStart]);
        // A triple has one tile in each band, as recorded.
        if (targets.length === 3) {
          expect(recorded[i].crystals.map((c) => tripleBandOf(c.target)).sort()).toEqual([0, 1, 2]);
          expect(targets.map(tripleBandOf).sort()).toEqual([0, 1, 2]);
        }
        for (const [j, p] of wave.projectiles.entries()) {
          const target = targets[j];
          expect(p).toMatchObject(FALLING_CRYSTAL_PROJECTILE);
          expect(chebyshev(sourceTileOf(p), target)).toBe(1);
          expect(wave.shadows.filter((g) => sameTile(tileOf(g.target), target))).toEqual([
            expect.objectContaining({ delayCycles: 0, height: 0 }),
          ]);
          const landTick = wave.tick + recorded[i].crystals[j].land;
          expect(shatters.get(landTick)?.filter((g) => sameTile(tileOf(g.target), target))).toEqual([
            expect.objectContaining({ delayCycles: 0, height: FALLING_CRYSTAL_SHATTER_HEIGHT }),
          ]);
        }
      });
    });

    it('puts each triple on one tile per band, uniformly within the band, never past index 170', () => {
      const seen = TRIPLE_CRYSTAL_BANDS.bands.map(() => new Set<number>());
      let triples = 0;
      for (const seed of [1, 2, 3]) {
        const { waves } = headPhaseWaves(seed, [STAND], 80);
        for (const wave of waves) {
          if (wave.projectiles.length !== 3) continue;
          triples++;
          const targets = wave.projectiles.map((p) => tileOf(p.target));
          expect(targets.map(tripleBandOf).sort()).toEqual([0, 1, 2]);
          for (const [x, y] of targets) {
            const { originX, originY, rowLength } = TRIPLE_CRYSTAL_BANDS;
            seen[tripleBandOf([x, y])].add(rowLength * (y - originY) + (x - originX));
          }
        }
      }
      expect(triples).toBe(120);
      // 120 draws over 57 tiles reach most of each band.
      for (const band of seen) expect(band.size).toBeGreaterThan(40);
    });

    it(`damages the player on its start-of-tick tile when the crystal shatters (${FALLING_CRYSTAL_HIT.source})`, () => {
      const { engine, waves } = headPhaseWaves(5, [STAND], 1);
      const [single] = waves;
      expect(single.projectiles.map((p) => tileOf(p.target))).toEqual([[...STAND]]);
      const crystalHits = engine
        .getState()
        .damageHistory.filter(
          (h) => h.source === 'OlmFallingCrystal' && h.tick <= single.tick + FALLING_CRYSTAL_HIT.offset,
        );
      expect(crystalHits.map((h) => h.tick - single.tick)).toEqual([FALLING_CRYSTAL_HIT.offset]);
    });

    it.todo('lands crystals at + 3 in the stretches where the recordings do (3,288 of 5,438 crystals)');
  });

  describe('Floor tile picker', () => {
    it('aims at the floor the mouth row faces, on either wall', () => {
      for (const x of [38, 27]) {
        for (const row of [42, 44, 46] as const) {
          expect(olmFacedFloorIndexRange([x, row])).toEqual(FACED_FLOOR_INDEX_RANGES[row]);
        }
      }
    });

    it.each([
      ...Object.values(FACED_FLOOR_INDEX_RANGES).flatMap(([lo, hi]) =>
        Array.from({ length: 12 }, (_, i) => [lo, hi, i + 1] as const),
      ),
      [0, 170, 3] as const,
    ])('picks one tile from each stratum of [%i, %i] for %i targets, in index order', (lo, hi, count) => {
      const strata = floorIndexStrata(lo, hi, count);
      // No stratum is empty, and together they never leave the range.
      expect(strata.every(([first, last]) => first <= last && first >= lo && last <= hi)).toBe(true);
      for (const [roll, end] of [
        [0, 0],
        [0.999999, 1],
      ] as const) {
        const tiles = pickStratifiedFloorTiles(lo, hi, count, () => roll);
        expect(tiles.map(floorIndexOf)).toEqual(strata.map((stratum) => stratum[end]));
        expect(tiles.every(([x, y]) => isOlmMainFloorTile(x, y))).toBe(true);
      }
    });

    it('draws the falling crystal triples exactly as one uniform pick from each band of 57 did', () => {
      let state = 7;
      const rolls = Array.from({ length: 300 }, () => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return state / 2 ** 32;
      });
      let next = 0;
      const random = () => rolls[next++];
      for (let triple = 0; triple < 100; triple++) {
        const legacy = TRIPLE_CRYSTAL_BANDS.bands.map(
          ([first], band) => first + Math.floor(rolls[3 * triple + band] * 57),
        );
        expect(pickStratifiedFloorTiles(0, 170, 3, random).map(floorIndexOf)).toEqual(legacy);
      }
    });
  });

  describe('Life Siphon (Head Phase)', () => {
    /** Mage Far on the East wall: the head turns LEFT, the recorded cast's mouth. */
    const MAGE_FAR: Coordinate = [37, 50];

    function standUntilSiphon(engine: SimulationEngine): number {
      for (let t = 0; t < 200; t++) {
        engine.advanceTick([...MAGE_FAR]);
        if (messagesOf(engine.getLastTickEvents()).includes(LIFE_SIPHON_CAST_MESSAGE)) return tick(engine);
      }
      throw new Error('No Life Siphon cast');
    }

    function castSiphon(seed: number) {
      const engine = makeEngine(seed, { olmStartPhase: 'head' });
      engine.setBossHp(400);
      const castTick = standUntilSiphon(engine);
      const castEvents = engine.getLastTickEvents();
      const projectiles = projectilesOf(castEvents, OLM_SPOTANIMS.healSpit);
      const pools = graphicsOf(castEvents, OLM_SPOTANIMS.lifeSiphonPool);
      return { engine, castTick, projectiles, pools };
    }

    it('aims its 2 pools at the floor the head faces, one in each half, in index order', () => {
      const mouthRows = new Set<number>();
      for (const stand of [[30, 37], MAGE_FAR, [35, 44]] as Coordinate[]) {
        for (let seed = 1; seed <= 6; seed++) {
          const engine = makeEngine(seed, { olmStartPhase: 'head' });
          for (let t = 0; t < 160; t++) {
            engine.advanceTick([...stand]);
            const projectiles = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.healSpit);
            if (projectiles.length === 0) continue;
            const mouthRow = sourceTileOf(projectiles[0])[1] as keyof typeof FACED_FLOOR_INDEX_RANGES;
            mouthRows.add(mouthRow);
            const [lo, hi] = FACED_FLOOR_INDEX_RANGES[mouthRow];
            expect(projectiles).toHaveLength(2);
            const pools = projectiles.map((p) => tileOf(p.target));
            expect(isInFloorIndexStrata(pools, lo, hi)).toBe(true);
          }
        }
      }
      expect([...mouthRows].sort()).toEqual([42, 44, 46]);
    });

    it('launches each pool on the recorded flight from the mouth tile, the pool graphic timed to its landing', () => {
      const flights = new Map<number, number>();
      const wanted = LIFE_SIPHON_CAST.pools.map((p) => p.distance);
      for (let seed = 1; seed <= SEED_LIMIT && !wanted.every((d) => flights.has(d)); seed++) {
        const { engine, projectiles, pools } = castSiphon(seed);
        // The recorded cast came from the head turned LEFT; a cast before that turn leaves another mouth.
        if (olmState(engine).headDirection !== 'LEFT') continue;
        expect(projectiles).toHaveLength(2);
        expect(pools).toHaveLength(2);
        for (const p of projectiles) {
          expect(sourceTileOf(p)).toEqual(LIFE_SIPHON_CAST.mouth);
          expect(p).toMatchObject(LIFE_SIPHON_CAST.projectile);
          const tile = tileOf(p.target);
          flights.set(chebyshev(LIFE_SIPHON_CAST.mouth, tile), p.endDelayCycles);
          const pool = pools.filter((g) => sameTile(tileOf(g.target), tile));
          expect(pool).toEqual([expect.objectContaining({ delayCycles: p.endDelayCycles, height: 0 })]);
        }
      }
      const missing = wanted.filter((d) => !flights.has(d));
      if (missing.length > 0) throw new Error(`No seed in 1..${SEED_LIMIT} puts a pool at distance ${missing}`);
      for (const { distance, endDelayCycles } of LIFE_SIPHON_CAST.pools) {
        expect(flights.get(distance), `distance ${distance}`).toBe(endDelayCycles);
      }
    });

    it(`resolves on the recorded tick, sapping a player off both pools and healing the head (${LIFE_SIPHON_CAST.source})`, () => {
      let cast: ReturnType<typeof castSiphon> | null = null;
      for (let seed = 1; seed <= SEED_LIMIT && !cast; seed++) {
        const candidate = castSiphon(seed);
        if (!candidate.pools.some((g) => sameTile(tileOf(g.target), MAGE_FAR))) cast = candidate;
      }
      if (!cast) throw new Error(`No seed in 1..${SEED_LIMIT} casts a Life Siphon with neither pool on ${MAGE_FAR}`);
      const { engine, castTick } = cast;
      const poolTiles = cast.pools.map((g) => tileOf(g.target));
      const { offPool, resolveOffset } = LIFE_SIPHON_CAST;

      const byOffset = [engine.getLastTickEvents(), ...walk(engine, MAGE_FAR, resolveOffset - 1)];
      // The recorded player's HP going into the resolution tick (infinite health holds it there).
      const player = (Reflect.get(engine, 'worldState') as WorldState).getPlayer();
      if (!player) throw new Error('No player');
      player.vitals.hp = offPool.hpBefore;
      byOffset.push(...walk(engine, MAGE_FAR, 1));

      const resends = byOffset.flatMap((events, k) =>
        k > 0 && graphicsOf(events, OLM_SPOTANIMS.lifeSiphonPool).length > 0 ? [k] : [],
      );
      expect(resends).toEqual(LIFE_SIPHON_CAST.poolResendOffsets);
      for (const k of resends) {
        expect(
          graphicsOf(byOffset[k], OLM_SPOTANIMS.lifeSiphonPool).map((g) => [tileOf(g.target), g.delayCycles]),
        ).toEqual(poolTiles.map((tile) => [tile, 0]));
      }

      const siphonHits = engine
        .getState()
        .damageHistory.filter((h) => h.source === 'OlmLifeSiphon')
        .map((h) => ({ offset: h.tick - castTick, hpBefore: h.hpBefore, damage: h.baseDamage }));
      expect(siphonHits).toEqual([{ offset: resolveOffset, hpBefore: offPool.hpBefore, damage: offPool.damage }]);
      const resolveEvents = byOffset[resolveOffset];
      expect(messagesOf(resolveEvents)).toContain(LIFE_SIPHON_HIT_MESSAGE);
      const headHeals = resolveEvents.flatMap((ev) =>
        isCoreEvent(ev, 'hitsplat_spawned') && ev.targetId === OLM_HEAD_ACTOR_ID && ev.hitsplatType === 'heal'
          ? [ev.amount]
          : [],
      );
      expect(headHeals).toEqual([offPool.headHeal]);
    });

    it(`spares a player whose start-of-tick tile is a pool (${LIFE_SIPHON_CAST.onPool.source})`, () => {
      const { engine, castTick, pools } = castSiphon(1);
      const [pool] = pools.map((g) => tileOf(g.target)).sort((a, b) => chebyshev(a, MAGE_FAR) - chebyshev(b, MAGE_FAR));
      walk(engine, pool, LIFE_SIPHON_CAST.resolveOffset - 1);
      expect(position(engine)).toEqual(pool);
      const [events] = walk(engine, pool, 1);
      expect(tick(engine)).toBe(castTick + LIFE_SIPHON_CAST.resolveOffset);
      expect(messagesOf(events)).not.toContain(LIFE_SIPHON_HIT_MESSAGE);
      expect(engine.getState().damageHistory.some((h) => h.source === 'OlmLifeSiphon')).toBe(false);
    });

    it.todo(
      `re-sends the pools at + 2 and + 5 (and resolves at + 8) where crystals land at + 3, as ${LIFE_SIPHON_OTHER_PATTERN.source} does (7 views)`,
    );
  });

  describe('Head Phase opening', () => {
    it('opens on one 2-tick heartbeat: the final stand message with a 1-crystal wave on an action beat, 3 between', () => {
      for (const opening of HEAD_PHASE_OPENINGS) {
        expect(opening.firstWaveCrystals, opening.source).toBe(opening.onActionBeat ? 1 : 3);
      }
    });

    /**
     * P3 with the mage hand down: the lance kills the Left Claw, the last claw (its HP lowered only to
     * shorten the setup; the kill is a real hit through the engine's defeat handling). Returns the tick of
     * its fall seq, the head's attack ticks (Olm's 4-tick beat), and per tick from the fall the
     * final stand message and the crystals launched.
     */
    function finalStand(seed: number) {
      const mechanics: Partial<MechanicsConfig> = { olmStartPhase: '3', olmMageHandDead: true, olmSpecials: false };
      const engine = makeEngine(seed, mechanics);
      engine.setEquipment({ weapon: 22978 });
      engine.setSelectedAttackStyleIndex(0);
      const at: Coordinate = [37, 40];
      const claw = (Reflect.get(engine, 'worldState') as WorldState).getNpc(OLM_LEFT_CLAW_ACTOR_ID);
      if (!claw) throw new Error('No Left Claw');
      claw.vitals.hp = 40;
      const attacks: number[] = [];
      const record = () => {
        if (headAttackedThisTick(engine)) attacks.push(tick(engine));
      };
      let fallTick = -1;
      let dead = false;
      for (let t = 0; t < 200 && fallTick < 0; t++) {
        // Starting the attack on a seed-dependent tick moves the kill against Olm's heartbeat.
        if (!dead && t >= seed % 4 && engine.getAttackTarget() === null) engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
        engine.advanceTick([...at]);
        record();
        const { leftClaw } = olmState(engine);
        if (leftClaw.state === 'defeated' && !dead) {
          dead = true;
          engine.setAttackTarget(null);
        }
        // The fall seq starts with the claw's death processing: the death tick or the next.
        if (leftClaw.seqId === OLM_SEQS.leftClaw.fall && leftClaw.seqStartTick === tick(engine))
          fallTick = tick(engine);
      }
      if (fallTick < 0) throw new Error(`Seed ${seed}: the Left Claw did not fall in 200 ticks`);
      // Specials off kept the claw still for the kill; Head Phase crystals need them on.
      engine.setMechanicsConfig({
        infiniteHealth: true,
        infiniteStamina: true,
        olmAttacks: true,
        olmSide: 'east',
        infinitePrayer: true,
        ...mechanics,
        olmSpecials: true,
      });
      const byOffset: { message: boolean; crystals: number; headPhase: boolean; lifeSiphon: boolean }[] = [];
      for (let k = 0; k <= 8; k++) {
        const [events] = k === 0 ? [engine.getLastTickEvents()] : walk(engine, at, 1);
        byOffset.push({
          message: messagesOf(events).includes(HEAD_PHASE_MESSAGE),
          crystals: projectilesOf(events, OLM_SPOTANIMS.fallingCrystal).length,
          headPhase: olmState(engine).phase === 'head',
          lifeSiphon: messagesOf(events).includes(LIFE_SIPHON_CAST_MESSAGE),
        });
      }
      const beat = attacks[0];
      if (beat === undefined) throw new Error(`Seed ${seed}: the head did not attack before the kill`);
      // The first heartbeat (the head's beat, every 2 ticks) at least 3 ticks after the fall.
      const delay = (fallTick + 3 - beat) % 2 === 0 ? 3 : 4;
      const onActionBeat = (fallTick + delay - beat) % 4 === 0;
      return { delay, onActionBeat, byOffset };
    }

    it('enters the Head Phase, message and first wave together, on the first heartbeat at least 3 ticks after the last claw falls', () => {
      // Every recorded (delay from the fall seq, first wave) pair: (3, 3), (3, 1), (4, 3) and (4, 1).
      const recorded = new Set(HEAD_PHASE_OPENINGS.map((o) => `${-o.lastClawFall},${o.firstWaveCrystals}`));
      const seen = new Set<string>();
      for (let seed = 1; seed <= SEED_LIMIT && seen.size < recorded.size; seed++) {
        const { delay, onActionBeat, byOffset } = finalStand(seed);
        expect(
          byOffset.flatMap(({ message }, k) => (message ? [k] : [])),
          `seed ${seed}`,
        ).toEqual([delay]);
        expect(
          byOffset.findIndex(({ crystals }) => crystals > 0),
          `seed ${seed}`,
        ).toBe(delay);
        expect(byOffset[delay].crystals, `seed ${seed}`).toBe(onActionBeat ? 1 : 3);
        // Still P3 through the wait.
        expect(byOffset.map((o) => o.headPhase)).toEqual(byOffset.map((_, k) => k >= delay));
        seen.add(`${delay},${byOffset[delay].crystals}`);
      }
      expect([...seen].sort()).toEqual([...recorded].sort());
    });

    it("lets the final stand tick's head action be a Head Phase one, a Life Siphon (NGECvgVC@5261)", () => {
      let opening: ReturnType<typeof finalStand> | null = null;
      for (let seed = 1; seed <= SEED_LIMIT && !opening; seed++) {
        const run = finalStand(seed);
        // No Life Siphon in P3, so none before the final stand.
        expect(run.byOffset.slice(0, run.delay).some((o) => o.lifeSiphon)).toBe(false);
        if (run.byOffset[run.delay].lifeSiphon) opening = run;
      }
      if (!opening) throw new Error(`No seed in 1..${SEED_LIMIT} casts Life Siphon on the final stand tick`);
      expect(opening.onActionBeat).toBe(true);
      expect(opening.byOffset[opening.delay]).toMatchObject({ message: true, crystals: 1, headPhase: true });
    });
  });
});
