import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerNumber, parseQuantity, quantitiesIn } from './quantity.ts'

function values(text: string): number[] {
  return quantitiesIn(text).map((quantity) => quantity.value)
}

test('a number is read in the Brazilian and in the English writing', () => {
  assert.equal(parseQuantity('1.234,56'), 1234.56)
  assert.equal(parseQuantity('1,234.56'), 1234.56)
  assert.equal(parseQuantity('1234,5'), 1234.5)
  assert.equal(parseQuantity('1234.5'), 1234.5)
  assert.equal(parseQuantity('1.234.567'), 1234567)
  assert.equal(parseQuantity('1,234,567'), 1234567)
  assert.equal(parseQuantity('12'), 12)
})

test('a lone separator before exactly three digits groups thousands, otherwise it is the decimal point', () => {
  assert.equal(parseQuantity('1.234'), 1234)
  assert.equal(parseQuantity('1,234'), 1234)
  assert.equal(parseQuantity('0,123'), 0.123)
  assert.equal(parseQuantity('0.123'), 0.123)
  assert.equal(parseQuantity('1,5'), 1.5)
  assert.equal(parseQuantity('12.3456'), 12.3456)
})

test('groups that are not groups of three are no number', () => {
  assert.equal(parseQuantity('1.2.3'), null)
  assert.equal(parseQuantity('1.23.456'), null)
  assert.equal(parseQuantity('x'), null)
})

test('currency, sign, percent and the narrow spaces around them are read', () => {
  assert.deepEqual(values('R$ 1.234,50'), [1234.5])
  assert.deepEqual(values('US$ 1,234.50'), [1234.5])
  assert.deepEqual(values('Saldo de R$ -1.500,00 hoje'), [-1500])
  assert.deepEqual(values('Saldo de −1.500 hoje'), [-1500])
  assert.deepEqual(values('Margem de 12,5%'), [12.5])
  assert.deepEqual(values('R$\u00a01.234,50'), [1234.5])
})

test('scale words multiply, in Portuguese and in English', () => {
  assert.deepEqual(values('R$ 1,6 milhão'), [1_600_000])
  assert.deepEqual(values('2 milhões de reais'), [2_000_000])
  assert.deepEqual(values('R$ 3,2 mil'), [3200])
  assert.deepEqual(values('R$ 1,6 mi'), [1_600_000])
  assert.deepEqual(values('R$ 2,5 bi'), [2_500_000_000])
  assert.deepEqual(values('1,2 bilhão'), [1_200_000_000])
  assert.deepEqual(values('$1.6 million'), [1_600_000])
  assert.deepEqual(values('4 thousand units'), [4000])
  assert.deepEqual(values('2.5 billion'), [2_500_000_000])
  assert.deepEqual(values('1.6k'), [1600])
})

test('a scale word must be a whole word', () => {
  assert.deepEqual(values('12 milímetros'), [12])
  assert.deepEqual(values('7 miniaturas'), [7])
  assert.deepEqual(values('5 kilos'), [5])
})

test('dates, list markers and identifiers are not quantities', () => {
  assert.deepEqual(values('Em 2026-03 foram 12'), [12])
  assert.deepEqual(values('Em 15/03/2026 foram 12'), [12])
  assert.deepEqual(values('Em 03/2026 foram 12'), [12])
  assert.deepEqual(values('1. Fornecedor A\n2) Fornecedor B'), [])
  assert.deepEqual(values('Fornecedor 0020 vendeu 15'), [15])
  assert.deepEqual(values('Pedido F0020 e PO-123 somam 9'), [9])
  assert.deepEqual(values('Entre 10-20 itens'), [10, 20])
})

test('a year is skipped only when another quantity is there to answer', () => {
  assert.deepEqual(answerNumber('Em 2026, o total foi de R$ 1.200,00.'), {
    value: 1200,
    among: 1,
  })
  assert.deepEqual(answerNumber('Resposta: 2026'), { value: 2026, among: 1 })
})

test('with several quantities the answer is the first one, and the reader says how many there were', () => {
  const read = answerNumber('Foram 12 pedidos, no total de R$ 1.200,00.')
  assert.deepEqual(read, { value: 12, among: 2 })
  assert.deepEqual(
    quantitiesIn('Foram 12 pedidos, no total de R$ 1.200,00.').map(({ value }) => value),
    [12, 1200],
  )
})

test('a line that starts with the answer marker is the answer, whatever else the text says', () => {
  const text = 'Somei 3 tabelas em 2026.\n**Resposta:** R$ 1.805.000,00\nObs.: 14 linhas ignoradas.'
  assert.deepEqual(answerNumber(text), { value: 1_805_000, among: 1 })
  assert.deepEqual(answerNumber('Answer: 7\nAnswer: 9')?.value, 9)
})

test('no quantity is no answer', () => {
  assert.equal(answerNumber(''), null)
  assert.equal(answerNumber('Não tenho acesso a esses dados.'), null)
  assert.equal(answerNumber('Resposta:'), null)
  assert.equal(answerNumber('Resposta:\n12 itens')?.value, 12)
})

test('after a scale word the separator its language groups with still groups, the other is the decimal point', () => {
  assert.deepEqual(values('R$ 1,234 milhão'), [1_234_000])
  assert.deepEqual(values('US$ 2.345 billion'), [2_345_000_000])
  assert.deepEqual(values('R$ 1,500 mil'), [1500])
  assert.deepEqual(values('R$ 1.234.567 mil'), [1_234_567_000])
  assert.deepEqual(values('R$ 1.234,5 milhão'), [1_234_500_000])
  assert.deepEqual(values('R$ 1.500 mil'), [1_500_000])
  assert.deepEqual(values('R$ 2.921 mil'), [2_921_000])
  assert.deepEqual(values('R$ 1.234 milhões'), [1_234_000_000])
  assert.deepEqual(values('US$ 1,500 thousand'), [1_500_000])
  assert.deepEqual(values('R$ 3.2 milhões'), [3_200_000])
  assert.deepEqual(values('1.500k'), [1500])
})

test('an ordinal is no figure', () => {
  assert.deepEqual(
    values('No 1º trimestre de 2026, a receita foi de R$ 3,2 milhões'),
    [2026, 3_200_000],
  )
  assert.deepEqual(values('A 2ª maior filial vendeu 40'), [40])
  assert.deepEqual(values('Ranked 3rd, with 12 orders; 1st had 20'), [12, 20])
  assert.deepEqual(values('Foram 1 mil pedidos'), [1000])
})

test('a figure the question already holds is not the answer, unless nothing else is left', () => {
  const asked = 'What is the on-time rate of Alfa over the last 180 days, in percent?'
  assert.deepEqual(
    answerNumber('Over the last 180 days, the on-time rate of Alfa was 85.5%.', asked),
    { value: 85.5, among: 1 },
  )
  assert.deepEqual(answerNumber('Resposta: 180', asked), { value: 180, among: 1 })
  assert.deepEqual(answerNumber('Over the last 180 days, there were 180 late orders.', asked), {
    value: 180,
    among: 2,
  })
})
