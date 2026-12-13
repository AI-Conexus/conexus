import { clockOf, dayAndMonth } from '../../../platform/dates.ts'

/** A moment in the list's short form: "02/11 10:00". */
export function whenText(instant: string): string {
  return `${dayAndMonth(instant)} ${clockOf(instant)}`
}
