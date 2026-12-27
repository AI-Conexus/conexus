import type { IncomingMessage } from 'node:http'
import { z } from 'zod'
import type { WireAnswer } from './test-aws.ts'
import { sessionReply } from './test-aws.ts'

const TaskRole = z.looseObject({
  overrides: z.looseObject({ taskRoleArn: z.string().optional() }).optional(),
})
const LAKE_TAG = 'conexus-lago'
/** The lake of a task role or a table bucket, as the Hub role's resources name it. */
const ROLE_LAKE = /:role\/conexus-([a-z0-9]{12})-(escritor|tratador)$/
const BUCKET_LAKE = /^\/tables\/[^/]*bucket%2Fconexus-([a-z0-9]{12})(\/|$)/
const FIRST_KEY = 'ASIAINVENTED000000001'

/** IAM's refusal of a call outside the session's lake, as ECS and S3 Tables answer it. */
const DENIED: WireAnswer = {
  status: 400,
  body: JSON.stringify({ __type: 'AccessDeniedException', message: 'not the session lake' }),
  contentType: 'application/x-amz-json-1.1',
  errorType: 'AccessDeniedException',
}

/**
 * The Hub role's lake fences (card #1647), as the double holds them: each session gets its own key,
 * so a call says which session signed it, and a task role or a table bucket must be of the lake
 * that session carries. A key the double did not hand out is not fenced.
 */
export class LakeFence {
  /** The lake tag of each session handed out, by its access key; null when it carried none. */
  private readonly lakes = new Map<string, string | null>()

  assumed(form: URLSearchParams): WireAnswer {
    const key = `ASIAINVENTED${String(this.lakes.size + 1).padStart(9, '0')}`
    let lake: string | null = null
    for (let n = 1; form.has(`Tags.member.${n}.Key`); n += 1) {
      if (form.get(`Tags.member.${n}.Key`) === LAKE_TAG) lake = form.get(`Tags.member.${n}.Value`)
    }
    this.lakes.set(key, lake)
    return { status: 200, body: sessionReply().replace(FIRST_KEY, key) }
  }

  /** IAM's refusal when the request asks outside the signing session's lake; null lets it through. */
  refused(request: IncomingMessage, text: string): WireAnswer | null {
    const key = /Credential=(\w+)\//.exec(request.headers.authorization ?? '')?.[1] ?? ''
    if (!this.lakes.has(key)) return null
    const lake = this.lakes.get(key)
    const target = request.headers['x-amz-target']
    const asked =
      typeof target === 'string' && target.endsWith('.RunTask')
        ? ROLE_LAKE.exec(TaskRole.parse(JSON.parse(text)).overrides?.taskRoleArn ?? '')?.[1]
        : BUCKET_LAKE.exec(new URL(request.url ?? '/', 'http://double').pathname)?.[1]
    return asked !== undefined && asked !== lake ? DENIED : null
  }
}
