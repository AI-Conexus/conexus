import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Alert } from './alert.tsx'

test('Alert is read as an alert, in the label size and red', () => {
  render(<Alert tone="danger">Não foi possível salvar.</Alert>)
  const alert = screen.getByRole('alert')
  expect(alert.textContent).toBe('Não foi possível salvar.')
  expect(alert.className).toContain('text-label')
  expect(alert.className).toContain('text-danger-text')
})
