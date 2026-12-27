import type { CompanyId } from '@conexus/contracts'
import { withMark } from '@conexus/contracts'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Checkbox } from '../../../components/ui/checkbox.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import { changesBetween } from '../../../platform/use-edit.ts'
import { dataGrantsQuery, sendLakeAccess } from '../api/queries.ts'
import type { AccessData } from '../hooks/use-access-data.ts'
import { NO_LAKE, PLACE_GONE, useAccessData } from '../hooks/use-access-data.ts'
import type { Origin, Place } from '../utils/reach.ts'
import { originOf } from '../utils/reach.ts'
import { receivers, teamName } from './who-reads.tsx'

/** Why a target already reads the place, beside its box. */
function already(t: TFunction<'access'>, data: AccessData, origin: Origin): string | undefined {
  switch (origin.kind) {
    case 'NONE':
    case 'ROLE':
      return undefined
    case 'HERE':
      return t('give.already.here')
    case 'ABOVE':
      return t('give.already.above', { place: data.placeName(origin.at) })
    case 'THROUGH':
      return origin.to.kind === 'TEAM'
        ? t('give.already.team', { team: teamName(data, origin) })
        : t('give.already.company')
    default:
      return origin satisfies never
  }
}

function GiveForm(props: {
  companyId: CompanyId
  place: Place
  onDone: () => void
  onSee: () => void
}) {
  const { t } = useTranslation(['access', 'identity'])
  const { companyId, place } = props
  const data = useAccessData(companyId)
  const stands = data.stands(place)
  const send = useMutation(sendLakeAccess)
  const [chosen, setChosen] = useState<readonly string[]>([])
  const [giving, setGiving] = useState(false)
  const rows = receivers(data).map((target) => ({
    target,
    note: already(t, data, originOf(target.to, place, data.granted, data.teams, data.names)),
  }))

  // One change per target, from the grants this screen read, in order: the first refusal stops the
  // rest.
  async function give() {
    setGiving(true)
    for (const { target } of rows.filter((row) => chosen.includes(row.target.key))) {
      const from = data.grantOf.get(target.key)?.lake ?? NO_LAKE
      const changes = changesBetween(from, withMark(from, place))
      try {
        // Nothing to send when another administrator gave it since this dialog opened.
        if (changes !== undefined)
          await send.mutateAsync({
            params: { companyId },
            body: { to: target.to, place, ...changes },
          })
        setChosen((before) => before.filter((key) => key !== target.key))
      } catch {
        // Every write, refused or not, has the grants read again (platform/cache.ts): who was given shows given.
        setGiving(false)
        return
      }
    }
    setGiving(false)
    props.onDone()
  }

  return (
    <>
      <DialogBody>
        <div className="flex flex-col gap-md">
          <ul className="flex flex-col divide-y divide-line">
            {rows.map(({ target, note }) => (
              <li key={target.key} className="flex min-h-row items-center gap-sm">
                <Checkbox
                  aria-label={target.label}
                  checked={note !== undefined || chosen.includes(target.key)}
                  disabled={note !== undefined || giving || !stands}
                  onCheckedChange={(on) =>
                    setChosen((before) =>
                      on ? [...before, target.key] : before.filter((key) => key !== target.key),
                    )
                  }
                />
                <span className={note === undefined ? 'flex-1' : 'flex-1 text-text-2'}>
                  {target.label}
                </span>
                {note !== undefined && <span className="text-eyebrow text-text-2">{note}</span>}
              </li>
            ))}
          </ul>
          <p className="text-text-2">{t('give.note')}</p>
        </div>
      </DialogBody>
      <DialogFooter>
        {/* One notice for both: a tap reads the lake again, and the notice that was tapped has to be
            the one that then looks at what was read. */}
        {(!stands || send.isError) && (
          <SeenNotice error={stands ? send.error : PLACE_GONE} onSee={props.onSee} />
        )}
        <div className="flex justify-end gap-md">
          <Button onClick={props.onDone}>{t('identity:cancel')}</Button>
          <Button
            variant="primary"
            disabled={chosen.length === 0 || giving || !stands}
            onClick={() => void give()}
          >
            {t('give.button')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

/**
 * "Dar acesso" and its dialog for one place. The dialog keeps the place and the title it was opened
 * with: what is read afterwards never retargets it.
 */
export function GiveAccess(props: {
  companyId: CompanyId
  place: Place
  /** Shows the place as it stands now, for one that no longer does. */
  onSee: () => void
}): ReactNode {
  const { t } = useTranslation('access')
  const { companyId, place } = props
  const data = useAccessData(companyId)
  const grants = useSuspenseQuery(dataGrantsQuery(companyId))
  const [open, setOpen] = useState(false)
  const [asked, setAsked] = useState({ place, name: data.placeName(place) })
  return (
    <>
      {data.stands(place) && (
        <Button
          variant="primary"
          onClick={() => {
            // Another administrator may have changed someone's grants since the page was read.
            void grants.refetch()
            setAsked({ place, name: data.placeName(place) })
            setOpen(true)
          }}
        >
          <PlusIcon aria-hidden />
          {t('give.button')}
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="fields"
          title={t('give.title', { place: asked.name })}
          description={t(asked.place.kind === 'TABLE' ? 'give.thisTable' : 'give.insideToo')}
        >
          <GiveForm
            companyId={companyId}
            place={asked.place}
            onDone={() => setOpen(false)}
            onSee={() => {
              setOpen(false)
              if (!data.stands(asked.place)) props.onSee()
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
