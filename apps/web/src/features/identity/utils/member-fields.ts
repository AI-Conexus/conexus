import type { Member } from '@conexus/contracts'
import { MEMBER_PROFILE_MAX } from '@conexus/contracts'
import { z } from 'zod'
import { i18n } from '../../../platform/i18n.ts'

/** The sentence under a field that holds more than the Hub keeps. */
export const TOO_LONG = i18n.t('identity:profile.tooLong', { memberProfileMax: MEMBER_PROFILE_MAX })

// A blank field is nothing written: the Hub keeps `null`, not an empty text.
const Written = z
  .string()
  .trim()
  .max(MEMBER_PROFILE_MAX)
  .transform((text) => (text === '' ? null : text))

/** The two fields as the person types them, and as the Hub's body takes them. */
export const ProfileFields = z.object({ jobTitle: Written, department: Written })

/** What the fields hold for a member: their texts, or empty for what they never wrote. */
export function fieldsOf(member: Pick<Member, 'jobTitle' | 'department'> | undefined) {
  return { jobTitle: member?.jobTitle ?? '', department: member?.department ?? '' }
}

/** The member's two texts on one line, "Cargo · Área", or none when they wrote neither. */
export function profileLine(member: Pick<Member, 'jobTitle' | 'department'>): string | undefined {
  const line = [member.jobTitle, member.department].filter((text) => text !== null).join(' · ')
  return line === '' ? undefined : line
}
