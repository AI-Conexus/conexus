// An invented provider, as its OpenAPI file says it: the route the template's one read calls.
export const ADDRESS = 'https://docs.meu-sistema.invalid/openapi.json'
export const ORIGINS = ['https://api.meu-sistema.invalid', 'https://login.meu-sistema.invalid']

const query = (name: string, schema: object, required = false) => ({
  name,
  in: 'query',
  required,
  description: `The ${name}.`,
  schema,
})

export function openApi(parameters: object[] = []) {
  return {
    openapi: '3.1.0',
    paths: {
      '/registros': {
        get: {
          operationId: 'listRecords',
          parameters: [
            query('limit', { type: 'integer', maximum: 100 }),
            query('cursor', { type: 'string' }),
            ...parameters,
          ],
          responses: {
            '200': {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { items: { type: 'array' }, total: { type: 'integer' } },
                  },
                },
              },
            },
            '429': { description: 'Too many calls.' },
          },
        },
      },
    },
  }
}

/** A filter the source defaults, which leaves rows out of a read that does not send it. */
export const STATUS = query('status', { type: 'string', enum: ['ON', 'OFF'], default: 'ON' })
export const REQUIRED = query('site', { type: 'string' }, true)
