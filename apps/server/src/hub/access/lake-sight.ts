import type {
  AwsAnswer,
  LakeGrants,
  LakePlace,
  LakeWhere,
  ListedGrant,
  Listing,
} from '../../platform/aws.ts'

/** What the reconcile knows of a place: its grants, that the lake lacks it, or nothing it can trust. */
type Looked =
  | Readonly<{ kind: 'LISTED'; grants: readonly ListedGrant[] }>
  | Readonly<{ kind: 'ABSENT' }>
  | Readonly<{ kind: 'BLIND' }>

const BLIND = { kind: 'BLIND' } as const
// Lake Formation's listings run four at a time, as its batches (the study's M9).
const AT_ONCE = 4

async function eachAtMost<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const answers: R[] = []
  let next = 0
  async function worker(): Promise<void> {
    for (let index = next++; index < items.length; index = next++) {
      const item = items[index]
      if (item !== undefined) answers[index] = await work(item)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker))
  return answers
}

/** What the reconcile looked at, and the distinct error codes of the places it could not see. */
export type Sight = Readonly<{ looked: Looked[]; codes: readonly string[] }>

/** A listing as the reconcile trusts it: an area always exists, so one not seen whole is blind. */
function lookedOf(place: LakePlace, answer: AwsAnswer<Listing> | undefined): Looked | 'HIDDEN' {
  if (answer?.kind !== 'DONE') return BLIND
  const listing = answer.value
  if (listing.kind === 'WHOLE') return { kind: 'LISTED', grants: listing.grants }
  if (place.kind === 'AREA') return BLIND
  return listing.kind === 'ABSENT' ? listing : 'HIDDEN'
}

/** Why a listing left its place blind when AWS gave no error code: it was silent, or showed less than whole. */
function reasonOf(place: LakePlace, answer: AwsAnswer<Listing> | undefined): string[] {
  if (answer?.kind === 'NO_ANSWER') return ['NO_ANSWER']
  const each = lookedOf(place, answer)
  return each === 'HIDDEN' || (each.kind === 'BLIND' && answer?.kind === 'DONE') ? ['HIDDEN'] : []
}

/**
 * Each place's grants, its listing read first: the granter grants itself only the tables it does
 * not see yet and lists them again, so a lake where nothing changed takes no grant call; a table
 * still hidden, or gone since its listing, is blind until the next reconcile lists it.
 */
export async function lookedAt(
  grants: LakeGrants,
  at: LakeWhere,
  places: readonly LakePlace[],
): Promise<Sight> {
  function list(place: LakePlace) {
    return grants.list(at, place)
  }
  const answers = await eachAtMost(places, list)
  const first = places.map((place, index) => lookedOf(place, answers[index]))
  const hidden = places.flatMap((place, index) =>
    first[index] === 'HIDDEN' && place.kind === 'TABLE' ? [place] : [],
  )
  const { sights, codes } =
    hidden.length === 0 ? { sights: [], codes: [] } : await grants.see(at, hidden)
  const seen = hidden.filter((_, index) => sights[index] === 'SEEN')
  const relisted = await eachAtMost(seen, list)
  const after = new Map<LakePlace, Looked | 'HIDDEN'>(
    seen.map((place, index) => [place, lookedOf(place, relisted[index])]),
  )
  const refused = [...answers, ...relisted].flatMap((answer) =>
    answer?.kind === 'REFUSED' ? [answer.code] : [],
  )
  const looked = places.map((place, index) => {
    const each = first[index] === 'HIDDEN' ? after.get(place) : first[index]
    return each === undefined || each === 'HIDDEN' ? BLIND : each
  })
  const relistedAt = new Map<LakePlace, AwsAnswer<Listing> | undefined>(
    seen.map((place, index) => [place, relisted[index]]),
  )
  const lastAnswers = places.map((place, index) =>
    first[index] === 'HIDDEN' ? relistedAt.get(place) : answers[index],
  )
  const reasons = places.flatMap((place, index) => reasonOf(place, lastAnswers[index]))
  return { looked, codes: [...new Set([...codes, ...refused, ...reasons])].sort() }
}
