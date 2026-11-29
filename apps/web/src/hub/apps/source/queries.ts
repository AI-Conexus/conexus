import type { CompanyId, ProjectId } from '@conexus/hub-api'
import { readProjectFile, readProjectSource } from '@conexus/hub-api'
import { hubQuery } from '../../../platform/hub.ts'
import { highlighted } from './highlight.ts'

export function sourceQuery(companyId: CompanyId, projectId: ProjectId) {
  return hubQuery(readProjectSource, { params: { companyId, projectId } })
}

/** One file of a saved version: a version never changes, so what was read stays read. */
export function fileQuery(input: {
  companyId: CompanyId
  projectId: ProjectId
  commit: string
  path: string
}) {
  const { commit, path, ...params } = input
  return hubQuery(readProjectFile, { params, query: { commit, path } })
}

/** A file's lines as colour tokens, `null` when it stays plain: a commit's file never changes, so it paints once. */
export function highlightQuery(commit: string, path: string, text: string) {
  return {
    queryKey: ['highlight', commit, path],
    queryFn: () => highlighted(path, text),
    staleTime: Number.POSITIVE_INFINITY,
  }
}
