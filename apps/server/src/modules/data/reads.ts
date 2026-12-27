import type {
  CompanyId,
  ConnectionId,
  DataReadFilters,
  Next,
  PersonId,
  SourceReader,
} from '@conexus/contracts'
import {
  DATA_READS_EXPORT_MAX,
  DataReadEntry,
  OwnQuery,
  PAGE_SIZE,
  PersonId as PersonIdSchema,
  ProjectId as ProjectIdSchema,
  SOURCE_READERS_DAYS,
} from '@conexus/contracts'
import { z } from 'zod'
import type { ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { pageKey, pageOf } from '../../infra/http/pages.ts'
import type { Door } from '../../platform/identity/index.ts'
import type { DataDeps } from './deps.ts'
import type { StoredRead } from './record.ts'
import { ownQueriesOf, pageOfReads, periodOfReads, readersOf } from './record.ts'

export type ReadsDeps = Pick<DataDeps, 'database' | 'identity' | 'projects' | 'lake'>

type InCompany = { companyId: CompanyId; personId: PersonId }

const DataReadId = z.uuid()

// Only an owner or an administrator reads the Registro; anyone else gets the not-found of S10.
/**
 * The page's rows as the contract says them, with the names of their people and Projetos read in
 * one batch each (criterion 73). Identity deletes no account, so every person has a name; a
 * Projeto deleted since keeps its id without one.
 */
async function entriesOf(deps: ReadsDeps, tx: ReadTx, companyId: CompanyId, rows: StoredRead[]) {
  const people = [...new Set(rows.map((row) => PersonIdSchema.parse(row.personId)))]
  const projects = [
    ...new Set(
      rows.flatMap((row) => (row.projectId ? [ProjectIdSchema.parse(row.projectId)] : [])),
    ),
  ]
  const named = await deps.identity.peopleNamed(tx, people)
  const projectNames = await deps.projects.liveProjectNamesOf(tx, { companyId, ids: projects })
  return rows.map((row) => {
    const person = named.get(PersonIdSchema.parse(row.personId))
    if (person === undefined) {
      throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'READER' } })
    }
    const projectId = row.projectId === null ? null : ProjectIdSchema.parse(row.projectId)
    return DataReadEntry.parse({
      ...{
        id: row.id,
        at: row.at.toISOString(),
        person: { id: person.personId, name: person.name },
      },
      agent: row.agent,
      project:
        projectId === null ? null : { id: projectId, name: projectNames.get(projectId) ?? null },
      ...{ agentId: row.agentId, threadId: row.threadId, verb: row.verb, tables: row.tables },
      ...{ connection: row.connectionId, operation: row.operation, query: row.query },
      ...{ outcome: row.outcome, rows: row.rows, ms: row.ms },
    })
  })
}

/**
 * One page of the company's reads, newest first, 50 at most. Only an owner or an administrator reads
 * the Registro; anyone else gets the not-found of S10.
 */
export async function listDataReads(
  deps: ReadsDeps,
  input: InCompany & { filters: DataReadFilters; page: string | undefined },
): Promise<{ reads: DataReadEntry[]; next: Next }> {
  const { companyId, personId, filters } = input
  return deps.identity.readAs({ companyId, personId }, 'readDataReads', async (tx) => {
    const after = pageKey(input.page, DataReadId)
    const rows = await pageOfReads(tx, { companyId, filters, after, limit: PAGE_SIZE + 1 })
    const page = pageOf(rows, (row) => row.id)
    return { reads: await entriesOf(deps, tx, companyId, page.rows), next: page.next }
  })
}

/**
 * Who read what came from the connection, the Registro cut to a source (card #2334): the lake tables
 * that hold its data and its live reads. A record of what people did, so only an owner or an
 * administrator reads it; anyone else gets the not-found of S10.
 */
export async function listSourceReaders(
  deps: ReadsDeps,
  read: Door<'readDataReads'>['read'],
  input: { companyId: CompanyId; connectionId: ConnectionId },
): Promise<SourceReader[]> {
  const { companyId, connectionId } = input
  return read(async (tx) => {
    const tables = await deps.lake.derivedFrom(tx, companyId, connectionId)
    const at = { companyId, tables, connectionId }
    const rows = await readersOf(tx, { ...at, days: SOURCE_READERS_DAYS, limit: PAGE_SIZE })
    const people = rows.flatMap((row) =>
      row.agent === 'EXPLORER' ? [PersonIdSchema.parse(row.personId)] : [],
    )
    const ids = rows.flatMap((row) =>
      row.agent === 'APP' && row.projectId !== null ? [ProjectIdSchema.parse(row.projectId)] : [],
    )
    const named = await deps.identity.peopleNamed(tx, people)
    const projects = await deps.projects.liveProjectNamesOf(tx, { companyId, ids })
    const said = rows.map(({ agent, personId: by, projectId }) => {
      if (agent === 'EXPLORER') {
        return { agent, name: named.get(PersonIdSchema.parse(by))?.name ?? null }
      }
      const project = projectId === null ? undefined : ProjectIdSchema.parse(projectId)
      const app = agent === 'APP' && project !== undefined ? projects.get(project) : undefined
      return { agent, name: app ?? null }
    })
    // Readers the screen has no name for, two saved agents, are one line, at the newest read. Two
    // people of one name are two readers.
    return said.filter(
      (one, at) =>
        one.name !== null ||
        said.findIndex((other) => other.name === null && other.agent === one.agent) === at,
    )
  })
}

/** The person's own queries at the Consultas screen, one page. Every member reads theirs; anyone else gets the not-found of S10. */
export async function listOwnQueries(deps: ReadsDeps, input: InCompany): Promise<OwnQuery[]> {
  const { companyId, personId } = input
  return deps.identity.readAs({ companyId, personId }, 'readOwnQueries', async (tx) => {
    const rows = await ownQueriesOf(tx, { companyId, personId, limit: PAGE_SIZE })
    return rows.map((row) => OwnQuery.parse({ ...row, at: row.at.toISOString() }))
  })
}

/** The reads of the filter in `[from, to)`, newest first, up to 5,000; `complete` is false when more were left out. */
export async function exportDataReads(
  deps: ReadsDeps,
  input: InCompany & { filters: DataReadFilters; from: string; to: string },
): Promise<{ reads: DataReadEntry[]; complete: boolean }> {
  const { companyId, personId, filters } = input
  return deps.identity.readAs({ companyId, personId }, 'readDataReads', async (tx) => {
    const period = { from: new Date(input.from), to: new Date(input.to) }
    const limit = DATA_READS_EXPORT_MAX + 1
    const rows = await periodOfReads(tx, { companyId, filters, ...period, limit })
    const shown = rows.slice(0, DATA_READS_EXPORT_MAX)
    return {
      reads: await entriesOf(deps, tx, companyId, shown),
      complete: rows.length <= DATA_READS_EXPORT_MAX,
    }
  })
}
