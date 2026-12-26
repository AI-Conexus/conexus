import { z } from 'zod'

export const SYSTEM_CODE_MAX = 64
export const SYSTEM_MESSAGE_MAX = 1000
export const SYSTEM_REFERENCE_MAX = 128

export const SystemMessage = z.object({
  /** The HTTP status the system answered; null where the system is not an HTTP one (ECS's stop). */
  status: z.int().nullable(),
  code: z.string().max(SYSTEM_CODE_MAX).nullable(),
  message: z.string().max(SYSTEM_MESSAGE_MAX).nullable(),
  /** Where the operator finds the whole answer: Athena's query id. */
  reference: z.string().max(SYSTEM_REFERENCE_MAX).nullable().optional(),
})
export type SystemMessage = z.infer<typeof SystemMessage>

/** What the task's machine spent in a round, measured by the task itself; one for the whole round, never a table's. */
export const LakeRunMachine = z.object({
  allocated: z.object({ vcpu: z.number().positive(), memoryMib: z.int().positive() }),
  peak: z.object({ vcpu: z.number().min(0), memoryMib: z.int().min(0) }),
  /** One sample every `everySeconds` from the round's start, as `[vcpu, memoryMib]`. */
  everySeconds: z.int().min(5),
  samples: z.array(z.tuple([z.number().min(0), z.int().min(0)])).max(360),
})
export type LakeRunMachine = z.infer<typeof LakeRunMachine>

/** Where a table of an open round is, as its copy task last said: rows read so far, never a total. */
export const LakeTableProgress = z.object({
  state: z.enum(['QUEUED', 'COPYING', 'COPIED', 'UPDATING', 'FAILED']),
  read: z.int().min(0),
})
export type LakeTableProgress = z.infer<typeof LakeTableProgress>
