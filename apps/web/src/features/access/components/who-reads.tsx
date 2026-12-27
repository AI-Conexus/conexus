import type { CompanyId } from '@conexus/contracts'
import { withoutMark } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Building2Icon, CornerLeftUpIcon, ShieldCheckIcon, UserIcon, UsersIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { Button, quietLink } from '../../../components/ui/button.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { changesBetween } from '../../../platform/use-edit.ts'
import { sendLakeAccess } from '../api/queries.ts'
import type { AccessData, Target } from '../hooks/use-access-data.ts'
import { NO_LAKE } from '../hooks/use-access-data.ts'
import type { Origin, Place } from '../utils/reach.ts'
import { originOf } from '../utils/reach.ts'
import { searchOf } from '../utils/search.ts'

const LINK = `${quietLink} inline-flex items-center gap-xs`

const KIND_ICONS = { COMPANY: Building2Icon, TEAM: UsersIcon, PERSON: UserIcon } as const

/** The sign of who reads: the role, the whole company, a group or a person. */
function Who({ target }: { target: Target | undefined }) {
  const Icon = target === undefined ? ShieldCheckIcon : KIND_ICONS[target.to.kind]
  return <Icon aria-hidden="true" className="size-4 shrink-0 text-text-2" />
}

/** Who may receive a mark, in the order "Quem lê" lists them: the whole company, each group, each person who does not already read by the role. */
export function receivers(data: AccessData): readonly Target[] {
  return [
    ...data.targets.filter((target) => target.to.kind === 'COMPANY'),
    ...data.targets.filter((target) => target.to.kind === 'TEAM'),
    ...data.targets.filter((target) => target.to.kind === 'PERSON' && target.byRole !== true),
  ]
}

/** The name of a group, or of the whole company, whose mark reaches someone else. */
export function teamName(data: AccessData, origin: Extract<Origin, { kind: 'THROUGH' }>): string {
  const { to } = origin
  return to.kind === 'TEAM' ? (data.teams.find((team) => team.id === to.teamId)?.name ?? '') : ''
}

function OriginText(props: { data: AccessData; origin: Origin }): ReactNode {
  const { t } = useTranslation('access')
  const { data, origin } = props
  switch (origin.kind) {
    case 'ROLE':
      return t('origin.role')
    case 'HERE':
      return t('origin.here')
    case 'NONE':
      return t('origin.none')
    case 'ABOVE':
    case 'THROUGH': {
      const place = data.placeName(origin.at)
      const text =
        origin.kind === 'ABOVE'
          ? t('origin.above', { place })
          : origin.to.kind === 'TEAM'
            ? t('origin.team', { team: teamName(data, origin), place })
            : t('origin.company', { place })
      return (
        <Link
          from="/$company"
          to="/$company/settings/access"
          search={searchOf(origin.at)}
          className={LINK}
        >
          <CornerLeftUpIcon aria-hidden className="size-4 shrink-0" />
          {text}
        </Link>
      )
    }
    default:
      return origin satisfies never
  }
}

/** "Quem lê" a place: the owners by their role, then each target with "Lê" or "Não lê" and where it comes from; a mark made here has "Tirar". */
export function WhoReads(props: { companyId: CompanyId; data: AccessData; place: Place }) {
  const { t } = useTranslation('access')
  const { companyId, data, place } = props
  const remove = useMutation(sendLakeAccess)
  const rows: { key: string; label: string; origin: Origin; target?: Target }[] = [
    { key: 'ROLE', label: t('managers'), origin: { kind: 'ROLE' } },
    ...receivers(data).map((target) => ({
      key: target.key,
      label: target.label,
      origin: originOf(target.to, place, data.granted, data.teams, data.names),
      target,
    })),
  ]
  return (
    <div className="flex flex-col gap-sm">
      <FramedTable
        aria-label={t('whoReads', { place: data.placeName(place) })}
        columns={[
          { name: t('columns.who') },
          { name: t('reads'), width: 'lg:w-28' },
          { name: t('columns.origin') },
        ]}
      >
        <TableBody>
          {rows.map(({ key, label, origin, target }) => (
            <TableRow key={key}>
              <TableCell className="wrap-break-word whitespace-normal">
                <span className="flex items-center gap-sm">
                  <Who target={target} />
                  <span className="min-w-0 font-medium">{label}</span>
                </span>
              </TableCell>
              <TableCell>{origin.kind === 'NONE' ? t('readsNot') : t('reads')}</TableCell>
              <TableCell className="whitespace-normal">
                <span className="flex flex-wrap items-center gap-x-md gap-y-xs text-text-2">
                  <OriginText data={data} origin={origin} />
                  {origin.kind === 'HERE' && target !== undefined && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      aria-label={t('removeNamed', {
                        name: target.label,
                        place: data.placeName(place),
                      })}
                      disabled={remove.isPending}
                      onClick={() => {
                        const from = data.grantOf.get(target.key)?.lake ?? NO_LAKE
                        const changes = changesBetween(from, withoutMark(from, place))
                        if (changes !== undefined)
                          remove.mutate({
                            params: { companyId },
                            body: { to: target.to, place, ...changes },
                          })
                      }}
                    >
                      {t('remove')}
                    </Button>
                  )}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </FramedTable>
      {remove.isError && <SeenNotice error={remove.error} onSee={remove.reset} />}
    </div>
  )
}
