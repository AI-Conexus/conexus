import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeFolder, LakeTableName, PersonId } from '@conexus/contracts'
import type { LakeContainer, ReaderAccess } from './aws-reader.ts'
import { policyOf } from './aws-reader.ts'
import { TEST_OTHER_LAKE_ID } from './test-aws-wire.ts'
import { lakeReaderOn } from './test-lake-reader.ts'

const ANA = PersonId.parse('ana')
const CARLA = PersonId.parse('carla')
const DANI = PersonId.parse('dani')

const VENDAS: LakeContainer = {
  kind: 'FOLDER',
  layer: 'bronze',
  folder: LakeFolder.parse('vendas'),
}
const GOLD: LakeContainer = { kind: 'LAYER', layer: 'gold' }
const SALARIOS: LakeContainer = {
  kind: 'TABLE',
  layer: 'silver',
  name: LakeTableName.parse('rh__salarios'),
}

function fits(containers: readonly LakeContainer[]): Extract<ReaderAccess, { kind: 'POLICY' }> {
  const policy = policyOf(containers)
  assert.equal(policy.kind, 'FITS')
  return { kind: 'POLICY', text: policy.text }
}

test('aws-reader: a política é compacta, estrita e tem um padrão por contêiner, em ordem', () => {
  const policy = policyOf([VENDAS, SALARIOS, GOLD])
  assert.equal(policy.kind, 'FITS')
  assert.equal(
    policy.text,
    JSON.stringify({
      Version: '2012-10-17',
      Statement: [
        { Effect: 'Allow', NotAction: 'glue:*', Resource: '*' },
        {
          Effect: 'Allow',
          Action: 'glue:Get*',
          Resource: [
            'arn:aws:glue:*:*:catalog*',
            'arn:aws:glue:*:*:database/*',
            'arn:aws:glue:*:*:table/*/bronze/vendas__*',
            'arn:aws:glue:*:*:table/*/gold/*',
            'arn:aws:glue:*:*:table/*/silver/rh__salarios',
          ],
        },
      ],
    }),
  )
})

test('aws-reader: alcances iguais dão o mesmo texto, em qualquer ordem', () => {
  assert.deepEqual(policyOf([GOLD, SALARIOS, VENDAS]), policyOf([VENDAS, GOLD, SALARIOS]))
})

function named(count: number): LakeContainer[] {
  return Array.from({ length: count }, (_, n) => ({
    kind: 'TABLE',
    layer: 'bronze',
    name: LakeTableName.parse(`tabela_de_nome_bem_comprido_${String(n).padStart(3, '0')}`),
  }))
}

test('aws-reader: a política passa de 2.048 caracteres e não cabe', () => {
  const largest = Array.from({ length: 60 }, (_, n) => n).findLast(
    (count) => policyOf(named(count)).kind === 'FITS',
  )
  assert.ok(largest !== undefined)
  const last = policyOf(named(largest))
  assert.equal(last.kind, 'FITS')
  assert.ok(last.text.length <= 2_048)
  assert.deepEqual(policyOf(named(largest + 1)), { kind: 'TOO_LARGE' })
})

test('aws-reader: quem lê tudo entra no leitor sem política; quem tem marcas, com a sua (critério 15)', async (t) => {
  const reader = await lakeReaderOn(t)
  await reader.read(ANA, { kind: 'ALL' })
  const access = fits([VENDAS, SALARIOS])
  await reader.read(CARLA, access)
  const [all, some] = reader.entered()
  assert.equal(all?.role, `arn:aws:iam::${reader.at.account}:role/conexus-${reader.at.lake}-leitor`)
  assert.equal(all?.policy, null)
  assert.deepEqual(
    all?.tags,
    new Map<string, string>([
      ['conexus-empresa', reader.at.company],
      ['conexus-leitor', ANA],
    ]),
  )
  assert.equal(some?.policy, access.text)
  assert.equal(some?.tags.get('conexus-leitor'), CARLA)
})

test('aws-reader: duas pessoas com o mesmo alcance leem cada uma com a sua etiqueta', async (t) => {
  const reader = await lakeReaderOn(t)
  await reader.read(CARLA, fits([VENDAS, SALARIOS]))
  await reader.read(DANI, fits([SALARIOS, VENDAS]))
  await reader.read(ANA, { kind: 'ALL' })
  await reader.read(DANI, { kind: 'ALL' })
  assert.deepEqual(
    reader.entered().map((session) => session.tags.get('conexus-leitor')),
    [CARLA, DANI, ANA, DANI],
  )
})

test('aws-reader: a sessão é guardada pelo lago, pela pessoa e pela política, e uma marca tirada muda a chave (critério 15)', async (t) => {
  const reader = await lakeReaderOn(t)
  await reader.read(CARLA, fits([VENDAS, SALARIOS]))
  await reader.read(CARLA, fits([SALARIOS, VENDAS]))
  assert.equal(reader.entered().length, 1, 'the same reach of the same person shares one session')

  await reader.read(CARLA, fits([VENDAS]))
  const entered = reader.entered()
  assert.equal(entered.length, 2, 'the removed mark enters anew')
  assert.equal(entered[1]?.policy, fits([VENDAS]).text)

  await reader.read(CARLA, { kind: 'ALL' })
  await reader.read(CARLA, fits([VENDAS]), { ...reader.at, lake: TEST_OTHER_LAKE_ID })
  assert.equal(reader.entered().length, 4, 'another policy or another lake is another session')
  assert.deepEqual(new Set(reader.requests()), new Set(['AssumeRole']))
})

test('aws-reader: passado o limite, a sessão lida há mais tempo sai primeiro', async (t) => {
  const reader = await lakeReaderOn(t, 2)
  await reader.read(CARLA, fits([VENDAS]))
  await reader.read(CARLA, fits([GOLD]))
  await reader.read(CARLA, fits([VENDAS]))
  await reader.read(CARLA, fits([SALARIOS]))
  assert.equal(reader.entered().length, 3)
  await reader.read(CARLA, fits([VENDAS]))
  assert.equal(reader.entered().length, 3, 'the most recently read stays')
  await reader.read(CARLA, fits([GOLD]))
  assert.equal(reader.entered().length, 4, 'the least recently read left')
})
