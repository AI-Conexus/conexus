import type { StartClock } from '../orchestration/index.ts'

const PARAMETER_WRITES_PER_SECOND = 3
const SECOND_MS = 1_000

export type Line = ReturnType<typeof startLine>

async function afterTurn(turn: Promise<unknown>): Promise<void> {
  await Promise.allSettled([turn])
}

export function startLine(clock: StartClock) {
  let tail: Promise<void> = Promise.resolve()
  let waiting = 0
  const written: number[] = []
  async function writeTurn(): Promise<void> {
    for (;;) {
      const oldest = written[0]
      if (written.length < PARAMETER_WRITES_PER_SECOND || oldest === undefined) break
      const wait = oldest + SECOND_MS - clock.now()
      if (wait <= 0) written.shift()
      else await clock.sleep(wait)
    }
    written.push(clock.now())
  }
  function inLine<T>(work: () => Promise<T>): Promise<T> {
    waiting += 1
    const turn = tail.then(work).finally(() => {
      waiting -= 1
    })
    tail = afterTurn(turn)
    return turn
  }
  return { inLine, writeTurn, waiting: () => waiting, clock }
}
