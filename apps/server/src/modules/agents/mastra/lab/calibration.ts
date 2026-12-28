import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import type { LabConfig } from '../../../../infra/config/lab.ts'
import { Failure } from '../../../../infra/failure.ts'
import type { QueueDeps } from '../../model-accounts/index.ts'
import { LAB_JUDGE, labModels } from './agent.ts'
import { judgeCallUsd, PER_JUDGE_USD } from './preflight.ts'

/**
 * What `judge:calibrate` judges with inside the Hub: the judge model as a comparison resolves it, so the configured
 * company's account pays and the record names the judge `preflight` looks for.
 */
export async function labCalibration(deps: QueueDeps, who: LabConfig) {
  const [account] = await labModels(deps, who, LAB_JUDGE)
  if (!account) throw new Failure('INTERNAL_UNEXPECTED')
  return {
    mastra: new Mastra({ storage: new InMemoryStore() }),
    model: account.model,
    perCallUsd: PER_JUDGE_USD,
    callUsd: judgeCallUsd,
  }
}
