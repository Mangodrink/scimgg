import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// These characters fell back in all three RuneScape UI faces in the in-app font coverage probe.
const unsupported = /[’‹›→←▸✕…]/u;

it('keeps fallback glyphs out of Training chrome, including JSX and interpolated copy', () => {
  for (const path of [
    'src/components/TutorialPickerModal.tsx',
    ...[
      'TrainingStrip.tsx',
      'Results.tsx',
      'stripModel.ts',
      'Transport.tsx',
      'CycleBar.tsx',
      'TrainingAuthoring.tsx',
    ].map((name) => `src/training/components/${name}`),
  ]) {
    const source = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    expect(source, path).not.toMatch(unsupported);
  }
});
