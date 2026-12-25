// The recorded bodies of a connector, one JSON file a case beside it: what a double answers, and
// what a refusal is matched against.
import { readFileSync } from 'node:fs'
import { z } from 'zod'

const Recording = z.object({
  service: z.string().min(1),
  recordedAt: z.iso.date(),
  status: z.number().int(),
  body: z.record(z.string(), z.unknown()),
})

/** `here` is the `import.meta.url` of the connector's `recordings.ts`. */
export function recordingsIn<Case extends string>(here: string) {
  return (name: Case) => {
    const file = new URL(`./recordings/${name}.json`, here)
    return Recording.parse(JSON.parse(readFileSync(file, 'utf8')))
  }
}
