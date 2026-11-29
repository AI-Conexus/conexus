import { APIError } from '@better-auth/core/error'
import { defineErrorCodes } from '@better-auth/core/utils/error-codes'
import type { Email } from '@conexus/hub-api'
import { INVITATION_CODES, InvitationId, PASSWORD_LENGTH, PersonName } from '@conexus/hub-api'
import { createAuthEndpoint } from 'better-auth/api'
import { z } from 'zod'
import { Failure } from '../../platform/failure.ts'

export const INVITATION_PASSWORD_PATH = '/invitation/password'
export const INVITATION_DECLINE_PATH = '/invitation/decline'

export const INVITATION_ERROR_CODES = defineErrorCodes(INVITATION_CODES)

/** The person made with their password, signed in: the cookies of the session just opened. */
export type CreatePerson = (input: {
  email: Email
  name: string
  password: string
  headers: Headers
}) => Promise<{ cookies: string[] }>

const InvitationRow = z.object({
  email: z.string().min(1),
  status: z.string(),
  expiresAt: z.date(),
})

const OfInvitation = z.object({ invitationId: InvitationId })

/**
 * What the library's invitation endpoints leave out: an invitee with no account has no session, so
 * the library cannot take their password or their refusal. Both are the invitation's link.
 */
export function invitationPlugin(deps: { createPerson: () => CreatePerson }) {
  return {
    id: 'conexus-invitation',
    $ERROR_CODES: INVITATION_ERROR_CODES,
    endpoints: {
      invitationPassword: createAuthEndpoint(
        INVITATION_PASSWORD_PATH,
        {
          method: 'POST',
          body: OfInvitation.extend({
            name: PersonName,
            password: z.string().max(PASSWORD_LENGTH.max),
          }),
        },
        async (ctx) => {
          const found = await invitationOf(ctx.context.adapter, ctx.body.invitationId)
          if (found.status !== 'pending' || found.expiresAt < new Date()) throw closed()
          const created = await deps
            .createPerson()({
              email: found.email as Email,
              name: ctx.body.name,
              password: ctx.body.password,
              headers: ctx.headers ?? new Headers(),
            })
            .catch(refused)
          for (const cookie of created.cookies) ctx.responseHeaders.append('set-cookie', cookie)
          return ctx.json(null)
        },
      ),
      invitationDecline: createAuthEndpoint(
        INVITATION_DECLINE_PATH,
        { method: 'POST', body: OfInvitation },
        async (ctx) => {
          const { adapter } = ctx.context
          const { invitationId } = ctx.body
          const found = await invitationOf(adapter, invitationId)
          if (found.status === 'rejected') return new Response(null, { status: 204 })
          if (found.status !== 'pending' || found.expiresAt < new Date()) throw closed()
          const declined = await adapter.update({
            model: 'invitation',
            where: [
              { field: 'id', value: invitationId },
              { field: 'status', value: 'pending' },
            ],
            update: { status: 'rejected' },
          })
          // Two at once: the one that lost finds the other's answer.
          if (declined === null) {
            const again = await invitationOf(adapter, invitationId)
            if (again.status !== 'rejected') throw closed()
          }
          return new Response(null, { status: 204 })
        },
      ),
    },
  }
}

type Adapter = {
  findOne(query: { model: string; where: { field: string; value: string }[] }): Promise<unknown>
}

async function invitationOf(adapter: Adapter, invitationId: string) {
  const row = await adapter.findOne({
    model: 'invitation',
    where: [{ field: 'id', value: invitationId }],
  })
  const parsed = InvitationRow.safeParse(row)
  if (!parsed.success) {
    throw APIError.from('NOT_FOUND', {
      code: 'INVITATION_NOT_FOUND',
      message: 'Invitation not found',
    })
  }
  return parsed.data
}

function closed() {
  return APIError.from('UNPROCESSABLE_ENTITY', INVITATION_ERROR_CODES.INVITATION_CLOSED)
}

/** The Hub's codes for what `createPerson` refuses, as the library's own `{ code, message }`. */
function refused(error: unknown): never {
  if (error instanceof Failure && error.code === 'INVITATION_PASSWORD_EXISTS') {
    throw APIError.from('CONFLICT', INVITATION_ERROR_CODES.INVITATION_PASSWORD_EXISTS)
  }
  if (error instanceof Failure && error.code === 'PASSWORD_COMPROMISED') {
    throw APIError.from('BAD_REQUEST', {
      code: 'PASSWORD_COMPROMISED',
      message: 'The password you entered has been compromised. Please choose a different password.',
    })
  }
  throw error
}
