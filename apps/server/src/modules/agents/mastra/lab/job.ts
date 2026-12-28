import type { LabComparisonId, LabDatasetId, LabFailureCode } from '@conexus/contracts'
import type { GoldCheckReceipt, GuardedLake } from '@conexus/evals'
import {
  ComparisonRefused,
  checkGoldOnLake,
  compareVariants,
  FIRST_PER_QUESTION_USD,
  guardLake,
  labAgentTarget,
  VariantId,
} from '@conexus/evals'
import { databaseFailure } from '../../../../infra/database/database.ts'
import type { FailureLog } from '../../../../infra/failure.ts'
import { logFailure } from '../../../../infra/failure.ts'
import { labDataAgent } from './agent.ts'
import type { LabAsked, LabOutcome } from './experiments.ts'
import { experimentIdOf, LabVariant, VARIANTS, writeMetadata } from './experiments.ts'
import { labLakePort } from './lake-port.ts'
import type { Asked, PreflightDeps, Ready } from './preflight.ts'
import { PER_JUDGE_USD } from './preflight.ts'

export type JobDeps = PreflightDeps & { version: string; log: FailureLog }

export type Run = {
  id: LabComparisonId
  fingerprint: string
  asked: Asked
  maximumUsd: number
  ready: Ready
  /** A comparison that stops before it asks a question leaves no experiment to hold why. */
  refuse(code: LabFailureCode): void
}

async function goldOf(ready: Ready, lake: GuardedLake): Promise<GoldCheckReceipt[]> {
  const { file, digest } = ready.set
  const receipts: GoldCheckReceipt[] = []
  for (const lakeName of new Set(file.items.map((item) => item.metadata.lake))) {
    receipts.push(await checkGoldOnLake(file, digest, lake, { lakeName }))
  }
  return receipts
}

async function keep(deps: JobDeps, id: LabComparisonId, set: LabDatasetId, outcome: LabOutcome) {
  try {
    await writeMetadata(deps.mastra, set, id, { outcome })
  } catch (error) {
    logFailure(deps.log, databaseFailure(error), { comparisonId: id }, 'LAB_OUTCOME_WRITE_FAILED')
  }
}

function variantsOf(deps: JobDeps, run: Run, lake: GuardedLake) {
  return VARIANTS.map((variant) => {
    const agent = labDataAgent({
      lake,
      model: run.ready.models[variant],
      instructions: variant === 'draft' ? run.asked.draft.instructions : undefined,
    })
    // An agent no Mastra holds records no trace, so no price.
    deps.mastra.addAgent(agent, experimentIdOf(run.id, variant))
    const price = run.ready.prices[variant]
    return {
      ...labAgentTarget(VariantId.parse(variant), agent, lake),
      ...(price === undefined ? {} : { perQuestionUsd: price }),
    }
  })
}

/** The gold check, then the comparison; how it ended goes to the baseline's experiment. */
export async function runComparison(deps: JobDeps, run: Run): Promise<void> {
  const { id, asked, maximumUsd, ready } = run
  const { set, judge } = ready
  const lake = guardLake(labLakePort(deps.data, ready.who))
  const receipts = await goldOf(ready, lake)
  if (receipts.some((receipt) => receipt.mismatches.length > 0)) {
    run.refuse('GOLD_MISMATCH')
    deps.log.error({ comparisonId: id }, 'LAB_GOLD_MISMATCH')
    return
  }
  const dataset = await deps.mastra.datasets.get({ id: set.id })
  const { versions } = await dataset.listVersions()
  const lab: LabAsked = {
    ...{ fingerprint: run.fingerprint, draft: asked.draft, models: ready.names, maximumUsd },
  }
  try {
    const report = await compareVariants({
      mastra: deps.mastra,
      dataset: {
        ...{ id: set.id, version: Math.max(0, ...versions.map((entry) => entry.version)) },
        ...{ digest: set.digest, file: set.file, receipts },
      },
      variants: variantsOf(deps, run, lake),
      baseline: VariantId.parse('current'),
      attempts: 1,
      ceilingUsd: maximumUsd,
      perQuestionUsd: FIRST_PER_QUESTION_USD,
      perJudgeUsd: PER_JUDGE_USD,
      judgeModel: ready.judgeModel,
      judgeCalibration: judge.record,
      calibrationSet: judge.marks,
      experimentSetId: id,
      experimentIdOf: (variant) => experimentIdOf(id, LabVariant.parse(variant)),
      metadata: { lab },
      provenance: {
        source: 'local',
        sourceId: `${set.file.name}@${set.file.version}.seed${set.file.generator.seed}`,
        sourceVersion: deps.version,
      },
      log: (line) => deps.log.info({ comparisonId: id }, line),
    })
    await keep(deps, id, set.id, { kind: 'report', report })
  } catch (error) {
    if (!(error instanceof ComparisonRefused) || error.code !== 'BUDGET_REACHED') throw error
    await keep(deps, id, set.id, { kind: 'maximum' })
  }
}
