import assert from 'node:assert/strict'
import { test } from 'node:test'
import { moveOn } from './test-table-move.ts'

const FOLDERS = ['aa', 'bb', 'cc']

test('dois movimentos ao mesmo tempo: o Hub e o lago terminam com o mesmo nome', async (t) => {
  const on = await moveOn(t)
  for (const folder of FOLDERS) await on.folder('silver', folder)
  on.aws.seedTables('silver/sankhya__notas')

  for (let round = 1; round <= 30; round += 1) {
    const from = await on.silverNow()
    const [one = 'aa', two = 'bb'] = FOLDERS.filter((folder) => !from.startsWith(folder))
    await Promise.all([on.move('silver', from, one), on.move('silver', from, two)])
    assert.deepEqual(on.silverInLake(), [`silver/${await on.silverNow()}`], `round ${round}`)
  }
})
