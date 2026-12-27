import { getStatus } from '@conexus/contracts'
import { hubQuery } from '../../../platform/hub.ts'

export const statusQuery = hubQuery(getStatus)
