import { z } from 'zod'
import type { WireAnswer } from './test-aws.ts'
import { awsRecording } from './test-aws.ts'
import { reply } from './test-aws-scripts.ts'

const Rename = z.object({ newName: z.string() })
const Tables = z.looseObject({ tables: z.array(z.looseObject({})) })

type Lake = { tables: Set<string>; calls: string[] }

function listed({ tables }: Lake): WireAnswer {
  const [template] = Tables.parse(JSON.parse(awsRecording('list-tables').body)).tables
  const held = [...tables].map((key) => {
    const [namespace, name] = key.split('/')
    return { ...template, namespace: [namespace], name }
  })
  return reply('list-tables', () => JSON.stringify({ tables: held }))
}

function renamed({ tables, calls }: Lake, path: string, text: string): WireAnswer {
  const [namespace, name] = path.split('/').slice(-3)
  const { newName } = Rename.parse(JSON.parse(text))
  calls.push('RenameTable')
  if (!tables.has(`${namespace}/${name}`)) return awsRecording('rename-table-inexistente')
  if (tables.has(`${namespace}/${newName}`)) return awsRecording('rename-table-ocupado')
  tables.delete(`${namespace}/${name}`)
  tables.add(`${namespace}/${newName}`)
  return awsRecording('rename-table')
}

function dropped({ tables, calls }: Lake, path: string): WireAnswer {
  const [namespace, name] = path.split('/').slice(-2)
  calls.push('DeleteTable')
  const known = tables.delete(`${namespace}/${name}`)
  return awsRecording(known ? 'delete-table' : 'delete-table-inexistente')
}

/** The lake's tables as S3 Tables answers a list, a rename and a delete (T29), kept as `area/name`. */
export function tableAnswer(lake: Lake, method: string, path: string, text: string): WireAnswer {
  if (method === 'GET') return listed(lake)
  if (method === 'DELETE') return dropped(lake, path)
  if (method === 'PUT' && path.endsWith('/rename')) return renamed(lake, path, text)
  return { status: 501, body: '' }
}
