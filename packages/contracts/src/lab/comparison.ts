import { z } from 'zod'
import { ModelId } from '../conversations/conversations.ts'
import { Provider } from '../model-accounts/model-accounts.ts'
import { ItemIdSchema } from './item.ts'

/** The version under comparison today, and the models a draft may take: those of the company's own accounts. */
export const LabCurrent = z.object({
  model: ModelId,
  instructions: z.string().min(1),
  providers: z.array(Provider),
})
export type LabCurrent = z.infer<typeof LabCurrent>

/** The new version under test: the current agent with its instructions, its model, or both, replaced. */
export const LabDraft = z
  .strictObject({
    instructions: z.string().trim().min(1).optional(),
    model: ModelId.optional(),
  })
  .refine((draft) => draft.instructions !== undefined || draft.model !== undefined, {
    message: 'a draft changes the instructions or the model',
  })
export type LabDraft = z.infer<typeof LabDraft>

const Money = z.number().nonnegative()

export const LabEstimate = z.object({
  questions: z.number().int().positive(),
  expectedUsd: Money,
  maximumUsd: Money,
  /** False while some version has no measured price yet, so the figure is a fixed guess per question. */
  measured: z.boolean(),
})
export type LabEstimate = z.infer<typeof LabEstimate>

/** The Lab's dataset of questions, as Mastra names it. */
export const LabDatasetId = z.string().min(1).max(200).brand<'LabDatasetId'>()
export type LabDatasetId = z.infer<typeof LabDatasetId>

export const LabComparisonId = z.uuid().brand<'LabComparisonId'>()
export type LabComparisonId = z.infer<typeof LabComparisonId>

const Counted = z.object({
  correct: z.number().int().nonnegative(),
  answered: z.number().int().nonnegative(),
})

export const LabScore = z.object({
  /** `correct` and `answered` are the total; these two split it. */
  numbers: Counted,
  analyses: Counted,
  correct: z.number().int().nonnegative(),
  answered: z.number().int().nonnegative(),
  notAttempted: z.number().int().nonnegative(),
  providerErrors: z.number().int().nonnegative(),
  harnessErrors: z.number().int().nonnegative(),
  /** Null when no trace of this version had a price. */
  costUsd: Money.nullable(),
  wrong: z.array(
    z.object({
      itemId: ItemIdSchema,
      traceId: z.string().nullable(),
      outcome: z.enum(['wrong', 'not_attempted']),
    }),
  ),
})
export type LabScore = z.infer<typeof LabScore>

export const LabPair = z.object({
  pairs: z.number().int().nonnegative(),
  meanDiff: z.number(),
  se: z.number(),
  seClustered: z.number(),
  ci95: z.object({ low: z.number(), high: z.number() }),
  mcnemar: z.object({
    onlyArm: z.number().int().nonnegative(),
    onlyBaseline: z.number().int().nonnegative(),
    p: z.number(),
  }),
  verdict: z.enum(['distinguished', 'not_distinguished']),
})
export type LabPair = z.infer<typeof LabPair>

export const LabDecisionKind = z.enum(['follow', 'discard'])
export const LabDecision = z.object({
  kind: LabDecisionKind,
  reason: z.string().min(1),
  by: z.string().min(1),
  at: z.iso.datetime(),
  /** The draft that was decided on, which a follow turns into a change. */
  draft: LabDraft,
})
export type LabDecision = z.infer<typeof LabDecision>

/** Why a comparison that started has no verdict: the answer key did not match the data, or the run broke. */
export const LabFailureCode = z.enum(['GOLD_MISMATCH', 'RUN_FAILED'])
export type LabFailureCode = z.infer<typeof LabFailureCode>

/** An answer already scored; `error` is a provider or harness failure, counted apart. */
export const LabScored = z.object({
  itemId: ItemIdSchema,
  version: z.enum(['current', 'draft']),
  outcome: z.enum(['right', 'wrong', 'not_attempted', 'error']),
})
export type LabScored = z.infer<typeof LabScored>

const Progress = {
  answered: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  scored: z.array(LabScored),
  /** What the traces of the answers stored so far price: not the judge, not a repeated attempt. */
  costUsd: Money.nullable(),
}

export const LabComparison = z.discriminatedUnion('state', [
  z.object({
    state: z.literal('running'),
    ...Progress,
    /** The question being asked; which version is not stored. */
    asking: ItemIdSchema.nullable(),
  }),
  z.object({ state: z.literal('stopped'), why: z.enum(['maximum', 'interrupted']), ...Progress }),
  z.object({
    state: z.literal('invalid'),
    providerErrors: z.number().int().positive(),
    questions: z.number().int().positive(),
  }),
  z.object({
    state: z.literal('failed'),
    code: LabFailureCode,
    /** What the stored answers' traces price, as `costUsd` of a stopped one. */
    costUsd: Money.nullable(),
  }),
  z.object({
    state: z.literal('finished'),
    baseline: LabScore,
    candidate: LabScore,
    pair: LabPair,
    decision: LabDecision.nullable(),
  }),
])
export type LabComparison = z.infer<typeof LabComparison>
