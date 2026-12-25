import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'

const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
})
const OUT = '/home/leandrotheodoro/firstmate/data/conexus-visual-pecas-comuns/shots'
const PIECES = [
  'link-stage.tsx',
  'health-card.tsx',
  'object-hero.tsx',
  'system-card.tsx',
  'subject-shelf.tsx',
  'choice-card.tsx',
  'step-ring.tsx',
  'meter.tsx',
  'toggle-group.tsx',
  'tabs.tsx',
  'breadcrumb.tsx',
  'list.tsx',
  'layer-list.tsx',
  'step-bar.tsx',
  'data-grid.tsx',
  'layer-glyph.tsx',
  'fact.tsx',
  'columns-table.tsx',
]
for (const [name, viewport, scheme] of [
  ['claro', DESKTOP, 'light'],
  ['escuro', DESKTOP, 'dark'],
  ['390', PHONE, 'light'],
] as const) {
  test(`shots ${name}`, async () => {
    const page = await harness.open('/pieces', { viewport, replies: {}, scheme })
    await page.locator('[data-file]').first().waitFor()
    for (const file of PIECES) {
      const one = page.locator(`[data-file="${file}"]`).first()
      if ((await one.count()) === 0) continue
      await one.screenshot({ path: `${OUT}/${file.replace('.tsx', '')}-${name}.png` })
    }
    await page.close()
  })
}
