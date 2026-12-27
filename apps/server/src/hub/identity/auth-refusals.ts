import { databaseFailure } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { statusOf } from '../../infra/http/http.ts'

/**
 * Runs a call into the library. Its one outside system is the database, so a failure it cannot
 * name, such as a 500 whose cause holds no SQLSTATE, is the database's (code C50, C52).
 */
export async function inLibrary<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const failure = databaseFailure(error)
    if (failure.code !== 'INTERNAL_UNEXPECTED' || statusOf(error) < 500) throw failure
    throw new Failure('DATABASE_UNAVAILABLE', { cause: error })
  }
}
