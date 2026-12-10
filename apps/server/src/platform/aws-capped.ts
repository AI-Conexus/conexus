import type { Readable } from 'node:stream'
import { pipeline, Transform } from 'node:stream'
import { NodeHttpHandler } from '@smithy/node-http-handler'

const REPLY_CAP_BYTES = 1024 * 1024
// 202 rows of a table with hundreds of columns weigh several MB (M4: 459 columns); a read's reply is
// held to this much, and one past it is a refusal that tells the asker to select less.
export const READ_REPLY_CAP_BYTES = 16 * 1024 * 1024

/** Ends a reply that passes the cap with an error, so the SDK never holds more than it (C59). */
function capped(body: Readable, limit: number): Readable {
  let size = 0
  const cap = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.byteLength
      if (size > limit) done(new RangeError('reply too large'))
      else done(null, chunk)
    },
  })
  return pipeline(body, cap, () => undefined)
}

export class CappedHandler extends NodeHttpHandler {
  readonly #cap: number

  constructor(
    options: ConstructorParameters<typeof NodeHttpHandler>[0],
    cap: number = REPLY_CAP_BYTES,
  ) {
    super(options)
    this.#cap = cap
  }

  override async handle(...args: Parameters<NodeHttpHandler['handle']>) {
    const answer = await super.handle(...args)
    answer.response.body = capped(answer.response.body, this.#cap)
    return answer
  }
}
