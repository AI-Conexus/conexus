import type { LakeLayer, LakeTableName } from '@conexus/hub-api'
import { ArrowRightLeftIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import { Dialog, DialogBody, DialogContent, DialogFooter } from '../../../components/ui/dialog.tsx'
import { RadioGroup, RadioGroupItem } from '../../../components/ui/radio-group.tsx'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { useMay } from '../utils/member.ts'

function Choice({ layer, name }: { layer: LakeLayer; name: LakeTableName }) {
  const id = useId()
  return (
    <div className="flex min-h-row items-center gap-sm rounded-control px-sm has-data-checked:bg-raised has-data-checked:shadow-1 pointer-coarse:min-h-11">
      <RadioGroupItem id={id} value={name} aria-labelledby={`${id}-name`} />
      <label
        id={`${id}-name`}
        htmlFor={id}
        className="min-w-0 wrap-anywhere font-mono text-fact"
      >
        {sqlNameOf(layer, name)}
      </label>
    </div>
  )
}

function PickForm(props: {
  layer: LakeLayer
  tables: readonly LakeTableName[]
  onCancel: () => void
  onPick: (table: LakeTableName) => void
}) {
  const { t } = useTranslation('copies')
  const [table, setTable] = useState<LakeTableName | null>(null)
  return (
    <>
      <DialogBody>
        <RadioGroup
          aria-label={t('moveHere.pick')}
          className="gap-0 rounded-control bg-surface-3 px-xs py-sm"
          value={table ?? ''}
          onValueChange={(value) => setTable(props.tables.find((one) => one === value) ?? null)}
        >
          {props.tables.map((name) => (
            <Choice key={name} layer={props.layer} name={name} />
          ))}
        </RadioGroup>
      </DialogBody>
      <DialogFooter>
        <div className="flex justify-end gap-md">
          <Button onClick={props.onCancel}>{t('moveHere.cancel')}</Button>
          <Button
            variant="primary"
            disabled={table === null}
            onClick={() => {
              if (table !== null) props.onPick(table)
            }}
          >
            {t('moveHere.continue')}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

/**
 * An empty folder's way to fill it: which of the layer's tables comes here, then the Mover. Off for
 * who does not move tables, whom the page's head already tells who does.
 */
export function MoveHere(props: {
  layer: LakeLayer
  /** The layer's tables outside the folder. */
  tables: readonly LakeTableName[]
  onPick: (table: LakeTableName) => void
}) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button disabled={!may.manageDataGrants} onClick={() => setOpen(true)}>
        <ArrowRightLeftIcon aria-hidden="true" />
        {t('moveHere.button')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="fields" title={t('moveHere.pick')}>
          <PickForm
            layer={props.layer}
            tables={props.tables}
            onCancel={() => setOpen(false)}
            onPick={(table) => {
              setOpen(false)
              props.onPick(table)
            }}
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
