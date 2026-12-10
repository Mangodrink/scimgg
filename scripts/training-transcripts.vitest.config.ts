/**
 * Writes the training lessons' transcripts (`src/training/__tests__/transcripts/`): every shipped
 * Tech played in the test host in each mode, with what the learner is shown tick by tick, and a
 * summary. A manual audit aid kept out of `npm test`: it writes files and takes a minute or two.
 *
 *   npx vitest run --config scripts/training-transcripts.vitest.config.ts
 *
 * `TRAINING_TRANSCRIPTS_DIR` sets the output folder (default: `scimgg-training-transcripts` under the
 * operating system's temp directory; the run prints it), `TRAINING_TRANSCRIPTS_ONLY` a comma-separated
 * list of Tech ids.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from '../vite.config';

const root = fileURLToPath(new URL('..', import.meta.url));

export default defineConfig((env) =>
  mergeConfig(viteConfig(env), {
    root,
    test: {
      include: ['src/training/__tests__/transcripts/lessonTranscripts.check.ts'],
      maxWorkers: 1,
      fileParallelism: false,
      testTimeout: 10 * 60_000,
      hookTimeout: 5 * 60_000,
    },
  }),
);
