import type { ModelWithRetries, ToolsInput } from '@mastra/core/agent'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'
import type { WorkspaceFilesystem, WorkspaceSandbox } from '@mastra/core/workspace'

/** Chave do RequestContext com o app da requisição. O host põe; o pacote só lê. */
export const HARNESS_APP_ID_KEY = 'conexus-harness.appId'

/** Chave com o endereço do app, `<nome>--<apelido>`, que o Hub guardou no nascimento. O host põe; o publish lê. */
export const HARNESS_APP_LABEL_KEY = 'conexus-harness.appLabel'

/** A máquina de um app: o sandbox e o disco dele. O pacote não importa nenhum provedor. */
export type AppMachine = {
  sandbox: WorkspaceSandbox
  filesystem: WorkspaceFilesystem
}

/** Cria a máquina de um app sem ligá-la. O Mastra liga na primeira ferramenta. */
// biome-ignore lint/plugin: the app id is the host's opaque key into its machines (C23)
export type AppMachineFactory = (ctx: { appId: string }) => AppMachine

/** Ferramentas a mais que o host dá ao Construtor. */
export type HarnessTools =
  | ToolsInput
  | ((args: { requestContext: RequestContext }) => ToolsInput | Promise<ToolsInput>)

/** Id do roteador do Mastra ("anthropic/claude-sonnet-5-5") ou apelido do host. Opaco para o pacote. */
export type ModelId = string

/** Dono de uma chamada de modelo. O `resourceId` é o que o host deu à sessão (no Hub, `company:<c>:person:<p>`). */
type ModelOwner = {
  // biome-ignore lint/plugin: Mastra's resource id is a plain string; the host parses it into its own owner (C23)
  readonly resourceId: string
}

export interface ConversationOwner extends ModelOwner {
  // biome-ignore lint/plugin: Mastra's session id is a plain string, read and never written by the host (C23)
  readonly sessionId: string
}

/** Uma chamada ao modelo: o dono mais o requestContext do turno. Nunca carrega segredo. */
export interface ModelCall extends ModelOwner {
  readonly requestContext: RequestContext
}

/**
 * O que o `resolve` do host devolve: um modelo, ou a lista nativa do Agent (`ModelWithRetries[]`), usada para girar entre
 * contas. O pacote entrega o valor ao Agent sem mudar. Cada entrada de uma lista precisa de `id` único (duas contas do
 * mesmo modelo têm o mesmo `modelId`, e o Mastra acha a entrada ativa pelo id) e deve abrir a credencial só ao enviar,
 * porque o Mastra monta todas as entradas antes de tentar a primeira.
 */
export type HarnessModel = MastraModelConfig | ModelWithRetries[]

type MemoryModels = {
  readonly observer: ModelId
  readonly reflector: ModelId
}

export type HarnessModels = {
  /** Modelo de uma conversa nova. Padrão: "anthropic/claude-sonnet-5-5". */
  defaultFor?: (owner: ConversationOwner) => ModelId | Promise<ModelId>
  /** Id para modelo e chave. Lança erro se o id não for permitido. Padrão: o próprio id, que vai ao roteador. */
  resolve?: (modelId: ModelId, call: ModelCall) => HarnessModel | Promise<HarnessModel>
  /** Modelos da memória do dono. Padrão: "anthropic/claude-haiku-5-5" nos dois. */
  memoryFor?: (owner: ModelOwner) => MemoryModels | Promise<MemoryModels>
}
