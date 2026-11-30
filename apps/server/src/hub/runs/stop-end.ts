import type { z } from 'zod'

/** A round's task as it stopped: its container's exit and the object it left in the state bucket. */
export type StoppedTask = Readonly<{ exitCode: number | null; result: unknown }>

/**
 * The result that ends a round whose task stopped, or null when the task is lost: the object it
 * left, read by its kind's contract, unless it says complete and the container did not exit 0, since
 * the task writes it before it exits and one that did not exit cleanly did not complete. A container
 * with no exit code counts as having exited 0: a sweep finds none for a task ECS no longer knows.
 */
export function resultLeft<Result extends Readonly<{ outcome: Readonly<{ kind: string }> }>>(
  contract: z.ZodType<Result>,
  stopped: StoppedTask,
): Result | null {
  const read = contract.safeParse(stopped.result)
  if (!read.success) return null
  const clean = read.data.outcome.kind !== 'COMPLETE' || (stopped.exitCode ?? 0) === 0
  return clean ? read.data : null
}
