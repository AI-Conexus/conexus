import type { WireAnswer } from './test-aws.ts'
import { awsRecording } from './test-aws.ts'

/**
 * The state bucket as S3 answers a GET and a PUT of one key (T29): the recorded answers, with the
 * body the double holds for the key, or the recorded missing key. `silent.gets` reads and `silent.puts`
 * writes answer 500 first, as an S3 that does not answer.
 */
export function objectAnswer(
  state: { objects: Map<string, string>; calls: string[]; silent: { gets: number; puts: number } },
  method: string,
  key: string,
  text: string,
): WireAnswer {
  const { objects, calls, silent } = state
  if (!key.includes('/')) return { status: 501, body: '' }
  if (method === 'PUT') {
    calls.push('PutObject')
    if (silent.puts > 0) {
      silent.puts -= 1
      return { status: 500, body: '' }
    }
    objects.set(key, text)
    return awsRecording('put-object')
  }
  if (method !== 'GET') return { status: 501, body: '' }
  calls.push('GetObject')
  if (silent.gets > 0) {
    silent.gets -= 1
    return { status: 500, body: '' }
  }
  const held = objects.get(key)
  return held === undefined
    ? awsRecording('get-object-ausente')
    : { ...awsRecording('get-object'), body: held }
}

/** `GetLogEvents` in CloudWatch Logs' documented shape; no recording of it exists yet. */
export function logAnswer(events: readonly object[] | undefined): WireAnswer {
  const contentType = 'application/x-amz-json-1.1'
  if (events === undefined) {
    const body = JSON.stringify({ __type: 'ResourceNotFoundException' })
    return { status: 400, contentType, errorType: 'ResourceNotFoundException', body }
  }
  return { status: 200, contentType, body: JSON.stringify({ events }) }
}
