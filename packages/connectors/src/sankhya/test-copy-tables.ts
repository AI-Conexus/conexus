import assert from 'node:assert/strict'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import type { TableColumn, TableDeclaration } from '../index.ts'
import { discoverTables } from '../index.ts'
import { sankhyaFake } from '../testing.ts'
import { sankhya } from './definition.ts'

export function tableOf(name: string): TableDeclaration {
  return sankhya.tables?.declared.find((table) => table.name === name) ?? assert.fail(name)
}

export async function columnsOf(name: string): Promise<readonly TableColumn[]> {
  const found = await discoverTables(await tableReachOf(sankhya, sankhyaFake()))
  return found.find(({ declaration }) => declaration.name === name)?.columns ?? assert.fail(name)
}
