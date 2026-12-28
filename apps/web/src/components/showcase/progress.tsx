import { AnswerMark } from '../answer-mark.tsx'
import { CostGauge } from '../cost-gauge.tsx'
import { EmptyPair } from '../empty-pair.tsx'
import { MeasureBars } from '../measure-bars.tsx'
import { ProgressCells } from '../progress-cells.tsx'
import { StatusDot } from '../status-dot.tsx'
import { entry } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

/** The pieces that show work running and what it gave. */
export const PROGRESS: readonly ShowcaseEntry[] = [
  entry(
    'status-dot.tsx',
    'Dados',
    'A cor de uma linha, sempre ao lado das palavras que dizem o mesmo; a que roda solta um anel.',
    () => <StatusDot tone="good" />,
    [['loading', () => <StatusDot tone="running" />]],
  ),
  entry(
    'empty-pair.tsx',
    'Dados',
    'Onde duas coisas ainda vão ser comparadas: duas folhas vazias e a frase.',
    () => <EmptyPair sentence="Nenhuma comparação ainda." />,
  ),
  entry(
    'cost-gauge.tsx',
    'Dados',
    'O que foi gasto do máximo que pode ser gasto, em meio círculo.',
    () => <CostGauge share={0.3} spent="US$ 4,50" limit="máximo US$ 15" label="Custo" />,
  ),
  entry(
    'progress-cells.tsx',
    'Dados',
    'Uma casa por item de um trabalho longo, oito por linha: esperando, rodando ou pronta.',
    () => (
      <ProgressCells
        label="Itens"
        cells={[
          { key: '1', label: 'Item 1: certo', state: 'right' },
          { key: '2', label: 'Item 2: errado', state: 'wrong' },
          { key: '3', label: 'Item 3: em andamento', state: 'running' },
          { key: '4', label: 'Item 4: esperando', state: 'waiting' },
        ]}
      />
    ),
  ),
  entry(
    'answer-mark.tsx',
    'Dados',
    'Se uma resposta estava certa: o ícone e o nome, depois a cor.',
    () => <AnswerMark right label="Certa" />,
    [['error', () => <AnswerMark right={false} label="Errada" />]],
  ),
  entry(
    'measure-bars.tsx',
    'Dados',
    'Uma medida de duas coisas, barra contra barra, com quanto a segunda andou e se isso é bom.',
    () => (
      <MeasureBars
        name="Acerto"
        change={{ words: '35% melhor', good: true, down: false }}
        bars={[
          { name: 'Atual', value: 65, max: 100, shown: (value) => `${Math.round(value)}%` },
          {
            name: 'Nova',
            value: 88,
            max: 100,
            shown: (value) => `${Math.round(value)}%`,
            strong: true,
          },
        ]}
      />
    ),
  ),
]
