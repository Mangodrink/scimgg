import { baseEncounterKind } from '../encounters/catalog';
import { encounterPresentationModuleForKind } from '../encounters/presentationModules';
import { encounterRegistry } from '../encounters/registry';
import { TECHS } from '../training/catalog';
import type { Tech } from '../training/model';
import { listTechs, type TechListing, topicOrder } from '../training/sessionView';

/** The chooser reads a fight's lessons on entry, so current practice facts are not cached with its name. */
export interface TrainingFight {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  keywords: string;
  topicLines: Readonly<Record<string, string>>;
  topicOrder?: readonly string[];
  lessons: () => readonly TechListing[];
}

let catalog: readonly TrainingFight[] | undefined;
/** One row per trained base fight, in the same descriptor order as Encounters. Never index untrained contracts. */
export function trainingFights(): readonly TrainingFight[] {
  if (catalog) return catalog;
  const byKind = new Map<string, Tech[]>();
  for (const tech of TECHS) {
    const kind = baseEncounterKind(tech.situation.encounter);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind)!.push(tech);
  }
  catalog = encounterRegistry.getRegisteredKinds().flatMap((id) => {
    const techs = byKind.get(id);
    const desc = encounterRegistry.getDescriptor(id);
    if (!techs || !desc) return [];
    const meta = encounterPresentationModuleForKind(id)?.presentation;
    const kinds = [...new Set(techs.map((t) => t.situation.encounter))];
    const copy = techs.map((t) => t.situation.trainingMenu);
    const subtitles = new Set(copy.map((c) => c?.subtitle));
    const summaries = new Set(copy.map((c) => c?.summary));
    const contracts = desc.variants?.filter((v) => kinds.includes(v.encounterKind));
    return [
      {
        id,
        title: meta?.title ?? desc.displayName,
        // A single phase's billing must not describe a whole multi-stage course.
        subtitle: subtitles.size === 1 ? copy[0]?.subtitle : undefined,
        summary: summaries.size === 1 && copy[0]?.summary ? copy[0].summary : (meta?.blurb ?? desc.description),
        keywords: [
          desc.displayName,
          desc.description,
          meta?.tagline,
          ...subtitles,
          ...summaries,
          ...(contracts?.map((v) => `${v.name} ${v.subtitle}`) ?? []),
        ].join(' '),
        topicLines: Object.fromEntries(copy.flatMap((c) => Object.entries(c?.topics ?? {}))),
        topicOrder: [...new Set(kinds.flatMap((kind) => topicOrder(techs, kind)))],
        lessons: () => kinds.flatMap((kind) => listTechs(techs, kind)),
      },
    ];
  });
  return catalog;
}

export function trainingCourseForEncounterKind(kind: string | null | undefined) {
  return kind ? trainingFights().find((f) => f.id === baseEncounterKind(kind)) : undefined;
}

/**
 * Whether an encounter offers training: a Tech for exactly this kind. A contract stays distinct:
 * the base fight's lessons do not teach a selected contract.
 */
export function hasTrainingForEncounter(kind: string): boolean {
  return TECHS.some((tech) => tech.situation.encounter === kind);
}

/** A player's problem is the index entry. Only the layered path is a sequence, never a prerequisite. */
export function trainingIndex(techs: readonly TechListing[], order: readonly string[] = []) {
  const learn = techs.filter((tech) => tech.purpose === 'learn');
  const ids = new Set(learn.map((tech) => tech.id));
  function descendants(tech: TechListing): TechListing[] {
    return [tech, ...learn.filter((next) => next.buildsOn === tech.id).flatMap(descendants)];
  }
  const path = learn.filter((tech) => !tech.buildsOn || !ids.has(tech.buildsOn)).flatMap(descendants);
  const fights = techs.filter((t) => t.purpose === 'fight');
  const topics = new Map<string, TechListing[]>();
  for (const t of techs) {
    if (t.purpose === 'learn' || t.purpose === 'fight') continue;
    const label = t.topic ?? '';
    if (!topics.has(label)) topics.set(label, []);
    topics.get(label)!.push(t);
  }
  const orderedTopics = new Map(
    [...new Set([...order, ...topics.keys()])]
      .filter((label) => topics.has(label))
      .map((label) => [label, topics.get(label)!]),
  );
  return { path, fights, topics: orderedTopics, suggested: path.find((t) => !t.progress?.attempts) ?? fights[0] };
}
