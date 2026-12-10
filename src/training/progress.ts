/**
 * Solo drill progress, per Tech: facts only, with no target or mastery. Stored apart from tutorial
 * step progress (`src/tutorial/persistence.ts`) and written once per judged unit: a closed cycle in
 * open-ended practice (`practicesOpenEnded`), else a whole attempt's terminal verdict. Counts only:
 * no run of passes is kept.
 *
 * Every entry is tied to the goal version it was earned under. An entry saved under another version
 * reads as absent and is replaced by the next write, so a materially changed task starts from zero.
 *
 * Reads are synchronous and cheap, like tutorial progress: React consumers read during render, and a
 * component that writes or resets re-renders itself afterward.
 */
import { deleteSetting, loadSetting, saveSetting } from '../util/storage';

export const TRAINING_PROGRESS_KEY = 'osrs-training-progress';

/** Bumped when the stored shape changes; a store in any other format reads as empty. */
const STORE_VERSION = 1;

export interface TechProgress {
  /** The Tech goal version these counts were earned under. */
  readonly goalVersion: number;
  /** Judged units recorded. */
  readonly attempts: number;
  /** Of those, the clean passes. */
  readonly successes: number;
}

export interface SoloVerdict {
  readonly techId: string;
  readonly goalVersion: number;
  readonly passed: boolean;
}

interface StoredProgress {
  version: number;
  techs: Record<string, TechProgress>;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** A stored entry's counts. A field an older build stored (a best streak) is read past and not kept. */
function parseEntry(value: unknown): TechProgress | null {
  if (typeof value !== 'object' || value === null) return null;
  const { goalVersion, attempts, successes } = value as Record<string, unknown>;
  if (!isCount(goalVersion) || !isCount(attempts) || !isCount(successes)) return null;
  if (successes > attempts) return null;
  return { goalVersion, attempts, successes };
}

/** The valid stored entries, whatever their goal version. Anything foreign or malformed is dropped. */
function loadEntries(): Map<string, TechProgress> {
  const entries = new Map<string, TechProgress>();
  const stored = loadSetting<unknown>(TRAINING_PROGRESS_KEY);
  if (typeof stored !== 'object' || stored === null) return entries;
  const { version, techs } = stored as Record<string, unknown>;
  if (version !== STORE_VERSION || typeof techs !== 'object' || techs === null || Array.isArray(techs)) {
    return entries;
  }
  for (const [techId, value] of Object.entries(techs)) {
    const entry = parseEntry(value);
    if (entry) entries.set(techId, entry);
  }
  return entries;
}

function saveEntries(entries: ReadonlyMap<string, TechProgress>): void {
  const stored: StoredProgress = { version: STORE_VERSION, techs: Object.fromEntries(entries) };
  saveSetting(TRAINING_PROGRESS_KEY, stored);
}

function assertCount(name: string, value: number): void {
  if (!isCount(value)) throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
}

/** The Tech's progress under `goalVersion`, or null if none was recorded under that version. */
export function loadTechProgress(techId: string, goalVersion: number): TechProgress | null {
  const entry = loadEntries().get(techId);
  return entry?.goalVersion === goalVersion ? entry : null;
}

/**
 * Progress for each Tech in `goalVersions` (Tech id to its current goal version) that has some under
 * that version. Stored entries for other versions or other Techs are left out.
 */
export function loadAllTechProgress(goalVersions: ReadonlyMap<string, number>): Map<string, TechProgress> {
  const current = new Map<string, TechProgress>();
  for (const [techId, entry] of loadEntries()) {
    if (goalVersions.get(techId) === entry.goalVersion) current.set(techId, entry);
  }
  return current;
}

/** Records one judged unit's verdict and returns the Tech's progress after it. */
export function recordSoloVerdict({ techId, goalVersion, passed }: SoloVerdict): TechProgress {
  assertCount('goalVersion', goalVersion);
  const entries = loadEntries();
  const previous = entries.get(techId);
  const base = previous?.goalVersion === goalVersion ? previous : null;
  const next: TechProgress = {
    goalVersion,
    attempts: (base?.attempts ?? 0) + 1,
    successes: (base?.successes ?? 0) + (passed ? 1 : 0),
  };
  entries.set(techId, next);
  saveEntries(entries);
  return next;
}

export function resetTechProgress(techId: string): void {
  const entries = loadEntries();
  if (!entries.delete(techId)) return;
  saveEntries(entries);
}

export function resetAllTechProgress(): void {
  deleteSetting(TRAINING_PROGRESS_KEY);
}
