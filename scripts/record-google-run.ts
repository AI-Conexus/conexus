// Two rules of the command `scripts/record-connector.ts` for the Google sessions, kept apart so that
// a test can reach them: which `--case` a connector takes, and how recordings are saved.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { Recording } from './record-google-swap-kit.ts'

const GmailCase = z.enum(['pagetoken-2h', 'pagetoken-24h'])

/** `--case` is the follow-up step of Gmail and nothing else; it never goes with `--swap`. */
export function assertCaseFits(a: Readonly<{ connector: string; case?: string; swap: boolean }>) {
  if (a.case === undefined || a.connector === 'mercado-livre') return
  if (a.swap) throw new Error('--case does not go with --swap.')
  if (a.connector === 'gmail') GmailCase.parse(a.case)
  else throw new Error(`${a.connector} takes no --case.`)
}

/**
 * Saves the recordings of one session. With `clear` the folder is emptied of recordings first: a case
 * that the new session lacks must not stay beside ids invented for another run. Only a connector with
 * one session asks for it; the Agenda's folder holds the recordings of two.
 */
export function saveRecordings(
  folder: string,
  recordings: readonly Recording[],
  clear: boolean,
): number {
  mkdirSync(folder, { recursive: true })
  if (clear && recordings.length > 0)
    for (const name of readdirSync(folder).filter((one) => one.endsWith('.json')))
      rmSync(join(folder, name))
  for (const recording of recordings)
    writeFileSync(join(folder, `${recording.case}.json`), `${JSON.stringify(recording, null, 2)}\n`)
  return recordings.length
}
