import type { CompanyId, TreatmentModelId, VersionView } from '@conexus/hub-api'
import { useMutation } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert } from '../../../components/ui/alert.tsx'
import { AlertDialog, AlertDialogContent } from '../../../components/ui/alert-dialog.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { CodeBlock, CodeBlockContent, CodeBlockLine } from '../../../components/ui/code-block.tsx'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { sendApproval, useTreatedTables } from '../api/queries.ts'
import { useMay } from '../utils/may.ts'
import { levelName, matchSentence, testName } from '../utils/quality-sentences.ts'
import { refText, renamedNames } from '../utils/run-sentences.ts'

/** The SQL of a version, read-only, line by line; `label` names it where it is not the version's own. */
export function Sql({ sql, label }: { sql: string; label?: string }) {
  const { t } = useTranslation('treatment')
  return (
    <CodeBlock>
      <CodeBlockContent role="region" aria-label={label ?? t('form.sql')} tabIndex={0}>
        {[...sql.split('\n').entries()].map(([at, line]) => (
          <CodeBlockLine key={at}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

/** The tables a version reads, a treated one by its label, as De onde vem names it. */
export function Reads(props: { companyId: CompanyId; inputs: VersionView['inputs'] }) {
  const { t } = useTranslation('treatment')
  const { inputs } = props
  const treated = useTreatedTables(props.companyId)
  function labelOf(table: string): string | null {
    const found = treated.data?.tables.find((one) => one.layer === 'silver' && one.name === table)
    return found?.layer === 'silver' ? textOf(found.label) : null
  }
  if (inputs.length === 0) return <p className="text-text-2">{t('nothingRead')}</p>
  return (
    <ul className="flex flex-col gap-xs">
      {inputs.map((input) => (
        <li key={`${input.layer}.${input.table}`} className="font-mono text-fact">
          {refText(input, input.layer === 'silver' ? labelOf(input.table) : null)}
        </li>
      ))}
    </ul>
  )
}

/** The tests the version runs, each with its level, and the SELECT a Conferência compares with. */
const SEPARATOR = ' · '

function VersionTests(props: { companyId: CompanyId; tests: VersionView['tests'] }) {
  const { t } = useTranslation('treatment')
  const tables = useTreatedTables(props.companyId).data?.tables ?? []
  if (props.tests.length === 0) return <p className="text-text-2">{t('tests.without')}</p>
  return (
    <ul aria-label={t('tests.title')} className="flex flex-col gap-sm">
      {props.tests.map((test) => (
        <li key={test.id} className="flex min-w-0 flex-col gap-xs">
          <span className="wrap-anywhere">
            {[testName(test, tables), levelName(test.level)].join(SEPARATOR)}
          </span>
          {test.kind === 'MATCH' && <Control test={test} />}
        </li>
      ))}
    </ul>
  )
}

function Control({ test }: { test: Extract<VersionView['tests'][number], { kind: 'MATCH' }> }) {
  const column = test.measure.kind === 'SUM' ? test.measure.column : ''
  const sentence = matchSentence(test.measure.kind, column)
  return (
    <>
      <span className="text-text-2">{sentence}</span>
      <Sql sql={test.control} label={sentence} />
    </>
  )
}

/** What the dialog says above the SQL: what changed since it opened, what a move wrote, and the effect. */
function leadOf(
  t: TFunction<'treatment'>,
  changed: boolean,
  renamed: VersionView['renamed'],
): string {
  return [
    changed && t('approve.proposalChanged'),
    renamed !== undefined && t('approve.renamed', renamedNames(renamed)),
    t('approve.effect'),
  ]
    .filter(Boolean)
    .join(' ')
}

function titleOf(t: TFunction<'treatment'>, name: string, version: VersionView | null): string {
  return version === null
    ? `${t('approve.button')} ${name}?`
    : `${t('approve.button')} ${name} v${version.number}?`
}

/**
 * Ligar: the card with the SQL, the tables it reads and what happens after the yes. It sends the hash
 * of the version it showed; when someone else proposed since, the Hub refuses, and the card says
 * the proposal changed and shows the new one (the live `proposal`, read again after the refusal).
 */
export function Approve(props: {
  companyId: CompanyId
  modelId: TreatmentModelId
  name: string
  proposal: VersionView | null
  /** The button's words where the version is named beside it: "Aprovar a v4". */
  label?: string
  /** After the Hub said yes: the proposal's own page leaves for the treatment's. */
  onApproved?: () => void
}) {
  const { t } = useTranslation('treatment')
  const { companyId, modelId, name } = props
  const may = useMay()
  const send = useMutation(sendApproval)
  const [opened, setOpened] = useState<VersionView | null>(null)
  const [asking, setAsking] = useState(false)
  const [changed, setChanged] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  if (!may.approveTreatment) return null
  const shown = changed ? props.proposal : opened

  function open() {
    setOpened(props.proposal)
    setChanged(false)
    setFailure(null)
    setAsking(true)
  }

  async function approve() {
    if (shown === null) return
    setFailure(null)
    try {
      await send.mutateAsync({
        params: { companyId, modelId, number: shown.number },
        body: { hash: shown.hash },
      })
      setAsking(false)
      props.onApproved?.()
    } catch (error) {
      if (error instanceof HubFailure && error.code === 'TREATMENT_VERSION_CHANGED') {
        setChanged(true)
      } else setFailure(sentenceOf(error))
    }
  }

  return (
    <>
      <Button variant="primary" disabled={props.proposal === null} onClick={open}>
        {props.label ?? t('approve.button')}
      </Button>
      <AlertDialog open={asking} onOpenChange={(next) => next || setAsking(false)}>
        <AlertDialogContent
          title={titleOf(t, name, shown)}
          size="page"
          description={leadOf(t, changed, shown?.renamed)}
        >
          {shown !== null && (
            <>
              <Sql sql={shown.sql} />
              <div className="flex flex-col gap-sm">
                <h3 className="font-medium">{t('reads')}</h3>
                <Reads companyId={companyId} inputs={shown.inputs} />
              </div>
              <div className="flex flex-col gap-sm">
                <h3 className="font-medium">{t('tests.title')}</h3>
                <VersionTests companyId={companyId} tests={shown.tests} />
              </div>
            </>
          )}
          {failure !== null && <Alert tone="danger">{failure}</Alert>}
          <div className="flex flex-wrap gap-md">
            <Button
              variant="primary"
              disabled={shown === null || send.isPending}
              onClick={() => void approve()}
            >
              {send.isPending ? t('approve.approving') : t('approve.button')}
            </Button>
            <Button onClick={() => setAsking(false)}>{t('cancel')}</Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
