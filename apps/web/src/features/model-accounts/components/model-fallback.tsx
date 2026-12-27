import type { CompanyId, ModelFallback, ModelId, Provider } from '@conexus/contracts'
import { MODEL_FALLBACK_MAX_LENGTH, setModelFallback } from '@conexus/contracts'
import { ArrowDownIcon, ArrowUpIcon, XIcon } from 'lucide-react'
import type { ReactNode, RefObject } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SeenNotice } from '../../../components/changed-notice.tsx'
import { SettingsSection } from '../../../components/settings-section.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Card } from '../../../components/ui/card.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Label } from '../../../components/ui/label.tsx'
import { Switch } from '../../../components/ui/switch.tsx'
import { shownOnScreen, useEdit } from '../../../platform/use-edit.ts'
import { sendFallback } from '../api/queries.ts'
import type { Move } from '../hooks/use-move-feedback.ts'
import { useMoveFeedback } from '../hooks/use-move-feedback.ts'
import { refusalText } from '../utils/accounts.ts'
import { modelLabel } from '../utils/model-label.ts'
import { ModelPicker } from './model-picker.tsx'

function swapped(chain: readonly ModelId[], index: number, by: -1 | 1): ModelId[] {
  const next = [...chain]
  const other = next[index + by]
  const here = next[index]
  if (other === undefined || here === undefined) return next
  next[index + by] = here
  next[index] = other
  return next
}

/** Where the person pressed: the switch, a model's place in the chain, or "Adicionar". */
type PressedAt = 'switch' | 'add' | number

/**
 * The section's one write and where the person pressed for it: someone else's change is said there,
 * and the controls stay held until "Ver como está agora".
 */
function useFallbackWrite(companyId: CompanyId, fallback: ModelFallback) {
  const edit = useEdit(
    setModelFallback,
    sendFallback,
    { params: { companyId } },
    { fallback: { enabled: fallback.enabled, chain: fallback.chain } },
  )
  const [pressedAt, setPressedAt] = useState<PressedAt>('switch')
  const pending = edit.write.isPending
  return {
    pending,
    held: pending || edit.changed,
    pressedAt,
    refusal: edit.changed ? <SeenNotice error={edit.write.error} onSee={edit.reopen} /> : undefined,
    failed: edit.write.isError && !edit.changed ? refusalText(edit.write.error) : undefined,
    send(at: PressedAt, next: { enabled: boolean; chain: readonly ModelId[] }) {
      setPressedAt(at)
      return edit.pick('fallback', { enabled: next.enabled, chain: [...next.chain] })
    },
  }
}

/**
 * The company's automatic switch: when the accounts of the model a turn started with run out, the
 * turn goes on with the next model of this chain. Off until someone turns it on. Each change is
 * one write over the switch and chain on screen, like the accounts' arrows: the controls wait for
 * the answer, and the section shows what the Hub holds (code C26). A write refused for someone
 * else's change is said where it was pressed, and the controls wait for "Ver como está agora".
 */
export function ModelFallbackSection(props: {
  companyId: CompanyId
  providers: readonly Provider[]
  fallback: ModelFallback
}) {
  const { t } = useTranslation('model-accounts')
  const { fallback } = props
  const write = useFallbackWrite(props.companyId, fallback)
  const { held, pressedAt, refusal } = write
  const section = useRef<HTMLElement>(null)
  const chain = fallback.chain
  const feedback = useMoveFeedback<HTMLOListElement>(
    chain.map((model) => ({ id: model, label: modelLabel(model) })),
    t('fallback.queueName'),
    write.pending,
  )

  function save(
    at: PressedAt,
    next: { enabled: boolean; chain: readonly ModelId[] },
    onSaved?: () => void,
  ) {
    void write.send(at, next).then(
      (saved) => (saved ? onSaved?.() : feedback.forget()),
      (error: unknown) => {
        feedback.forget()
        shownOnScreen(error)
      },
    )
  }

  function move(index: number, direction: Move) {
    const model = chain[index]
    if (model === undefined) return
    feedback.expect(model, direction)
    save(index, {
      enabled: fallback.enabled,
      chain: swapped(chain, index, direction === 'up' ? -1 : 1),
    })
  }

  return (
    <SettingsSection
      ref={section}
      id="fallback"
      title={t('fallback.title')}
      description={t('fallback.text')}
    >
      <AutoSwitch
        enabled={fallback.enabled}
        busy={held}
        onChange={(enabled) => save('switch', { enabled, chain })}
      />
      {pressedAt === 'switch' && refusal}
      <ChainList
        chain={chain}
        busy={held}
        box={feedback.box}
        onMove={move}
        onRemove={(model) =>
          save(
            chain.indexOf(model),
            { enabled: fallback.enabled, chain: chain.filter((one) => one !== model) },
            () => section.current?.focus(),
          )
        }
        refusal={typeof pressedAt === 'number' ? { at: pressedAt, notice: refusal } : undefined}
      />
      <p role="status" className="sr-only">
        {feedback.said}
      </p>
      <AddModel
        providers={props.providers}
        chain={chain}
        busy={held}
        onAdd={(model, onSaved) =>
          save('add', { enabled: fallback.enabled, chain: [...chain, model] }, () => {
            onSaved()
            section.current?.focus()
          })
        }
      />
      {pressedAt === 'add' && refusal}
      <FieldError>{write.failed}</FieldError>
    </SettingsSection>
  )
}

/** The switch itself. It is disabled while its write runs, which drops its focus: it returns after. */
function AutoSwitch(props: {
  enabled: boolean
  busy: boolean
  onChange: (enabled: boolean) => void
}) {
  const { t } = useTranslation('model-accounts')
  const id = useId()
  const control = useRef<HTMLElement>(null)
  const pressed = useRef(false)
  useEffect(() => {
    if (props.busy || !pressed.current) return
    pressed.current = false
    control.current?.focus()
  })
  return (
    <div className="flex items-center gap-sm">
      <Switch
        id={id}
        ref={control}
        checked={props.enabled}
        disabled={props.busy}
        onCheckedChange={(enabled) => {
          pressed.current = true
          props.onChange(enabled)
        }}
      />
      <Label htmlFor={id}>{t('fallback.toggle')}</Label>
    </div>
  )
}

/** The switch's models in order, each with its arrows and a way out of the queue. */
function ChainList(props: {
  chain: readonly ModelId[]
  busy: boolean
  box: RefObject<HTMLOListElement | null>
  onMove: (index: number, direction: Move) => void
  onRemove: (model: ModelId) => void
  /** Said under the row at `at`, or the last one, or under the empty chain's words. */
  refusal: { at: number; notice: ReactNode } | undefined
}) {
  const { t } = useTranslation('model-accounts')
  const { chain, busy, refusal } = props
  if (chain.length === 0)
    return (
      <>
        <p className="text-text-2">{t('fallback.empty')}</p>
        {refusal?.notice}
      </>
    )
  const under = refusal && Math.min(refusal.at, chain.length - 1)
  return (
    <Card className="items-stretch gap-0 p-0">
      <ol ref={props.box} className="flex flex-col">
        {chain.map((model, index) => (
          <li
            key={model}
            className="flex flex-wrap items-center gap-md border-line border-b px-md py-xs last:border-b-0"
          >
            <span className="w-4 font-mono text-fact text-text-2">{index + 1}</span>
            <span className="min-w-0 flex-1 break-words">{modelLabel(model)}</span>
            <span className="flex gap-sm">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('fallback.up', { model: modelLabel(model) })}
                data-move={`${model}:up`}
                disabled={index === 0 || busy}
                onClick={() => props.onMove(index, 'up')}
              >
                <ArrowUpIcon aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('fallback.down', { model: modelLabel(model) })}
                data-move={`${model}:down`}
                disabled={index === chain.length - 1 || busy}
                onClick={() => props.onMove(index, 'down')}
              >
                <ArrowDownIcon aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('fallback.remove', { model: modelLabel(model) })}
                disabled={busy}
                onClick={() => props.onRemove(model)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </span>
            {under === index && refusal?.notice && (
              <div className="w-full py-xs">{refusal.notice}</div>
            )}
          </li>
        ))}
      </ol>
    </Card>
  )
}

/** The model to add to the queue, chosen from the company's providers; the field empties once it is saved. */
function AddModel(props: {
  providers: readonly Provider[]
  chain: readonly ModelId[]
  busy: boolean
  onAdd: (model: ModelId, onSaved: () => void) => void
}) {
  const { t } = useTranslation('model-accounts')
  const pickerId = useId()
  const [picked, setPicked] = useState<ModelId | null>(null)
  const added =
    picked !== null &&
    !props.chain.includes(picked) &&
    props.chain.length < MODEL_FALLBACK_MAX_LENGTH
      ? picked
      : null
  return (
    <div className="flex flex-wrap items-end gap-md">
      <Field className="min-w-0 max-w-column flex-1">
        <FieldLabel htmlFor={pickerId}>{t('fallback.model')}</FieldLabel>
        <ModelPicker
          id={pickerId}
          providers={props.providers}
          value={picked}
          name={t('fallback.model')}
          className="justify-between border-line bg-surface"
          onChange={setPicked}
        />
      </Field>
      <Button
        disabled={added === null || props.busy}
        onClick={() => added !== null && props.onAdd(added, () => setPicked(null))}
      >
        {t('fallback.add')}
      </Button>
    </div>
  )
}
