import { CompanyNickname, isReservedNickname } from '@conexus/contracts'
import { createMemoryHistory } from '@tanstack/react-router'
import { expect, test } from 'vitest'
import { createConexus } from '../main.tsx'

// A company's address will start with its nickname (#2136), so no company may take the first word of
// a Hub screen's address. A word a nickname cannot be, by its form, needs no reservation.
test('every first word of a screen address is a reserved nickname', () => {
  const paths = Object.keys(createConexus(createMemoryHistory()).router.routesByPath)
  const words = new Set(
    paths.flatMap((path) => {
      const nickname = CompanyNickname.safeParse(path.split('/')[1])
      return nickname.success ? [nickname.data] : []
    }),
  )
  expect(words).toContain('login')
  expect([...words].filter((word) => !isReservedNickname(word))).toEqual([])
})
