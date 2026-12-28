import { ModelId } from '@conexus/contracts'
import type { LakePort } from '@conexus/evals'
import { JUDGE_MODEL, lakeTools } from '@conexus/evals'
import type { ModelWithRetries } from '@mastra/core/agent'
import { Agent } from '@mastra/core/agent'
import type { LabConfig } from '../../../../infra/config/lab.ts'
import { Failure } from '../../../../infra/failure.ts'
import type { AccountModel, QueueDeps } from '../../model-accounts/index.ts'
import { accountModels } from '../../model-accounts/index.ts'

/** The agent the Lab measures: a bare data agent, which says nothing about the product's agent (card #2578). */
export const LAB_MODEL = ModelId.parse('anthropic/claude-sonnet-5-5')
export const LAB_JUDGE = ModelId.parse(JUDGE_MODEL)
export const LAB_INSTRUCTIONS = `You answer one question about a company's data.
- Read the data with the tools before you answer. Never state a figure you did not read.
- Use data_describe to find the table and its columns, then data_read.
- Answer in the language of the question, in one or two sentences, with the figure, list or month asked for.
- If the question can mean two things, or lacks the period, ask one short question instead of answering.
- If the data does not hold the answer, or the person may not see it, say so and give no figure.`

/** Added after either version's instructions, so the analyses do not measure the length limit (card #2614). */
const LAB_ANALYSIS_RULE =
  'For why, relate, analyse, what to do or what was not asked: look at purchases, stock and sales, and answer in up to 200 words with the numbers, what links them, what to do and what the data does not say.'

export function labDataAgent(args: {
  lake: LakePort
  model: ModelWithRetries[]
  instructions?: string | undefined
}): Agent {
  return new Agent({
    id: 'lab-data',
    name: 'lab-data',
    instructions: `${args.instructions ?? LAB_INSTRUCTIONS}\n${LAB_ANALYSIS_RULE}`,
    model: args.model,
    tools: lakeTools(args.lake),
  })
}

const NO_ACCOUNT: readonly string[] = [
  'MODEL_NO_ACCOUNT',
  'MODEL_ACCOUNTS_LIMITED',
  'MODEL_ACCOUNTS_NO_CREDIT',
  'MODEL_ACCOUNTS_REFUSED',
]

/** The accounts of the configured company that serve `model`, never a person's own: the company pays. */
export async function labModels(
  deps: QueueDeps,
  who: LabConfig,
  model: ModelId,
): Promise<AccountModel[]> {
  try {
    return await accountModels(deps, who, model, 'company')
  } catch (error) {
    if (error instanceof Failure && NO_ACCOUNT.includes(error.code)) {
      throw new Failure('LAB_NO_MODEL_ACCOUNT', { cause: error })
    }
    throw error
  }
}
