import {
  FAILURES,
  getCompany,
  listCompanies,
  listConnections,
  listProjects,
  PROBLEM_MEDIA_TYPE,
} from '@conexus/contracts'
import type { AnyHandler } from 'msw'
import { getResponse, HttpResponse, http, RequestHandler } from 'msw'
import type { z } from 'zod'
import { COMPANY, problemOf } from './fixtures.ts'

type Handlers = () => readonly AnyHandler[]

/** What the test Hub's own handlers answer for a read by id, as the server's reads by a name do. */
async function read(handlers: Handlers, request: Request, path: string): Promise<Response> {
  const answer = await getResponse(
    handlers().filter((one) => one instanceof RequestHandler),
    new Request(new URL(path, request.url)),
  )
  return answer ?? HttpResponse.json(problemOf('NOT_FOUND'), { status: 404 })
}

/** What a read of the test Hub answers, in its contract's shape; nothing when it is refused. */
async function body<S extends z.ZodType>(
  handlers: Handlers,
  request: Request,
  path: string,
  shape: S,
) {
  const answer = await read(handlers, request, path)
  if (!answer.ok) return undefined
  const parsed = shape.safeParse(await answer.json())
  return parsed.success ? parsed.data : undefined
}

function missing(code: 'NOT_FOUND' | 'CONNECTION_NOT_FOUND') {
  return HttpResponse.json(problemOf(code), {
    status: FAILURES[code].status,
    headers: { 'content-type': PROBLEM_MEDIA_TYPE },
  })
}

/**
 * The Hub's reads by a name (#2136), as the server answers them: what the read by id answers for the
 * company, Projeto or connection that has that name, and not found for a name nobody has. A test
 * serves the reads by id and the lists, and these follow them; `handlers` gives the server's own.
 */
export function readsByName(handlers: Handlers) {
  return [
    http.get('*/api/companies/by-nickname/:nickname', async ({ request, params }) => {
      const listed = await body(handlers, request, '/api/companies', listCompanies.success.body)
      // The company list holds no nickname: each listed company is read by its id, the test one at least.
      const rows = listed?.companies ?? []
      const ids = rows.length === 0 ? [COMPANY.id] : rows.map((row) => row.company.id)
      for (const id of ids) {
        const company = await body(
          handlers,
          request,
          `/api/companies/${id}`,
          getCompany.success.body,
        )
        if (company?.company.nickname === params.nickname) return HttpResponse.json(company)
      }
      return missing('NOT_FOUND')
    }),
    http.get('*/api/companies/:companyId/projects/by-name/:name', async ({ request, params }) => {
      const base = `/api/companies/${params.companyId}/projects`
      const listed = await body(handlers, request, base, listProjects.success.body)
      const found = listed?.projects.find((project) => project.addressName === params.name)
      return found === undefined
        ? missing('NOT_FOUND')
        : read(handlers, request, `${base}/${found.id}`)
    }),
    http.get(
      '*/api/companies/:companyId/connections/by-slug/:slug',
      async ({ request, params }) => {
        const base = `/api/companies/${params.companyId}/connections`
        const listed = await body(handlers, request, base, listConnections.success.body)
        const found = listed?.connections.find((connection) => connection.slug === params.slug)
        return found === undefined
          ? missing('CONNECTION_NOT_FOUND')
          : read(handlers, request, `${base}/${found.id}`)
      },
    ),
  ]
}
