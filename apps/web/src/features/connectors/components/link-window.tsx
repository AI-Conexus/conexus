import type {
  CompanyId,
  Connection,
  ConnectorEntry,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { useNavigate } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent } from '../../../components/ui/dialog.tsx'
import { useLinkFlow } from '../utils/link-flow.ts'
import { AccessStep } from './link-access.tsx'
import { LinkSide } from './link-side.tsx'
import { ChooseStep, LinkedStep, TestingStep, WhenStep } from './link-steps.tsx'
import { Refused } from './said.tsx'

type Flow = ReturnType<typeof useLinkFlow>
type Props = {
  companyId: CompanyId
  entry: ConnectorEntry
  connections: readonly Connection[]
  resume?: { connection: Connection; lake: LakeTablesOfConnection }
  onClose: () => void
}

/** The refusal above the keys after a test that did not work. */
function Refusal(props: { flow: Flow; entry: ConnectorEntry }) {
  const { stage } = props.flow
  if (stage.step !== 'REFUSED') return null
  return <Refused answer={stage.answer} name={props.entry.name} />
}

function Access(props: Props & { flow: Flow }) {
  const { flow, entry } = props
  return (
    <AccessStep
      companyId={props.companyId}
      entry={entry}
      connections={props.connections}
      form={flow.form}
      connection={flow.connection}
      refusal={<Refusal flow={flow} entry={entry} />}
      since={flow.since}
      onSince={flow.setSince}
      onSubmit={flow.submit}
      onArrived={flow.arrive}
    />
  )
}

function Stage(props: Props & { flow: Flow }) {
  const { flow, entry } = props
  const { stage } = flow
  switch (stage.step) {
    case 'ACCESS':
    case 'REFUSED':
      return <Access {...props} />
    case 'TESTING':
      return <TestingStep phase={stage.phase} system={entry.name} onClose={props.onClose} />
    case 'CHOOSE':
      return (
        <ChooseStep
          entry={entry}
          lake={stage.lake}
          picks={flow.picks}
          since={flow.since}
          askSince={props.resume !== undefined}
          refusal={flow.nameRefusal}
          onPicks={flow.setPicks}
          onSince={flow.setSince}
          onNext={() => flow.setStage({ step: 'WHEN', lake: stage.lake })}
          onBack={props.resume ? null : () => flow.setStage({ step: 'ACCESS' })}
        />
      )
    case 'WHEN':
      return (
        <WhenStep
          entry={entry}
          lake={stage.lake}
          picks={flow.picks}
          since={flow.since}
          interval={flow.interval}
          saving={flow.saving}
          error={flow.error}
          refusal={{ error: flow.refused, onSee: props.onClose }}
          onInterval={flow.setInterval}
          onLink={() => void flow.finish(stage.lake)}
          onBack={() => flow.setStage({ step: 'CHOOSE', lake: stage.lake })}
        />
      )
    case 'LINKED':
      return (
        <LinkedStep
          slug={flow.connection?.slug}
          system={entry.name}
          stage={stage}
          onClose={props.onClose}
        />
      )
  }
}

/** Closes the window; once linked, leaving it lands on the source's page. */
function useLeave(props: Props, flow: Flow) {
  const navigate = useNavigate()
  return () => {
    const linked = flow.stage.step === 'LINKED' ? flow.connection : undefined
    props.onClose()
    if (linked === undefined || props.resume) return
    void navigate({
      from: '/$company',
      to: '/$company/data/sources/$connection',
      params: { connection: linked.slug },
    })
  }
}

/**
 * The window "Ligar": one window whose step is its state. It links by the keys, tests them, reads
 * what the system offers, lets the person choose the tables and when to copy, and ends in "Ligado".
 * With `resume`, the connection exists without a copy and it opens at "O que copiar", which then
 * asks for "Desde" itself, since the access that would have asked is behind it.
 */
export function LinkWindow(props: Props) {
  const { t } = useTranslation('connectors')
  const flow = useLinkFlow(props)
  const close = useLeave(props, flow)
  const title = t('link.system', { name: props.entry.name })
  return (
    <Dialog open onOpenChange={(open) => open || close()}>
      <DialogContent title={title} size="fields" className="sm:max-w-page">
        <div className="flex min-h-0 flex-1 flex-col gap-md md:flex-row md:gap-lg">
          <LinkSide entry={props.entry} stage={flow.stage} />
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-md">
            <Stage {...props} flow={flow} onClose={close} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
