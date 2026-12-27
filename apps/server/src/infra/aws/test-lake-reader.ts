import type { TestContext } from 'node:test'
import type { PersonId } from '@conexus/contracts'
import { CompanyId } from '@conexus/contracts'
import type { ReaderAccess, ReaderWhere } from './aws.ts'
import { readersOf } from './aws.ts'
import { TEST_AWS_ACCOUNT, TEST_AWS_REGION } from './test-aws.ts'
import { awsWire, session, TEST_LAKE_ID } from './test-aws-wire.ts'

/** The Hub's session the reader is entered from, invented (S40). */
const HUB_SESSION = { accessKeyId: 'ASIAINVENTEDHUB000001', secretAccessKey: 'invented' }

/** One entry into the reader, as it came on the wire. */
export type Entered = Readonly<{
  role: string | null
  policy: string | null
  tags: ReadonlyMap<string, string>
}>

/**
 * The readers of one lake against STS behind a port, which answers every AssumeRole with the
 * recorded session; `requests` is every request the port received, whatever its action.
 */
export async function lakeReaderOn(t: TestContext, kept?: number) {
  const { endpoint, received } = await awsWire(t, () => session())
  const readerOf = readersOf({
    hubCredentials: () => async () => HUB_SESSION,
    client: { endpoint },
    ...(kept === undefined ? {} : { kept }),
  })
  const at: ReaderWhere = {
    company: CompanyId.parse('EmpresaTesteA0000000000000000001'),
    account: TEST_AWS_ACCOUNT,
    region: TEST_AWS_REGION,
    lake: TEST_LAKE_ID,
  }
  return {
    at,
    /** Enters the reader as `personId` with `access`, resolving its credentials as a read would. */
    async read(personId: PersonId, access: ReaderAccess, where: ReaderWhere = at) {
      return readerOf(where, personId, access).config.credentials()
    },
    requests: () => received.map(({ action }) => action),
    entered: (): Entered[] =>
      received
        .filter(({ action }) => action === 'AssumeRole')
        .map(({ form }) => ({
          role: form.get('RoleArn'),
          policy: form.get('Policy'),
          tags: new Map(
            [...form]
              .filter(([key]) => /^Tags\.member\.\d+\.Key$/.test(key))
              .map(([key, value]) => [value, form.get(key.replace(/Key$/, 'Value')) ?? '']),
          ),
        })),
  }
}
