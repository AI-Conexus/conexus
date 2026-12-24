// An invented provider, as its OpenAPI file says it: the route the template's one read calls.
export const ADDRESS = 'https://docs.meu-sistema.invalid/openapi.json'
export const ORIGINS = ['https://api.meu-sistema.invalid', 'https://login.meu-sistema.invalid']

export function query(name: string, schema: object, required = false) {
  return { name, in: 'query', required, description: `The ${name}.`, schema }
}

export const LIMIT = query('limit', { type: 'integer', maximum: 100 })
export const CURSOR = query('cursor', { type: 'string' })
/** A filter the source defaults, which leaves rows out of a read that does not send it. */
export const STATUS = query('status', { type: 'string', enum: ['ON', 'OFF'], default: 'ON' })
export const REQUIRED = query('site', { type: 'string' }, true)

const PAGE = {
  type: 'object',
  properties: {
    items: { type: 'array', items: { type: 'string' } },
    total: { type: 'integer' },
  },
}

/** The file with one route that takes `parameters` and answers `answer`. */
export function apiOf(parameters: object[], answer: object | null = PAGE, more: object = {}) {
  const content = answer === null ? {} : { content: { 'application/json': { schema: answer } } }
  return {
    openapi: '3.1.0',
    paths: {
      '/registros': {
        get: {
          operationId: 'listRecords',
          parameters,
          responses: { '200': content, '429': { description: 'Too many calls.' } },
          ...more,
        },
      },
    },
  }
}

export function openApi(parameters: object[] = []) {
  return apiOf([LIMIT, CURSOR, ...parameters])
}
