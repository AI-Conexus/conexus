import type { ConnectorEntry } from '@conexus/contracts'
import { useTranslation } from 'react-i18next'
import type { LinkState } from '../../../components/link-stage.tsx'
import { LinkStage } from '../../../components/link-stage.tsx'
import { StepBar } from '../../../components/step-bar.tsx'
import { phoneStepText, stepNames } from '../utils/lake-sentences.ts'
import type { Stage } from '../utils/link-flow.ts'
import { barOf } from '../utils/link-flow.ts'
import { ConnectorLogo } from './logo.tsx'

/** Where the cable stands at each step: apart until the test answers, seated once it has. */
const CABLE_AT: Record<Stage['step'], LinkState> = {
  ACCESS: 'idle',
  TESTING: 'testing',
  REFUSED: 'broken',
  CHOOSE: 'linked',
  WHEN: 'linked',
  LINKED: 'linked',
}

/** The window's side column: the system against Conexus, and the steps down it. */
export function LinkSide({ entry, stage }: { entry: ConnectorEntry; stage: Stage }) {
  const { t } = useTranslation('connectors')
  const number = barOf(stage)
  const state = CABLE_AT[stage.step]
  return (
    <div className="flex shrink-0 flex-col gap-lg rounded-object bg-surface-3 p-lg md:w-64">
      <div className="max-sm:hidden">
        <LinkStage
          size="small"
          system={<ConnectorLogo entry={entry} />}
          state={state}
          label={t(`cable.${state}`, { name: entry.name })}
        />
      </div>
      <StepBar
        orientation="vertical"
        label={t('steps.label')}
        steps={stepNames()}
        current={number}
        doneLabel={t('steps.done')}
        phoneLine={number === null ? t('steps.linked') : phoneStepText(number)}
      />
    </div>
  )
}
