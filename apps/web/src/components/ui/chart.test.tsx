import { render } from '@testing-library/react'
import { Bar, BarChart } from 'recharts'
import { expect, test } from 'vitest'
import { ChartContainer } from './chart.tsx'
import { giveChartsASize } from './test-chart-size.ts'

test('o gráfico põe as cores no style do contêiner e não escreve nenhum <style>', () => {
  giveChartsASize()
  const { container } = render(
    <ChartContainer config={{ total: { color: 'rgb(0, 0, 255)' } }}>
      <BarChart data={[{ total: 1 }]}>
        <Bar dataKey="total" fill="var(--color-total)" isAnimationActive={false} />
      </BarChart>
    </ChartContainer>,
  )
  const chart = container.querySelector<HTMLElement>('[data-slot="chart"]')
  expect(chart?.style.getPropertyValue('--color-total')).toBe('rgb(0, 0, 255)')
  expect(document.querySelectorAll('style')).toHaveLength(0)
  expect(container.querySelector('.recharts-bar-rectangle path')?.getAttribute('fill')).toBe(
    'var(--color-total)',
  )
})
