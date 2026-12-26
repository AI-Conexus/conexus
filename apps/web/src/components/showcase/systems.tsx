import { DatabaseIcon, ShoppingCartIcon, ZapIcon } from 'lucide-react'
import { useState } from 'react'
import { HealthCard } from '../health-card.tsx'
import { LinkStage } from '../link-stage.tsx'
import { ObjectHero } from '../object-hero.tsx'
import { SystemCard, systemCardLink } from '../system-card.tsx'
import { Button } from '../ui/button.tsx'
import { SubjectShelf } from '../ui/subject-shelf.tsx'

import { entry } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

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
  entry(
    'health-card.tsx',
    'Retorno',
    'Um sistema que precisa da pessoa: o que houve e a saída.',
    () => (
      <HealthCard
        stage={<Stage state="broken" small />}
        title="O sistema recusou o login em 22/12"
        actions={<Button variant="primary">Conectar de novo</Button>}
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
]
