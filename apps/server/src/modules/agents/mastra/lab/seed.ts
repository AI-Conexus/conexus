import { readFile } from 'node:fs/promises'
import { parseDatasetFile, syncDataset } from '@conexus/evals'
import type { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'

// Resolved by the package's export, so the built image finds it too.
const FIXTURE = new URL(import.meta.resolve('@conexus/evals/fixtures/smoke.dataset.json'))

/** Puts the questions into the Lab's dataset; the same file again adds nothing. */
export async function seedQuestions(mastra: Mastra) {
  const fixture = z
    .object({ dataset: z.unknown() })
    .parse(JSON.parse(await readFile(FIXTURE, 'utf8')))
  return syncDataset(mastra, parseDatasetFile(fixture.dataset))
}
