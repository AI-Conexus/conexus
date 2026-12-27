import type { Email } from '@conexus/contracts'
import type { MailMessage } from '../../infra/mail/mail.ts'
import type { InvitedAs } from './invitation-render.mjs'
import { renderInvitation, renderPasswordRecovery } from './invitation-render.mjs'

/** Every password link lives an hour, the first person's and a recovery's (step 6, P2). */
export const PASSWORD_LINK_SECONDS = 3600
export const SET_PASSWORD_PAGE = '/set-password'

const LINK_VALIDITY = new Intl.NumberFormat('pt-BR', {
  style: 'unit',
  unit: 'hour',
  unitDisplay: 'long',
}).format(PASSWORD_LINK_SECONDS / 3600)

/** Who the Operations Central invites as: it invites a company's first owner, and another owner later. */
export const CONEXUS = 'Conexus'

/** The words that carry a one-use password link, in an e-mail or in the first person's summary. */
export function passwordLinkText(name: string, link: string): string {
  return `Link para ${name} criar a senha do Conexus. Vale ${LINK_VALIDITY} e uma vez só.\n\n${link}\n`
}

/** Who an invitation comes from: a member, or Conexus, for a client's first owner or a later one. */
export type Inviter = { kind: 'MEMBER'; name: string } | { kind: 'CONEXUS'; firstOwner: boolean }

/** What an invitation gives: a role in the company, or the use of one of its apps (step 18). */
export type InvitationGives =
  | { kind: 'COMPANY'; roleLabel: string }
  | { kind: 'APP'; appName: string }

function invitedAs(input: { inviter: Inviter; gives: InvitationGives }): InvitedAs {
  if (input.gives.kind === 'APP') return { kind: 'APP', appName: input.gives.appName }
  if (input.inviter.kind === 'CONEXUS' && input.inviter.firstOwner) return { kind: 'FIRST_OWNER' }
  return { kind: 'COMPANY', roleLabel: input.gives.roleLabel }
}

function subjectOf(invited: InvitedAs, companyName: string): string {
  switch (invited.kind) {
    case 'FIRST_OWNER':
      return `${CONEXUS} convidou você para ser o primeiro dono de ${companyName}`
    case 'COMPANY':
      return `Convite para ${companyName}`
    case 'APP':
      return `Convite para usar o app ${invited.appName}`
    default:
      return invited satisfies never
  }
}

export async function invitationMail(input: {
  to: Email
  companyName: string
  inviter: Inviter
  gives: InvitationGives
  link: string
  expiresAt: string
}): Promise<MailMessage> {
  const invited = invitedAs(input)
  return {
    to: input.to,
    subject: subjectOf(invited, input.companyName),
    ...(await renderInvitation({
      to: input.to,
      companyName: input.companyName,
      inviterName: input.inviter.kind === 'CONEXUS' ? CONEXUS : input.inviter.name,
      invited,
      link: input.link,
      expiresOn: `${new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(input.expiresAt))} UTC`,
    })),
  }
}

/** The e-mail that carries a recovery link to a person who forgot the password. */
export async function recoveryMail(input: {
  to: Email
  name: string
  link: string
}): Promise<MailMessage> {
  return {
    to: input.to,
    subject: 'Crie uma senha nova no Conexus',
    ...(await renderPasswordRecovery({ ...input, validity: LINK_VALIDITY })),
  }
}
