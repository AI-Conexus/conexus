import type { FailureCode } from '@conexus/contracts'
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema'
import { EyeIcon, EyeOffIcon } from 'lucide-react'
import type { ComponentProps, ReactNode, Ref } from 'react'
import { useId, useState } from 'react'
import type { DefaultValues, FieldValues, Path, UseFormReturn } from 'react-hook-form'
import { FormProvider, useForm, useFormContext } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import { keepsAttemptKey } from '../platform/attempt-key.ts'
import { cn } from '../platform/cn.ts'
import { HubFailure, sentenceOf } from '../platform/hub.ts'
import { Alert } from './ui/alert.tsx'
import { Button } from './ui/button.tsx'
import { Field, FieldError, FieldGroup, FieldLabel } from './ui/field.tsx'
import { Input } from './ui/input.tsx'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from './ui/input-group.tsx'
import { Textarea } from './ui/textarea.tsx'

/** A form checked by the operation's own body schema from `packages/contracts` (web W23). */
export function useSchemaForm<I extends FieldValues, O>(
  schema: z.ZodType<O, I>,
  defaultValues: DefaultValues<I>,
  mode: 'onSubmit' | 'onBlur' = 'onSubmit',
): UseFormReturn<I, unknown, O> {
  return useForm<I, unknown, O>({
    resolver: standardSchemaResolver(schema),
    defaultValues,
    mode,
    reValidateMode: mode === 'onBlur' ? 'onBlur' : 'onChange',
  })
}

export function Form<I extends FieldValues, O>(props: {
  form: UseFormReturn<I, unknown, O>
  onSubmit: (values: O) => Promise<void>
  /** The form fills a `fields` dialog, so its body can scroll between the header and the footer. */
  fill?: boolean
  children: ReactNode
}) {
  return (
    <FormProvider {...props.form}>
      <form
        noValidate
        onSubmit={props.form.handleSubmit(props.onSubmit)}
        className={cn('w-full', props.fill && 'flex min-h-0 flex-1 flex-col')}
      >
        <FieldGroup className={cn(props.fill && 'min-h-0 flex-1')}>{props.children}</FieldGroup>
      </form>
    </FormProvider>
  )
}

/**
 * What a field shows for its error: its message, and the attributes that tie it to the control. A
 * refusal the Hub put on the field with `setError` shows the Hub's sentence; a schema error shows
 * `invalid` when given, in the person's words, and the schema's message otherwise.
 */
export function useFieldError(name: string, invalid?: string) {
  const { formState, getFieldState } = useFormContext()
  const id = useId()
  // `getFieldState` reads a nested name, such as `tests.0.control`.
  const { error } = getFieldState(name, formState)
  const sentence = typeof error?.message === 'string' ? error.message : undefined
  const message = error?.type === 'server' ? sentence : (invalid ?? sentence)
  const errorId = `${id}-error`
  return {
    id,
    errorId,
    message: error ? message : undefined,
    field: { 'data-invalid': error ? true : undefined },
    control: {
      'aria-invalid': error ? true : undefined,
      'aria-describedby': error ? errorId : undefined,
    },
  }
}

type Reveal = 'password' | 'confirmation'

function RevealInput({
  reveals,
  ...props
}: Omit<ComponentProps<typeof InputGroupInput>, 'type'> & { reveals: Reveal }) {
  const { t } = useTranslation('common')
  const [visible, setVisible] = useState(false)
  const Icon = visible ? EyeOffIcon : EyeIcon
  // Each eye is named by what it shows, so two on one screen are told apart.
  const [show, hide] =
    reveals === 'password'
      ? [t('password.show'), t('password.hide')]
      : [t('password.showConfirm'), t('password.hideConfirm')]
  return (
    <InputGroup>
      <InputGroupInput type={visible ? 'text' : 'password'} {...props} />
      <InputGroupAddon align="inline-end" className="pr-0">
        <InputGroupButton
          aria-label={visible ? hide : show}
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
        >
          <Icon aria-hidden="true" />
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}

export function TextField(props: {
  name: string
  label: string
  type: 'email' | 'password' | 'text'
  autoComplete: string
  invalid?: string
  maxLength?: number
  hint?: ReactNode
  /** A password with an eye inside the field that shows what was typed, named by what it shows. */
  reveal?: Reveal
}) {
  const { register } = useFormContext()
  const shown = useFieldError(props.name, props.invalid)
  const hintId = `${shown.id}-hint`
  const described =
    [props.hint === undefined ? undefined : hintId, shown.control['aria-describedby']]
      .filter(Boolean)
      .join(' ') || undefined
  const bound = {
    id: shown.id,
    autoComplete: props.autoComplete,
    maxLength: props.maxLength,
    ...shown.control,
    'aria-describedby': described,
    ...register(props.name),
  }
  return (
    <Field {...shown.field}>
      <FieldLabel htmlFor={shown.id}>{props.label}</FieldLabel>
      {props.reveal ? (
        <RevealInput reveals={props.reveal} {...bound} />
      ) : (
        <Input type={props.type} {...bound} />
      )}
      {props.hint !== undefined && (
        <p id={hintId} className="text-label text-text-2">
          {props.hint}
        </p>
      )}
      <FieldError id={shown.errorId}>{shown.message}</FieldError>
    </Field>
  )
}

/** The lines a code field numbers at least, so an empty one still shows its room. */
const GUTTER_MIN = 6

/** The line numbers beside a code field, kept level with the text when it scrolls. */
function Gutter({ lines, scrolled }: { lines: number; scrolled: number }) {
  return (
    <div
      aria-hidden="true"
      data-slot="code-gutter"
      ref={(node) => {
        if (node !== null) node.scrollTop = scrolled
      }}
      className="max-h-48 min-h-36 shrink-0 select-none overflow-hidden border-line border-r bg-surface-3/40 px-md py-md text-right font-mono text-base leading-5 text-text-2 tabular-nums md:text-body"
    >
      {Array.from({ length: Math.max(lines, GUTTER_MIN) }, (_, at) => at + 1).map((number) => (
        <div key={number}>{number}</div>
      ))}
    </div>
  )
}

/**
 * A field for code: a longer text in the mono face, grown with it, with no spell check and the
 * number of each line beside it. `inputRef` lends the text's own element, for what a caller does at
 * the cursor.
 */
export function CodeField(props: {
  name: string
  label: string
  invalid?: string
  maxLength?: number
  placeholder?: string
  /** The label names the field to a screen reader only: the page around it already says what it is. */
  labelHidden?: boolean
  inputRef?: Ref<HTMLTextAreaElement>
  /** Inside a card that already draws the edge. */
  flat?: boolean
}) {
  const { register, watch } = useFormContext()
  const shown = useFieldError(props.name, props.invalid)
  const [scrolled, setScrolled] = useState(0)
  const written: unknown = watch(props.name)
  const lines = typeof written === 'string' ? written.split('\n').length : 1
  const { ref, ...bound } = register(props.name)
  return (
    <Field {...shown.field}>
      <FieldLabel htmlFor={shown.id} className={props.labelHidden ? 'sr-only' : undefined}>
        {props.label}
      </FieldLabel>
      <div
        className={cn(
          'flex min-w-0 overflow-hidden rounded-control bg-raised focus-within:focus-field',
          !props.flat && 'shadow-1',
        )}
      >
        <Gutter lines={lines} scrolled={scrolled} />
        <Textarea
          id={shown.id}
          spellCheck={false}
          wrap="off"
          className="min-h-36 rounded-none bg-transparent py-md font-mono leading-5 shadow-none"
          maxLength={props.maxLength}
          placeholder={props.placeholder}
          {...shown.control}
          {...bound}
          ref={(node) => {
            ref(node)
            if (typeof props.inputRef === 'function') props.inputRef(node)
            else if (props.inputRef) props.inputRef.current = node
          }}
          onScroll={(event) => setScrolled(event.currentTarget.scrollTop)}
        />
      </div>
      <FieldError id={shown.errorId}>{shown.message}</FieldError>
    </Field>
  )
}

/** The refusal that belongs to the whole form, such as a sign-in refusal (web W23). */
export function FormAlert() {
  const { formState } = useFormContext()
  const message = formState.errors.root?.server?.message
  if (!message) return null
  return <Alert tone="danger">{message}</Alert>
}

/** Puts the sentence for a failure on a field, or on the whole form when no field is named. */
export function setServerError<I extends FieldValues, O>(
  form: UseFormReturn<I, unknown, O>,
  error: unknown,
  field?: Path<I>,
) {
  form.setError(field ?? 'root.server', {
    type: 'server',
    message: sentenceOf(error),
  })
}

/**
 * A create's failure on its form: on the field `fieldOf` blames for its code (web W23), `unconfirmed`
 * when the Hub may have acted and the key stays (web W24), its sentence otherwise.
 */
export function setWriteError<I extends FieldValues, O>(
  form: UseFormReturn<I, unknown, O>,
  error: unknown,
  unconfirmed: string,
  fieldOf: Partial<Record<FailureCode, Path<I>>> = {},
) {
  const field = error instanceof HubFailure ? fieldOf[error.code] : undefined
  if (keepsAttemptKey(error) && field === undefined) {
    form.setError('root.server', { type: 'server', message: unconfirmed })
  } else setServerError(form, error, field)
}

export function SubmitButton(props: {
  idle: string
  pending: string
  label?: string
  /** Off while what the submit depends on is not read. */
  disabled?: boolean
}) {
  const { formState } = useFormContext()
  return (
    <Button
      type="submit"
      variant="primary"
      aria-label={props.label}
      disabled={formState.isSubmitting || props.disabled === true}
    >
      {formState.isSubmitting ? props.pending : props.idle}
    </Button>
  )
}
