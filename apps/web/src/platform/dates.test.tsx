import { expect, test } from 'vitest'
import { greetingOf, relativeDayOf, weekdayAndHour } from './dates.ts'
import { i18n } from './i18n.ts'

const NINE = new Date('2026-12-13T12:00:00.000Z')
const SUNDAY_NIGHT = '2026-12-13T06:07:00.000Z'

test('a saudação e o dia da semana em português, como antes', () => {
  expect(greetingOf(NINE, 'Ana Souza')).toBe('Bom dia, Ana')
  expect(weekdayAndHour(SUNDAY_NIGHT)).toBe('domingo, 13/12, às 03:07')
})

test('o dia relativo: hoje, ontem e há N dias (founder, 2026-12-17, I: B)', () => {
  expect(relativeDayOf('2026-12-13T08:00:00.000Z', NINE)).toBe('hoje')
  expect(relativeDayOf('2026-12-12T12:00:00.000Z', NINE)).toBe('ontem')
  expect(relativeDayOf('2026-12-10T12:00:00.000Z', NINE)).toBe('há 3 dias')
})

test('em inglês mudam as palavras; os números da data ficam no formato brasileiro', async () => {
  await i18n.changeLanguage('en')
  expect(greetingOf(NINE, 'Ana Souza')).toBe('Good morning, Ana')
  expect(weekdayAndHour(SUNDAY_NIGHT)).toBe('Sunday, 13/12, at 03:07')
  expect(relativeDayOf('2026-12-12T12:00:00.000Z', NINE)).toBe('yesterday')
  expect(relativeDayOf('2026-12-10T12:00:00.000Z', NINE)).toBe('3 days ago')
})
