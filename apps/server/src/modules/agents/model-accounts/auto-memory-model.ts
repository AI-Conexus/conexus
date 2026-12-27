import type { ModelId } from '@conexus/contracts'
import { ModelId as ParsedModelId } from '@conexus/contracts'
import { resolveAutoModelId } from '@mastra/memory'
import { isChoosable } from './providers.ts'

/**
 * The model Mastra's `'auto'` picks for a conversation on `main`: the main provider's cheap model,
 * or `main` itself for a provider it does not know. `canUseProvider` keeps the server's environment
 * out of it, so Gemini never outranks the conversation's provider (`@mastra/memory` 1.45.0
 * `resolveAutoModelId`).
 * None when the pick is not a model the picker offers, so the call follows the conversation's model.
 */
export function autoMemoryModel(main: ModelId): ModelId | null {
  const pick = resolveAutoModelId(main, { canUseProvider: () => false })
  return pick !== undefined && isChoosable(pick) ? ParsedModelId.parse(pick) : null
}
