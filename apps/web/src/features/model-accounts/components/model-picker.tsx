import type { Effort, ModelId, Provider } from '@conexus/contracts'
import { runningEffort } from '@conexus/contracts'
import { ChevronDownIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import type { PickerGroup } from '../../../components/ui/picker.tsx'
import { Picker } from '../../../components/ui/picker.tsx'
import { Separator } from '../../../components/ui/separator.tsx'
import { Slider } from '../../../components/ui/slider.tsx'
import { cn } from '../../../platform/cn.ts'
import { EFFORT_LABELS, plain } from '../utils/accounts.ts'
import { modelLabel } from '../utils/model-label.ts'
import { ProviderMark } from './provider-mark.tsx'

/** Models shown at once: the registry holds thousands, and a search narrows them. */
const SHOWN = 50

/** The level the person reads and sets, for a model that lists more than `off`. */
export type EffortChoice = { value: Effort; onChange: (effort: Effort) => void }

/**
 * One model of the registry as `provider/model`, picked from a search over groups by provider,
 * each model beside its provider's mark. With `effort`, the popup also holds the levels the model
 * accepts, and none when it accepts only one. The button holds the name and, lighter beside it,
 * the level, only when there is one and only from `md`: `off` is not named, and under `md` the
 * popup holds the level. Both sit in a box one line high, so when they do not fit together the
 * level yields first and only then the name truncates. `name` is the button's accessible name.
 */
export function ModelPicker(props: {
  providers: readonly Provider[]
  value: ModelId | null
  name: string
  id?: string
  className?: string
  onChange: (model: ModelId) => void
  effort?: EffortChoice
}) {
  const { t } = useTranslation('model-accounts')
  const [search, setSearch] = useState('')
  const { groups, matched } = useMemo(
    () => groupsOf(props.providers, search),
    [props.providers, search],
  )
  const levels = props.providers
    .flatMap((provider) => provider.models)
    .find((one) => one.id === props.value)?.efforts
  const choice =
    props.effort !== undefined && levels !== undefined && levels.length > 1
      ? { effort: props.effort, levels }
      : null
  // A model the list no longer offers (its account was removed) keeps the level it was saved with.
  const running =
    choice !== null
      ? runningEffort(choice.levels, choice.effort.value)
      : levels === undefined
        ? props.effort?.value
        : undefined
  const none = props.providers.length === 0 ? t('picker.connect') : t('picker.none')

  return (
    <Picker<ModelId>
      label={props.name}
      trigger={
        <Trigger id={props.id} className={props.className} model={props.value} effort={running} />
      }
      groups={groups}
      value={props.value ?? undefined}
      // The list holds only what the accounts serve; the button names the chosen model.
      chosen={undefined}
      onPick={props.onChange}
      more={{ kind: 'END' }}
      read={{ kind: 'READY' }}
      search={{ text: search, onText: setSearch }}
      searchLabel={t('picker.search')}
      noMatch={none}
      empty={<span>{none}</span>}
      footer={
        <>
          {matched > SHOWN && (
            <p className="px-md py-xs text-label text-text-2">
              {t('picker.showing', { shown: SHOWN, matched })}
            </p>
          )}
          {choice !== null && <EffortLevels levels={choice.levels} effort={choice.effort} />}
        </>
      }
    />
  )
}

/** The button: the provider's mark, the model's name and, when there is one, its level. */
function Trigger({
  model,
  effort,
  className,
  ...props
}: ComponentProps<typeof Button> & {
  model: ModelId | null
  effort: Effort | undefined
  className: string | undefined
}) {
  const { t } = useTranslation('model-accounts')
  const label = model === null ? null : modelLabel(model)
  return (
    <Button {...props} variant="ghost" className={cn('max-w-full min-w-0 shrink', className)}>
      {model !== null && <ProviderMark provider={providerOf(model)} />}
      <span className="flex h-lh min-w-0 flex-wrap gap-x-xs overflow-hidden">
        <span className="truncate text-text">
          {label !== null && <span className="@max-[26rem]:hidden">{vendorOf(label)}</span>}
          {label === null ? t('picker.choose') : withoutVendor(label)}
        </span>
        {effort !== undefined && effort !== 'off' && (
          <span className="shrink-0 font-normal text-text-2 max-md:hidden">
            {EFFORT_LABELS[effort]}
          </span>
        )}
      </span>
      <ChevronDownIcon aria-hidden="true" className="pointer-events-none size-4 text-text-2" />
    </Button>
  )
}

const VENDOR = 'Claude '

/** The word the first name carries that a narrow row drops: "Claude " of "Claude Sonnet 5.5". */
function vendorOf(label: string): string {
  return label.startsWith(VENDOR) ? VENDOR : ''
}

function withoutVendor(label: string): string {
  return label.startsWith(VENDOR) ? label.slice(VENDOR.length) : label
}

/** The provider of `provider/model`, the part before the slash. */
function providerOf(model: ModelId): string {
  return model.slice(0, model.indexOf('/'))
}

/** The models that match the search, up to what shows at once, grouped by provider. */
function groupsOf(providers: readonly Provider[], search: string) {
  const wanted = plain(search.trim())
  const groups: PickerGroup<ModelId>[] = []
  let count = 0
  let matched = 0
  for (const provider of providers) {
    const items = []
    for (const model of provider.models) {
      const label = modelLabel(model.id)
      if (!plain(label).includes(wanted) && !plain(model.id).includes(wanted)) continue
      matched += 1
      if (count >= SHOWN) continue
      count += 1
      const icon = <ProviderMark provider={provider.id} className="text-text-2" />
      items.push({ value: model.id, label, icon })
    }
    if (items.length > 0) groups.push({ label: provider.name, items })
  }
  return { groups, matched }
}

/** "Raciocínio": the level named above a pill with a stop per level, as the old picker drew it. */
function EffortLevels(props: { levels: readonly [Effort, ...Effort[]]; effort: EffortChoice }) {
  const { t } = useTranslation('model-accounts')
  const [dragged, setDragged] = useState<number | null>(null)
  const saved = props.levels.indexOf(runningEffort(props.levels, props.effort.value))
  const shown = props.levels[dragged ?? saved]
  return (
    <div>
      <Separator />
      <div className="flex flex-col gap-sm p-md">
        <span className="text-label text-text">{t('picker.reasoning')}</span>
        <span aria-hidden="true" className="self-center text-label text-accent-text">
          {shown === undefined ? '' : EFFORT_LABELS[shown]}
        </span>
        <Slider
          label={t('picker.reasoning')}
          min={0}
          max={props.levels.length - 1}
          step={1}
          value={dragged ?? saved}
          getAriaValueText={(_text, index) => {
            const level = props.levels[index]
            return level === undefined ? '' : EFFORT_LABELS[level]
          }}
          onValueChange={(next) => setDragged(next)}
          onValueCommitted={(next) => {
            setDragged(null)
            const level = props.levels[next]
            if (level !== undefined && level !== props.effort.value) props.effort.onChange(level)
          }}
        />
      </div>
    </div>
  )
}
