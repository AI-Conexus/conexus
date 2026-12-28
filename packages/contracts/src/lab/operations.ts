import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import {
  LabComparison,
  LabComparisonId,
  LabCurrent,
  LabDatasetId,
  LabDraft,
  LabEstimate,
} from './comparison.ts'

/** A comparison stops here, whatever its estimate (founder, 2026-12-28: stop at US$ 15). */
export const LAB_MAXIMUM_USD = 15

const Asked = z.strictObject({ datasetId: LabDatasetId, draft: LabDraft })

/** Room for a long instruction text. */
const BODY_LIMIT = 64 * 1024

const REFUSALS = [
  'SESSION_REQUIRED',
  'NOT_FOUND',
  'MODEL_UNKNOWN',
  'LAB_NOT_CONFIGURED',
  'LAB_NO_MODEL_ACCOUNT',
  'LAB_JUDGE_NOT_CALIBRATED',
  'LAB_DATA_NOT_READY',
  'DATABASE_UNAVAILABLE',
] as const

export const estimateLabComparison = defineOperation({
  id: 'estimateLabComparison',
  summary: 'What comparing the current version with a draft is expected to cost. Calls no model.',
  method: 'POST',
  path: '/api/lab/estimates',
  write: { kind: 'read' },
  bodyLimit: BODY_LIMIT,
  input: { body: Asked },
  success: { status: 200, body: LabEstimate },
  failures: REFUSALS,
})

export const getLabComparison = defineOperation({
  id: 'getLabComparison',
  summary: 'Where a comparison is: running, or how it ended.',
  method: 'GET',
  path: '/api/lab/comparisons/{comparisonId}',
  bodyLimit: 1024,
  input: { params: z.object({ comparisonId: LabComparisonId }) },
  success: { status: 200, body: LabComparison },
  failures: ['SESSION_REQUIRED', 'NOT_FOUND', 'DATABASE_UNAVAILABLE'],
})

export const startLabComparison = defineOperation({
  id: 'startLabComparison',
  summary: 'Starts comparing the current version with a draft, stopping at the maximum.',
  method: 'POST',
  path: '/api/lab/comparisons',
  write: { kind: 'command', outside: 'The comparison runs after the answer, in this process.' },
  attemptKey: true,
  bodyLimit: BODY_LIMIT,
  input: {
    body: Asked.extend({ maximumUsd: z.number().positive().max(LAB_MAXIMUM_USD) }),
  },
  success: { status: 202, body: z.object({ comparisonId: LabComparisonId }) },
  failures: [...REFUSALS, 'LAB_ALREADY_RUNNING', 'LAB_MAXIMUM_TOO_LOW', 'IDEMPOTENCY_CONFLICT'],
})

export const getLabCurrent = defineOperation({
  id: 'getLabCurrent',
  summary: 'The current version of the agent the Lab measures, and the models a draft may take.',
  method: 'GET',
  path: '/api/lab/current',
  bodyLimit: 1024,
  success: { status: 200, body: LabCurrent },
  failures: ['SESSION_REQUIRED', 'NOT_FOUND', 'LAB_NOT_CONFIGURED', 'DATABASE_UNAVAILABLE'],
})
