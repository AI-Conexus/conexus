import type { CompanyId } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { CornerLeftUpIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sendLakeAccess } from '../api/queries.ts'
import type { AccessData, Target } from '../hooks/use-access-data.ts'
import { NO_LAKE } from '../hooks/use-access-data.ts'
import { withoutMark } from '../utils/marks.ts'
import type { Origin, Place } from '../utils/reach.ts'
import { originOf } from '../utils/reach.ts'
import { searchOf } from '../utils/search.ts'

const LINK = 'inline-flex items-center gap-xs underline-offset-2 hover:underline'

/** Who may receive a mark, in the order "Quem lê" lists them: the whole company, each group, each person. */
export function receivers(data: AccessData): readonly Target[] {
  return [
    ...data.targets.filter((target) => target.to.kind === 'COMPANY'),
    ...data.targets.filter((target) => target.to.kind === 'TEAM'),
    ...data.targets.filter((target) => target.to.kind === 'PERSON'),
  ]
}

/** The name of a group, or of the whole company, whose mark reaches someone else. */
export function teamName(data: AccessData, origin: Extract<Origin, { kind: 'THROUGH' }>): string {
  const { to } = origin
  return to.kind === 'TEAM' ? (data.teams.find((team) => team.id === to.teamId)?.name ?? '') : ''
}

function OriginText(props: { companyId: CompanyId; data: AccessData; origin: Origin }): ReactNode {
  const { companyId, data, origin } = props
  switch (origin.kind) {
    case 'ROLE':
      return i18n.t('access:origin.role')
    case 'HERE':
      return i18n.t('access:origin.here')
    case 'NONE':
      return i18n.t('access:origin.none')
    case 'ABOVE':
    case 'THROUGH': {
      const place = data.placeName(origin.at)
      const text =
        origin.kind === 'ABOVE'
          ? i18n.t('access:origin.above', { place })
          : origin.to.kind === 'TEAM'
            ? i18n.t('access:origin.team', { team: teamName(data, origin), place })
            : i18n.t('access:origin.company', { place })
      return (
        <Link
          to="/companies/$companyId/settings/access"
          params={{ companyId }}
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
  const { companyId, data, place } = props
  const remove = useMutation(sendLakeAccess)
  const rows: { key: string; label: string; origin: Origin; target?: Target }[] = [
    { key: 'ROLE', label: i18n.t('access:managers'), origin: { kind: 'ROLE' } },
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
        aria-label={i18n.t('access:whoReads', { place: data.placeName(place) })}
        columns={[
          { name: i18n.t('access:columns.who') },
          { name: i18n.t('access:reads'), width: 'lg:w-28' },
          { name: i18n.t('access:columns.origin') },
        ]}
      >
        <TableBody>
          {rows.map(({ key, label, origin, target }) => (
            <TableRow key={key}>
              <TableCell className="wrap-anywhere whitespace-normal">
                <span className="font-medium">{label}</span>
              </TableCell>
              <TableCell>
                {origin.kind === 'NONE' ? i18n.t('access:readsNot') : i18n.t('access:reads')}
              </TableCell>
              <TableCell className="whitespace-normal">
                <span className="flex flex-wrap items-center gap-x-md gap-y-xs text-text-2">
                  <OriginText companyId={companyId} data={data} origin={origin} />
                  {origin.kind === 'HERE' && target !== undefined && (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={i18n.t('access:removeNamed', {
                        name: target.label,
                        place: data.placeName(place),
                      })}
                      disabled={remove.isPending}
                      onClick={() =>
                        remove.mutate({
                          params: { companyId },
                          body: {
                            to: target.to,
                            lake: withoutMark(data.grantOf.get(target.key)?.lake ?? NO_LAKE, place),
                          },
                        })
                      }
                    >
                      {i18n.t('access:remove')}
                    </Button>
                  )}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </FramedTable>
      {remove.isError && <Alert tone="danger">{sentenceOf(remove.error)}</Alert>}
    </div>
  )
}
