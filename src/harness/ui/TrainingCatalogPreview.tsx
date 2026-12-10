import { useState } from 'react';
import { TutorialPickerModal } from '../../components/TutorialPickerModal';
import { type TrainingFight, trainingFights } from '../../components/trainingCourses';
import type { TechListing } from '../../training/sessionView';

// Display data only, not Techs: no run, registry entry, storage or encounter setup is created.
const names = [
  'The Inferno',
  'Fortis Colosseum',
  'Vardorvis',
  'Zulrah',
  'The Whisperer',
  'The Leviathan',
  'The Nightmare of Ashihama',
  'Chambers of Xeric: Challenge Mode',
  'The Corrupted Gauntlet',
  'Tombs of Amascut',
  'Theatre of Blood',
  'Great Olm',
  'The Maiden of Sugadinti',
  'Pestilent Bloat',
  'Nylocas Vasilias',
  'Sotetseg',
  'Xarpus',
  'Verzik Vitur',
  'Akkha',
  'Ba-Ba',
  'Kephri',
  'Zebak',
  'The Wardens',
  'Commander Zilyana',
  'General Graardor',
  'Kree’arra',
  'K’ril Tsutsaroth',
  'Alchemical Hydra',
  'Cerberus',
  'Corporeal Beast',
  'Dagannoth Kings',
  'Kalphite Queen',
  'Phantom Muspah',
  'Abyssal Sire',
  'Grotesque Guardians',
  'Phosani’s Nightmare',
  'Vorkath',
  'Zalcano',
  'Yama',
  'Duke Sucellus',
];
const stages = ['Opening waves', 'Range and mage waves', 'Jad', 'Triple Jads', 'Zuk'];
const path = [
  'Choose a starting tile',
  'Move into cover',
  'Find a safe target',
  'Change protection prayers',
  'Return to the pillar',
  'Separate the attackers',
  'Reposition between waves',
  'Read Jad’s attacks',
  'Pick up the healers',
  'Alternate between Jads',
  'Follow the shield',
  'Reach the last healers',
];
function listing(
  id: string,
  title: string,
  about: string,
  purpose: TechListing['purpose'],
  topic: string | null = null,
): TechListing {
  return { id, title, about, purpose, topic, buildsOn: null, progress: null, unit: 'attempt', summary: null };
}
const longLessons = [
  ...path.map((title, i) => ({
    ...listing(`fixture-path-${i}`, title, `${title} during the wave sequence.`, 'learn'),
    buildsOn: i ? `fixture-path-${i - 1}` : null,
  })),
  listing('fixture-waves', 'The whole fight', 'Play through the waves together.', 'fight'),
  ...stages.flatMap((stage, i) =>
    ['Opening position', 'Prayer switches', 'Target order', 'Recovery after a miss'].map((move, j) =>
      listing(`fixture-topic-${i}-${j}`, move, `Work on ${move.toLowerCase()} during ${stage}.`, 'drill', stage),
    ),
  ),
];

export function stressFights(count: 12 | 40): TrainingFight[] {
  // Include today's real fight, not the entire future catalog: the stress size stays fixed.
  const real = trainingFights().filter((f) => f.id === 'yama_p3');
  return [
    ...real,
    ...names.slice(0, count - real.length).map((title, i) => ({
      id: `fixture-${i}`,
      title,
      summary:
        i === 0
          ? 'Work through the waves, triple Jads and Zuk.'
          : i === 1
            ? 'Practice the waves and the fight with Sol Heredit.'
            : 'Practice positioning and the opening attacks.',
      keywords: i === 0 ? 'Waves 1–68 TzKal-Zuk' : i === 1 ? 'Sol Heredit' : '',
      topicLines: {},
      lessons: () =>
        i === 0
          ? longLessons
          : [listing(`fixture-single-${i}`, 'Opening position', 'Find your starting tile for the fight.', 'drill')],
    })),
  ];
}

export type CatalogPage = 'home' | 'fight' | 'dock' | 'preview' | 'single';
export function TrainingCatalogPreview({ count, page }: { count: 12 | 40; page: CatalogPage }) {
  const [fights] = useState(() => stressFights(count));
  const [open, setOpen] = useState(true);
  return (
    <TutorialPickerModal
      open={open}
      fights={fights}
      initialCourseId={page === 'home' ? null : page === 'single' ? 'fixture-7' : 'fixture-0'}
      dock={page === 'dock' || page === 'preview' ? { right: 0 } : null}
      previewTechId={page === 'preview' ? 'fixture-path-0' : null}
      onClose={() => setOpen(false)}
      onStart={() => {}}
      onStartTech={() => {}}
    />
  );
}
