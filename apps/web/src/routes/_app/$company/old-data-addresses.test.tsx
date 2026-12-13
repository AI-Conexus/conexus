import { screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { LIST, openData } from '../../../hub/copies/test-hub.tsx'
import { hubServer } from '../../../platform/test-hub.tsx'

const server = hubServer()

test.each([
  ['?layer=treated&folder=vendas', '?layer=silver&folder=vendas'],
  ['?layer=business', '?layer=gold'],
  ['?folder=sankhya', '?layer=bronze&folder=sankhya'],
])('redirects the old Data address %s to the Catalog', async (old, canonical) => {
  const history = openData(server, {}, `${LIST}${old}`)
  await screen.findByRole('main')
  await waitFor(() => expect(history.location.href).toBe(`${LIST}/catalog${canonical}`))
})
