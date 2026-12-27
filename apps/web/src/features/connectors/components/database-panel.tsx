import type { CompanyId, Connection } from '@conexus/contracts'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Button } from '../../../components/ui/button.tsx'
import {
  CodeBlock,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from '../../../components/ui/code-block.tsx'
import { sentenceOf } from '../../../platform/hub.ts'
import { sendBridgeCommand } from '../api/queries.ts'
import { discoveryFailureText } from '../utils/lake-run-sentences.ts'

/** The machine requirement comes first: the Conexus cannot check it, the IT must (criterion 42). */
const STEPS = ['machine', 'port', 'service', 'user', 'test'] as const

function Command(props: { companyId: CompanyId; connection: Connection; allowed: boolean }) {
  const { t } = useTranslation('connectors')
  const read = useMutation(sendBridgeCommand)
  return (
    <div className="flex flex-col items-start gap-md">
      <Button
        disabled={read.isPending || !props.allowed}
        onClick={() =>
          read.mutate({
            params: { companyId: props.companyId, connectionId: props.connection.id },
          })
        }
      >
        {read.isPending ? t('database.bridge.reading') : t('database.bridge.show')}
      </Button>
      {read.isError && <Alert tone="danger">{t('database.bridge.unreadable')}</Alert>}
      {read.data !== undefined && (
        <>
          <CodeBlock>
            <CodeBlockContent>
              <CodeBlockLine>{read.data.command}</CodeBlockLine>
            </CodeBlockContent>
          </CodeBlock>
          <CodeBlockCopyButton value={read.data.command} done={t('database.bridge.copied')}>
            {t('database.bridge.copy')}
          </CodeBlockCopyButton>
          <p className="text-text-2">{t('database.bridge.secret')}</p>
        </>
      )}
    </div>
  )
}

/** The bridge of a connection through it: what the IT does, then the command (read only when asked). */
export function BridgePanel(props: {
  companyId: CompanyId
  connection: Connection
  mayManage: boolean
}) {
  const { t } = useTranslation('connectors')
  return (
    <section aria-label={t('database.bridge.title')} className="flex max-w-message flex-col gap-md">
      <SectionTitle>{t('database.bridge.title')}</SectionTitle>
      <p>{t('database.bridge.ask')}</p>
      <ol className="flex list-decimal flex-col gap-sm pl-lg">
        {STEPS.map((step) => (
          <li key={step}>{t(`database.bridge.steps.${step}`)}</li>
        ))}
      </ol>
      <Command
        companyId={props.companyId}
        connection={props.connection}
        allowed={props.mayManage}
      />
    </section>
  )
}

/** The state of the discovery: reading, or why the last one did not work. */
export function DiscoveryState(props: { connection: Connection; system: string; error: unknown }) {
  const { t } = useTranslation('connectors')
  const discovery = props.connection.database?.discovery
  return (
    <div className="flex flex-col gap-sm">
      {discovery?.kind === 'RUNNING' && (
        <p role="status" className="text-text-2">
          {t('database.reading')}
        </p>
      )}
      {discovery?.kind === 'FAILED' && (
        <Alert tone="danger">{discoveryFailureText(discovery.code, props.system)}</Alert>
      )}
      {props.error !== null && <Alert tone="danger">{sentenceOf(props.error)}</Alert>}
    </div>
  )
}
