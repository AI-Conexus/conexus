import type { CompanyId } from '@conexus/hub-api'
import { TREATMENT_TESTS_MAX } from '@conexus/hub-api'
import { useId } from 'react'
import { get, useController, useFieldArray, useFormContext, useWatch } from 'react-hook-form'
import { CodeField } from '../../../components/form.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Field, FieldError, FieldLabel } from '../../../components/ui/field.tsx'
import { Input } from '../../../components/ui/input.tsx'
import { ChoiceSelect } from '../../../components/ui/select.tsx'
import { useTreatedTables } from '../api/queries.ts'
import {
  ACCEPTED_LABEL,
  ADD_TEST,
  CHECK,
  COLUMN_LABEL,
  COLUMNS_LABEL,
  contractReason,
  KIND_LABEL,
  KINDS,
  LEVEL_LABEL,
  LEVELS,
  matchSentence,
  NO_TEST,
  REMOVE,
  removeName,
  TABLE_LABEL,
  TARGET_COLUMN_LABEL,
  TESTS,
  TOO_MANY_TESTS,
  tableNamed,
  testNumber,
  testRefusal,
} from '../tests-text.ts'
import type { DraftTest } from '../utils/tests-draft.ts'
import { newDraft, TEST_KINDS } from '../utils/tests-draft.ts'

type Values = { tests: DraftTest[] }
/** Where the form's own check puts a refused column, in the contract's shape, which is not the draft's. */
const COLUMN_ERRORS = ['column', 'columns', 'to.column', 'measure.column']
type Name = `tests.${number}.${keyof DraftTest}`

function Text(props: { name: Name; label: string }) {
  const { register } = useFormContext()
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{props.label}</FieldLabel>
      <Input id={id} type="text" autoComplete="off" spellCheck={false} {...register(props.name)} />
    </Field>
  )
}

function Choice(props: { name: Name; label: string; items: { value: string; label: string }[] }) {
  const { field } = useController({ name: props.name })
  return (
    <Field>
      <span className="font-body text-label text-text">{props.label}</span>
      <ChoiceSelect
        label={props.label}
        value={String(field.value)}
        items={props.items}
        onValueChange={(next) => next !== null && field.onChange(next)}
      />
    </Field>
  )
}

function Relation(props: { companyId: CompanyId; at: `tests.${number}` }) {
  const tables = useTreatedTables(props.companyId).data?.tables ?? []
  const items = tables.map(({ layer, name }) => ({
    value: `${layer}.${name}`,
    label: tableNamed(tables, { layer, table: name }),
  }))
  return (
    <>
      <Text name={`${props.at}.column`} label={COLUMN_LABEL} />
      <Choice name={`${props.at}.target`} label={TABLE_LABEL} items={items} />
      <Text name={`${props.at}.targetColumn`} label={TARGET_COLUMN_LABEL} />
    </>
  )
}

function Match(props: { at: `tests.${number}`; draft: DraftTest; invalid: string }) {
  const { at, draft } = props
  const column = draft.column.trim() || 'uma coluna'
  return (
    <>
      <Choice
        name={`${at}.measure`}
        label={CHECK}
        items={[
          { value: 'COUNT', label: matchSentence('COUNT', column) },
          { value: 'SUM', label: matchSentence('SUM', 'uma coluna') },
        ]}
      />
      {draft.measure === 'SUM' && <Text name={`${at}.column`} label={COLUMN_LABEL} />}
      {/* The Hub's refusal of this SQL shows on it, as the SQL's own does. */}
      <CodeField
        name={`${at}.control`}
        label={matchSentence(draft.measure, column)}
        invalid={props.invalid}
      />
    </>
  )
}

function OfKind(props: {
  companyId: CompanyId
  at: `tests.${number}`
  draft: DraftTest
  invalid: string
}) {
  const { at, draft } = props
  switch (draft.kind) {
    case 'NOT_NULL':
      return <Text name={`${at}.column`} label={COLUMN_LABEL} />
    case 'UNIQUE':
      return <Text name={`${at}.column`} label={COLUMNS_LABEL} />
    case 'ACCEPTED_VALUES':
      return (
        <>
          <Text name={`${at}.column`} label={COLUMN_LABEL} />
          <Text name={`${at}.values`} label={ACCEPTED_LABEL} />
        </>
      )
    case 'RELATIONSHIP':
      return <Relation companyId={props.companyId} at={at} />
    case 'MATCH':
      return <Match at={at} draft={draft} invalid={props.invalid} />
    default:
      return draft.kind satisfies never
  }
}

/** The part of the test the form's check blames, a column before the control; empty when neither. */
function blamed(error: object | undefined): string {
  if (COLUMN_ERRORS.some((at) => get(error, at) !== undefined)) return 'column'
  return get(error, 'control') === undefined ? '' : 'control'
}

/**
 * One test of the form. A refusal of the test shows under it: the Hub's own sentence when it put one
 * there, else why the form's check refused it. A refusal of the control's SQL shows on the control.
 */
function One(props: { companyId: CompanyId; index: number; onRemove: () => void }) {
  const at = `tests.${props.index}` as const
  const { formState } = useFormContext<Values>()
  const draft = useWatch<Values, typeof at>({ name: at })
  const error = formState.errors.tests?.[props.index]
  const number = props.index + 1
  const part = blamed(error)
  const onControl = draft.kind === 'MATCH' && error?.control !== undefined
  const own = testRefusal(number, contractReason(part))
  const said =
    error === undefined || onControl ? undefined : error.type === 'server' ? error.message : own
  return (
    <fieldset className="flex min-w-0 flex-col gap-md rounded-object border border-line p-md">
      <legend className="px-xs font-medium">{testNumber(number)}</legend>
      <div className="grid gap-md sm:grid-cols-2">
        <Choice
          name={`${at}.kind`}
          label={KIND_LABEL}
          items={TEST_KINDS.map((kind) => ({ value: kind, label: KINDS[kind] }))}
        />
        <Choice
          name={`${at}.level`}
          label={LEVEL_LABEL}
          items={Object.entries(LEVELS).map(([value, label]) => ({ value, label }))}
        />
      </div>
      <OfKind
        companyId={props.companyId}
        at={at}
        draft={draft}
        invalid={testRefusal(number, 'CONTROL_QUERY')}
      />
      <FieldError>{said}</FieldError>
      <Button className="w-fit" aria-label={removeName(number)} onClick={props.onRemove}>
        {REMOVE}
      </Button>
    </fieldset>
  )
}

/** The Testes section of a proposal's form: the tests, each added, changed and removed. */
export function TestFields({ companyId }: { companyId: CompanyId }) {
  const { control, formState, getValues } = useFormContext<Values>()
  const { fields, append, remove } = useFieldArray<Values, 'tests'>({ control, name: 'tests' })
  return (
    <fieldset className="flex min-w-0 flex-col gap-md">
      <legend className="mb-sm font-medium">{TESTS}</legend>
      {fields.length === 0 && <p className="text-text-2">{NO_TEST}</p>}
      {fields.map((field, index) => (
        <One key={field.id} companyId={companyId} index={index} onRemove={() => remove(index)} />
      ))}
      {/* The list's own error is its limit: every other error of the form is one test's. */}
      <FieldError>{formState.errors.tests?.root && TOO_MANY_TESTS}</FieldError>
      <Button
        className="w-fit"
        disabled={fields.length >= TREATMENT_TESTS_MAX}
        onClick={() => append(newDraft(getValues('tests')))}
      >
        {ADD_TEST}
      </Button>
    </fieldset>
  )
}
