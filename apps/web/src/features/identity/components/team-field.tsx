import type { CompanyId, TeamId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { teamsQuery } from '../api/team-queries.ts'

/** The groups an invitation puts the person in when they accept; none while there is no group. */
export function TeamField(props: {
  companyId: CompanyId
  chosen: readonly TeamId[]
  onChange: (chosen: TeamId[]) => void
}) {
  const { t } = useTranslation('identity')
  const { data } = useQuery(teamsQuery(props.companyId))
  const label = useId()
  if (data === undefined || data.teams.length === 0) return null
  return (
    <fieldset aria-labelledby={label} className="flex flex-col gap-sm">
      <span id={label} className="text-label">
        {t('teamsOptional')}
      </span>
      {data.teams.map((team) => (
        <div key={team.id} className="flex min-w-0 items-center gap-sm">
          <Checkbox
            aria-label={team.name}
            checked={props.chosen.includes(team.id)}
            onCheckedChange={(on) =>
              props.onChange(
                on ? [...props.chosen, team.id] : props.chosen.filter((id) => id !== team.id),
              )
            }
          />
          <span className="wrap-anywhere">{team.name}</span>
        </div>
      ))}
    </fieldset>
  )
}
