/**
 * The pure encounter identity catalog: every kind the product knows, its variant
 * relationship, its public URL slug, and whether it is registered in production.
 *
 * This is the ONE place a kind's identity lives. The URL slug table derives from it
 * directly (`./slugs.ts`); the simulation registry ({@link ./registry}), the
 * presentation manifest ({@link ./presentationModules}) and the
 * lobby metadata are maintained by hand and PINNED to it by `encounterModules.test.ts` —
 * flipping an entry here does not edit them, it turns every leftover reference into a
 * test failure.
 *
 * Pure data: importable from core, Node scripts, and the browser alike.
 * Runtime imports of encounter implementations, render, or UI code are forbidden
 * here — `import type` is the ceiling.
 */
import type { YamaEncounterKind } from './yamaP3/contracts';

export interface EncounterCatalogEntry {
  /** Base encounter kind. Variants list their kinds in {@link variantKinds}. */
  readonly kind: string;
  /** Variant kinds owned by this base kind (Yama's contracts). Empty when the fight has none. */
  readonly variantKinds: readonly string[];
  /**
   * URL slug for the base kind's route.
   * `null` for surfaces that must never be publicly routed (the lobby).
   */
  readonly slug: string | null;
  /**
   * Whether this kind ships in the production manifests. `false` removes it from the
   * derived slug table directly and makes any remaining registry, presentation,
   * or lobby reference a test failure. Flipping it to `true` without adding
   * the manifest entries fails those same tests rather than shipping a dead portal.
   */
  readonly registered: boolean;
  /**
   * Routable by direct URL only; omitted from every discovery surface (the encounter picker, the
   * quick search, the training courses, lobby statues and portals). For encounters not ready for
   * release: they stay registered, so their route, replays, saved setups and loadouts keep working.
   * Applies to the variants too. See {@link isEncounterListed}.
   */
  readonly unlisted?: true;
  /**
   * Alias kinds that resolve to this encounter (Zuk is wave 69 of the Inferno). A retired kind has
   * no factory and is never live: fresh entry, saved loadouts and routes resolve it here
   * ({@link canonicalEncounterKind}); where it enters is the owning module's business
   * (`EncounterCoreModule.retiredEntries`). Recordings of a retired kind play back in this
   * encounter's scene.
   */
  readonly retiredKinds?: readonly RetiredEncounterKind[];
  /**
   * Replay epoch of this fight and its variants, a positive integer. Bump it when a change to this
   * encounter alone can alter what its recorded inputs reconstruct: its older recordings then play
   * back without takeover, while every other encounter's still take over. Shared rules bump
   * `ENGINE_RUN_BOOTSTRAP_VERSION` instead. See docs/agent-reference.md#replay-compatibility.
   */
  readonly replayVersion: number;
  /**
   * Former public slugs of this live kind (`/sol-heredit` before the Colosseum became `/colosseum`),
   * still accepted on entry but never generated. Unlike a retired kind, no saved data or recording
   * names one. Where each enters is the owning module's business (`EncounterCoreModule.legacySlugEntries`).
   */
  readonly legacySlugs?: readonly string[];
}

export interface RetiredEncounterKind {
  readonly kind: string;
  /** Its former public slug, when it differs from the owning encounter’s slug. */
  readonly slug?: string;
}

const YAMA_VARIANT_KINDS = [
  'yama_p3_divine',
  'yama_p3_forfeit_breath',
  'yama_p3_sensory',
  'yama_p3_bloodied',
  'yama_p3_glyphic',
] as const satisfies readonly YamaEncounterKind[];

export const DUKE_KIND = 'duke';
export const LEGACY_DUKE_KIND = 'duke_practice';
export const LEVIATHAN_KIND = 'leviathan';
export const VARDORVIS_KIND = 'vardorvis';
export const BANDOS_KIND = 'bandos';

export const ENCOUNTER_CATALOG: readonly EncounterCatalogEntry[] = [
  // 2: the `set-opening-style` command (a recorded encounter command) was removed. 1 plays back only.
  // 3: phase-3 Yama spawns under an open-ended bind that Break Shackles releases into pursuit, and a
  // bound Yama no longer draws from `pursuitRng` (a sensory-clouding Yama held by a timed bind with
  // the player underneath used to). 2 plays back only.
  { kind: 'yama_p3', variantKinds: YAMA_VARIANT_KINDS, slug: 'yama', registered: true, replayVersion: 3 },
  // 3: six statues (Vardorvis added), respaced, so the blocked tiles around them moved. 1 and 2 play
  // back only.
  // 4: adding the Leviathan moved the statue blockers. The old brazier tiles are walkable again.
  // Versions 1-3 play back only.
  // 5: adding General Graardor moved the statue blockers and opened the central aisle north. Versions
  // 1-4 play back only.
  { kind: 'lobby', variantKinds: [], slug: null, registered: true, replayVersion: 5 },
  // 2: the Fortis Colosseum waves before Sol, the Quartet warbander leaving at its death sequence + 3
  // and exploding with Volatility, molten pools, and a tick-zero start-wave edit rebuilding the opening
  // and its default modifiers; 1 plays back only.
  {
    kind: 'sol_heredit',
    variantKinds: [],
    slug: 'colosseum',
    registered: true,
    legacySlugs: ['sol-heredit'],
    // 4: Colosseum NPCs take turns in server index order, bees teleport from their death sequence,
    // colossi and the Manticore wait a tick after stepping out from under the player, and warband
    // and Minotaur melee lands only if swung while alive. Version 3 plays back only.
    replayVersion: 4,
  },
  {
    kind: 'inferno',
    variantKinds: [],
    slug: 'inferno',
    registered: true,
    retiredKinds: [{ kind: 'zuk', slug: 'zuk' }],
    replayVersion: 1,
  },
  {
    kind: DUKE_KIND,
    variantKinds: [],
    slug: 'awakened-duke',
    registered: true,
    retiredKinds: [{ kind: LEGACY_DUKE_KIND }],
    // 2: Freezing Gaze cover is one row deep behind each pillar. Version 1 plays back only.
    // 3: gas flares hit 25–27, an off-row basic is melee 18 times in 55 from its own seeded stream,
    // each bolt is rolled at its windup, each orb's side is rolled when its warning starts, and Duke
    // can be poisoned. Version 2 plays back only.
    // 4: Always Bile respects the bile HP threshold. Version 3 plays back only.
    replayVersion: 4,
  },
  { kind: 'zulrah', variantKinds: [], slug: 'zulrah', registered: true, replayVersion: 2 },
  { kind: LEVIATHAN_KIND, variantKinds: [], slug: 'awakened-leviathan', registered: true, replayVersion: 1 },
  { kind: VARDORVIS_KIND, variantKinds: [], slug: 'awakened-vardorvis', registered: true, replayVersion: 2 },
  { kind: 'great_olm', variantKinds: [], slug: 'olm', registered: true, unlisted: true, replayVersion: 4 },
  {
    kind: BANDOS_KIND,
    variantKinds: [],
    slug: 'bandos',
    registered: true,
    // 2: the sergeants fight on after Graardor dies, and the fight is won once all four are dead.
    // Version 1 plays back only.
    replayVersion: 2,
  },
];

const ENTRY_BY_KIND: ReadonlyMap<string, EncounterCatalogEntry> = new Map(
  ENCOUNTER_CATALOG.flatMap((entry) => [entry.kind, ...entry.variantKinds].map((kind) => [kind, entry] as const)),
);

const CANONICAL_BY_RETIRED_KIND: ReadonlyMap<string, string> = new Map(
  ENCOUNTER_CATALOG.flatMap((entry) =>
    (entry.retiredKinds ?? []).map((retired) => [retired.kind, entry.kind] as const),
  ),
);

/** Every retired kind with the live kind that owns it. */
export const RETIRED_ENCOUNTER_KINDS: readonly { readonly retired: RetiredEncounterKind; readonly kind: string }[] =
  ENCOUNTER_CATALOG.flatMap((entry) => (entry.retiredKinds ?? []).map((retired) => ({ retired, kind: entry.kind })));

/** The live kind a retired kind belongs to (`zuk` → `inferno`); any other kind unchanged. */
export function canonicalEncounterKind(kind: string): string {
  return CANONICAL_BY_RETIRED_KIND.get(kind) ?? kind;
}

/**
 * Folds each retired kind's entry of a persisted per-encounter map into the kind that owns it
 * and drops the retired key. `merge(owned, retired)` combines the two; where both set the same
 * thing the retired kind's value should win, the policy saved loadouts and mechanics follow. Pass
 * an already-normalized map so the result never depends on the stored property order.
 * Idempotent: the result has no retired keys left, so a second pass reports nothing moved.
 */
export function consolidateRetiredEncounterKinds<T>(
  map: Readonly<Record<string, T>>,
  merge: (owned: T | undefined, retired: T) => T,
): { readonly map: Record<string, T>; readonly consolidated: boolean } {
  const next: Record<string, T> = { ...map };
  let consolidated = false;
  for (const { retired, kind } of RETIRED_ENCOUNTER_KINDS) {
    const saved = next[retired.kind];
    if (saved === undefined) continue;
    next[kind] = merge(next[kind], saved);
    delete next[retired.kind];
    consolidated = true;
  }
  return { map: next, consolidated };
}

export function isRetiredEncounterKind(kind: string): boolean {
  return CANONICAL_BY_RETIRED_KIND.has(kind);
}

/**
 * The kind that owns `kind`: a variant resolves to its parent, a retired kind to the encounter it
 * is now part of, a base encounter to itself.
 *
 * A variant is the same fight in the same arena, so anything keyed by encounter (tile packs,
 * training courses, encounter commands) should answer for the parent rather than miss on the
 * variant's own kind. Zuk's practice commands keep their `encounter: 'zuk'` namespace and reach the
 * Inferno through this.
 */
export function baseEncounterKind(kind: string): string {
  const canonical = canonicalEncounterKind(kind);
  return ENTRY_BY_KIND.get(canonical)?.kind ?? canonical;
}

/**
 * The replay epoch a live kind records under: its base encounter's `replayVersion`, so a variant
 * shares its parent's. Null for a retired or unknown kind, which is deliberately not resolved to
 * the encounter that now owns it: its recordings were made by a different fight.
 */
export function encounterReplayVersion(kind: string): number | null {
  return ENTRY_BY_KIND.get(kind)?.replayVersion ?? null;
}

/**
 * Whether `kind` may be offered as a choice anywhere (picker, quick search, training, lobby): false
 * for a kind, variant or retired alias whose catalog entry is {@link EncounterCatalogEntry.unlisted}.
 * A kind outside the catalog is not withheld by it, so this answers true.
 */
export function isEncounterListed(kind: string): boolean {
  return !ENTRY_BY_KIND.get(canonicalEncounterKind(kind))?.unlisted;
}

/** Every kind the production simulation registry must carry: registered bases and their variants. */
export const REGISTERED_CATALOG_KINDS: readonly string[] = ENCOUNTER_CATALOG.filter(
  (entry) => entry.registered,
).flatMap((entry) => [entry.kind, ...entry.variantKinds]);
