import { HubFailure } from '../../platform/hub.ts'
import { ChangedNotice } from '../changed-notice.tsx'
import { Empty, Loading, ReadFailure } from '../states.tsx'
import { Alert, AlertBox } from '../ui/alert.tsx'
import { Button } from '../ui/button.tsx'
import { Notice, useNotice } from '../ui/notice.tsx'
import { Skeleton } from '../ui/skeleton.tsx'
import { Spinner } from '../ui/spinner.tsx'

import { Boxed, entry, noop } from './kit.tsx'
import type { ShowcaseEntry } from './types.ts'

function Saved() {
  const notice = useNotice()
  return <Button onClick={() => notice({ title: 'Padrão salvo' })}>Salvar padrão</Button>
}

export const FEEDBACK: readonly ShowcaseEntry[] = [
  entry(
    'alert.tsx',
    'Retorno',
    'Uma frase de erro junto do que falhou; o que parou um objeto inteiro vai numa caixa com o ícone e a ação dentro.',
    () => <Alert tone="danger">Não foi possível salvar.</Alert>,
    [
      [
        'error',
        () => (
          <AlertBox>
            <Alert tone="danger">A última rodada falhou.</Alert>
            <Button variant="primary">Rodar agora</Button>
          </AlertBox>
        ),
      ],
    ],
  ),
  entry(
    'notice.tsx',
    'Retorno',
    'Um aviso calmo, lido sem urgência; o que deu certo longe do olho avisa no canto e some sozinho.',
    () => <Notice>Senha criada. Você já entrou.</Notice>,
    [['default', () => <Saved />]],
  ),
  entry(
    'changed-notice.tsx',
    'Retorno',
    'Uma gravação recusada porque outra pessoa mudou antes: a frase e o caminho até o que vale agora.',
    () => (
      <ChangedNotice
        error={new HubFailure('WRITE_STALE', { outcomeUnknown: false })}
        onSee={noop}
      />
    ),
  ),
  entry('spinner.tsx', 'Retorno', 'Algo está em andamento e não tem forma própria.', () => (
    <Spinner label="Carregando" />
  )),
  entry('skeleton.tsx', 'Retorno', 'A forma do que está chegando.', () => (
    <Skeleton className="h-6 w-48" />
  )),
  entry(
    'states.tsx',
    'Retorno',
    'Carregando, falha de leitura e lista vazia de uma página.',
    () => <Empty>Nenhum projeto ainda.</Empty>,
    [
      [
        'loading',
        () => (
          <Boxed>
            <Loading />
          </Boxed>
        ),
      ],
      ['error', () => <ReadFailure text="Não foi possível carregar os Projetos." onRetry={noop} />],
    ],
  ),
]
