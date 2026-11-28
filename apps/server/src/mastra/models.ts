import { ModelId } from '@conexus/hub-api'
import type { ModelWithRetries } from '@mastra/core/agent'
import type { RequestContext } from '@mastra/core/request-context'
import { z } from 'zod'
import type { MemoryChoice, QueueDeps } from '../harness/model-accounts/public.ts'
import {
  accountModels,
  autoMemoryModel,
  conversationStart,
  memoryModelsFor,
} from '../harness/model-accounts/public.ts'
import { ownerOf } from '../hub/conversations/public.ts'

/** The memory follows the model of the conversation. */
export const FOLLOW = 'conexus:follow'
/** The memory uses the cheap model of the conversation's provider. */
export const AUTO = 'conexus:auto'

export type HubModels = {
  defaultFor(owner: { resourceId: string; sessionId: string }): Promise<ModelId>
  resolve(
    modelId: string,
    call: { resourceId: string; requestContext: RequestContext },
  ): Promise<ModelWithRetries[]>
  memoryFor(owner: { resourceId: string }): Promise<{ observer: string; reflector: string }>
}

const Controller = z.object({ session: z.object({ modelId: z.string() }) })

function alias(choice: MemoryChoice): string {
  if (choice === null) return FOLLOW
  return choice === 'auto' ? AUTO : choice
}

/**
 * The three functions the Hub gives the harness package for its models: which model a new
 * conversation starts on, the accounts that serve a model (one entry each, tried in order), and the
 * models of the company's memory.
 */
export function hubModels(deps: QueueDeps): HubModels {
  /** The model of the conversation a memory call belongs to; the person's default when the call carries none. */
  async function conversationOf(
    owner: ReturnType<typeof ownerOf>,
    requestContext: RequestContext,
  ): Promise<ModelId> {
    const controller = Controller.safeParse(requestContext.get('controller'))
    if (controller.success && controller.data.session.modelId !== '') {
      return ModelId.parse(controller.data.session.modelId)
    }
    deps.log.info({ companyId: owner.companyId }, 'MEMORY_MODEL_WITHOUT_CONVERSATION')
    return (await conversationStart(deps, owner, undefined)).model
  }

  async function concrete(
    owner: ReturnType<typeof ownerOf>,
    asked: string,
    requestContext: RequestContext,
  ): Promise<ModelId> {
    if (asked !== FOLLOW && asked !== AUTO) return ModelId.parse(asked)
    const conversation = await conversationOf(owner, requestContext)
    return asked === FOLLOW ? conversation : (autoMemoryModel(conversation) ?? conversation)
  }

  return {
    defaultFor: async ({ resourceId }) =>
      (await conversationStart(deps, ownerOf(resourceId), undefined)).model,
    resolve: async (asked, { resourceId, requestContext }) => {
      const owner = ownerOf(resourceId)
      return accountModels(deps, owner, await concrete(owner, asked, requestContext))
    },
    memoryFor: async ({ resourceId }) => {
      const chosen = await memoryModelsFor(deps, ownerOf(resourceId))
      return { observer: alias(chosen.observer), reflector: alias(chosen.reflector) }
    },
  }
}
