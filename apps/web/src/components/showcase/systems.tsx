import { DatabaseIcon, ShoppingCartIcon, ZapIcon } from 'lucide-react'
import { useState } from 'react'
import type { Day } from '../day-strip.tsx'
import { DayStrip } from '../day-strip.tsx'
import { HealthCard } from '../health-card.tsx'
import { LinkStage } from '../link-stage.tsx'
import { ObjectHero } from '../object-hero.tsx'
import { SystemCard, systemCardLink } from '../system-card.tsx'
import { Button } from '../ui/button.tsx'
import { ChoiceCard, ChoiceGroup } from '../ui/choice-card.tsx'
import { Meter } from '../ui/meter.tsx'
import { RollingNumber } from '../ui/rolling-number.tsx'
import type { StepStatus } from '../ui/step-ring.tsx'
import { StepRing } from '../ui/step-ring.tsx'
import { SubjectShelf } from '../ui/subject-shelf.tsx'

import { entry } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

const DAYS: readonly Day[] = Array.from({ length: 30 }, (_, at) => ({
  key: `dia-${at}`,
  outcome: at > 26 ? 'failed' : 'ok',
  title: at > 26 ? 'não copiou' : 'copiou',
}))

const PLATE = <DatabaseIcon aria-hidden="true" className="size-6 text-accent" />

function Stage(props: { state: Parameters<typeof LinkStage>[0]['state']; small?: true }) {
  return (
    <LinkStage
      system={PLATE}
      state={props.state}
      label="Sistema ligado ao Conexus"
      size={props.small ? 'small' : 'default'}
    />
  )
}

const DAY_STRIP = (
  <DayStrip days={DAYS} label="Últimos 30 dias: os 3 últimos sem copiar" ends={['26/11', 'Hoje']} />
)

function Rolling() {
  const [rows, setRows] = useState(41_208)
  return (
    <div className="flex items-center gap-md">
      <RollingNumber value={rows} text={rows.toLocaleString('pt-BR')} className="text-heading" />
      <Button onClick={() => setRows(rows + 312)}>Somar linhas</Button>
    </div>
  )
}

const STEPS: readonly [StepStatus, string][] = [
  ['pending', 'Na fila'],
  ['running', 'Rodando'],
  ['done', 'Deu certo'],
  ['warning', 'Retida'],
  ['failed', 'Caiu'],
]

function Shelf() {
  const [subject, setSubject] = useState('vendas')
  return (
    <SubjectShelf
      label="Assuntos"
      value={subject}
      onValueChange={setSubject}
      subjects={[
        {
          id: 'vendas',
          name: 'Vendas',
          icon: <ShoppingCartIcon aria-hidden="true" />,
          count: 2,
          content: 'Notas e pedidos, e os itens das notas.',
        },
        {
          id: 'eventos',
          name: 'Eventos',
          icon: <ZapIcon aria-hidden="true" />,
          count: 1,
          content: 'Os eventos da agenda.',
        },
      ]}
    />
  )
}

export const SYSTEMS: readonly ShowcaseEntry[] = [
  entry(
    'link-stage.tsx',
    'Dados',
    'O cabo entre um sistema e o Conexus, ao lado do estado escrito.',
    () => <Stage state="linked" />,
    [
      ['stage.IDLE', () => <Stage state="idle" />],
      ['stage.TESTING', () => <Stage state="testing" />],
      ['stage.BROKEN', () => <Stage state="broken" />],
      ['stage.OFF', () => <Stage state="off" />],
      ['stage.SMALL', () => <Stage state="linked" small />],
    ],
  ),
  entry('day-strip.tsx', 'Dados', 'Um traço por dia: a saúde sem ler tabela.', () => DAY_STRIP),
  entry(
    'health-card.tsx',
    'Retorno',
    'Um sistema que precisa da pessoa: o que houve e a saída.',
    () => (
      <HealthCard
        stage={<Stage state="broken" small />}
        title="O sistema recusou o login em 22/12"
        actions={<Button variant="primary">Conectar de novo</Button>}
        below={DAY_STRIP}
      >
        Nada foi copiado desde então. As tabelas continuam em Dados.
      </HealthCard>
    ),
  ),
  entry(
    'object-hero.tsx',
    'Dados',
    'O alto da página de um sistema: o que é, o que fazer e o desenho dele.',
    () => (
      <ObjectHero
        title="Sankhya"
        lead="2 tabelas, copiadas a cada 24 h"
        actions={<Button variant="primary">Copiar agora</Button>}
        picture={<Stage state="linked" />}
        below={DAY_STRIP}
      >
        A última cópia trouxe 14 linhas.
      </ObjectHero>
    ),
  ),
  entry(
    'system-card.tsx',
    'Dados',
    'Um sistema ligado ou à venda, numa grade: o cartão inteiro abre, a ação fica à parte.',
    () => (
      <SystemCard
        logo={PLATE}
        name={
          <a className={systemCardLink} href="#Dados">
            Sankhya
          </a>
        }
        type="ERP"
        tags={['Vendas', 'Financeiro', 'mais 5']}
        state="Funcionando"
        action={<Button size="sm">Abrir</Button>}
      >
        Copia para Dados
      </SystemCard>
    ),
    [
      [
        'loading',
        () => (
          <SystemCard
            logo={PLATE}
            name={
              <a className={systemCardLink} href="#Dados">
                Loja virtual
              </a>
            }
            type="Banco de dados"
          >
            <Meter value={50} aria-label="Primeira cópia" />
          </SystemCard>
        ),
      ],
      [
        'disabled',
        () => (
          <SystemCard
            dimmed
            logo={PLATE}
            name="Google Drive"
            type="Arquivos"
            state="Ainda não disponível"
          />
        ),
      ],
    ],
  ),
  entry(
    'subject-shelf.tsx',
    'Dados',
    'Os assuntos de um sistema de um lado, o que o escolhido traz do outro.',
    () => <Shelf />,
  ),
  entry(
    'choice-card.tsx',
    'Ações',
    'Poucas escolhas desenhadas como cartões, uma marcada.',
    () => (
      <ChoiceGroup aria-label="De quanto em quanto" defaultValue="24h">
        <ChoiceCard value="1h" title="A cada 1 h" description="Para o que muda o dia todo." />
        <ChoiceCard value="24h" title="A cada 24 h" description="Uma vez por dia." />
      </ChoiceGroup>
    ),
    [
      [
        'disabled',
        () => (
          <ChoiceGroup aria-label="Quando copiar">
            <ChoiceCard
              value="never"
              title="Só quando eu pedir"
              description="Nada roda sozinho."
              disabled
            />
          </ChoiceGroup>
        ),
      ],
    ],
  ),
  entry('meter.tsx', 'Retorno', 'Quanto de um trabalho já foi feito.', () => (
    <Meter value={50} aria-label="Primeira cópia" className="w-64" />
  )),
  entry('rolling-number.tsx', 'Dados', 'Uma contagem que muda com a tela aberta.', () => (
    <Rolling />
  )),
  entry(
    'step-ring.tsx',
    'Retorno',
    'O sinal de um passo ou de uma execução, sempre ao lado da palavra.',
    () => (
      <ul className="flex flex-col gap-sm">
        {STEPS.map(([status, word]) => (
          <li key={status} className="flex items-center gap-sm">
            <StepRing status={status} />
            {word}
          </li>
        ))}
      </ul>
    ),
  ),
]
