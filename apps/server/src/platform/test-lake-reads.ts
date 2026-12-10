import type { LakeReads, LakeWhere, ReaderTags } from './aws.ts'

type Read = Parameters<LakeReads['read']>[2]
type Answer = Awaited<ReturnType<LakeReads['read']>>

/** One read the double was asked: where, as whom, and what. */
type Asked = Readonly<{ at: LakeWhere; tags: ReaderTags; read: Read }>

/**
 * The lake's reads of memory (T14): each answers as the test last said, `UNREACHABLE` before it says
 * anything, and keeps what it was asked. A test that needs the engine's own words builds the real
 * adapter over the recordings (`awsAt`) and gives that instead.
 */
export function fakeLakeReads() {
  const asked: Asked[] = []
  const state = { next: (_asked: Asked): Answer => ({ kind: 'UNREACHABLE' }) }
  const reads: LakeReads = {
    async read(at, tags, read) {
      const one = { at, tags, read }
      asked.push(one)
      return state.next(one)
    },
  }
  return {
    reads,
    asked,
    /** What the next reads answer, until the test says otherwise. */
    answer(next: (asked: Asked) => Answer) {
      state.next = next
    },
  }
}
