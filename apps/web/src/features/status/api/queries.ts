import { getStatus } from '@conexus/contracts'
import { hubQuery } from '../../../lib/hub.ts'

export const statusQuery = hubQuery(getStatus)
