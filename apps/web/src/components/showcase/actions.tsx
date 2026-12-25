import { Button } from '../ui/button.tsx'
import { ToggleGroup, ToggleGroupItem } from '../ui/toggle-group.tsx'

import { ACTIVE, entry, FOCUS, HOVER } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

export const ACTIONS: readonly ShowcaseEntry[] = [
  entry(
    'button.tsx',
    'Ações',
    'Uma ação da página; o primário só uma vez por tela.',
    () => (
      <div className="flex flex-wrap items-center gap-lg">
        <Button variant="primary">Salvar</Button>
        <Button size="sm">Pequeno</Button>
        <Button size="icon" aria-label="Ícone" />
        <Button size="icon-sm" aria-label="Ícone pequeno" />
      </div>
    ),
    [
      ['hover', () => <Button {...HOVER}>Salvar</Button>],
      ['focus', () => <Button {...FOCUS}>Salvar</Button>],
      ['active', () => <Button {...ACTIVE}>Salvar</Button>],
      [
        'disabled',
        () => (
          <div className="flex flex-wrap gap-lg">
            <Button disabled>Salvar</Button>
            <Button variant="primary" disabled>
              Salvar
            </Button>
            <Button disabled focusableWhenDisabled>
              Salvando
            </Button>
            <Button variant="primary" disabled focusableWhenDisabled>
              Salvando
            </Button>
          </div>
        ),
      ],
    ],
  ),
  entry(
    'toggle-group.tsx',
    'Ações',
    'Escolher uma visão entre poucas, lado a lado.',
    () => (
      <ToggleGroup defaultValue={['lista']} aria-label="Visão">
        <ToggleGroupItem value="lista">Lista</ToggleGroupItem>
        <ToggleGroupItem value="grade">Grade</ToggleGroupItem>
      </ToggleGroup>
    ),
    [
      [
        'toggle.PILLS',
        () => (
          <ToggleGroup variant="pills" defaultValue={['todos']} aria-label="Tipo">
            <ToggleGroupItem size="pill" value="todos">
              Todos <span className="text-eyebrow tabular-nums">7</span>
            </ToggleGroupItem>
            <ToggleGroupItem size="pill" value="erp">
              ERP <span className="text-eyebrow tabular-nums">1</span>
            </ToggleGroupItem>
          </ToggleGroup>
        ),
      ],
      [
        'disabled',
        () => (
          <ToggleGroup disabled aria-label="Visão">
            <ToggleGroupItem value="lista">Lista</ToggleGroupItem>
          </ToggleGroup>
        ),
      ],
    ],
  ),
]
