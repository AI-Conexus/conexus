import { z } from 'zod'
import { CompanyId } from './companies.ts'
import { ConnectionId, OfferedRead } from './connectors.ts'
import { ConversationId } from './conversations.ts'
import type { FailureCode } from './failures.ts'
import type { ProjectId } from './library-ids.ts'
import { MACHINE_FILE_FAILURES, MACHINE_TOOL, MachineFileQuery, SHOWN_TEXT_MAX } from './machine.ts'

/** The Assistant's controller, as Mastra's routes name it (`/agent-controller/assistant/…`, step 24.1). */
export const ASSISTANT_CONTROLLER = 'assistant'

/** The Assistant's own tools, by name; the units after U2 add theirs. */
export const ASSISTANT_TOOL = {
  overview: 'conexus_overview',
  showFile: MACHINE_TOOL.showFile,
  proposeApp: 'propose_app',
  proposeAppChange: 'propose_app_change',
  proposeAutomation: 'propose_automation',
  proposeCompanyMemory: 'propose_company_memory',
} as const

/** An automation's id: Mastra's schedule id of the row (`schedule_<slug>`), its uuid derived from the creation's attempt (step 24.2). */
export const AutomationId = z
  .string()
  .regex(
    /^schedule_conexus-automation-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  )
  .brand('AutomationId')
export type AutomationId = z.infer<typeof AutomationId>

/** A connection the conversation's place offers, and whether the conversation chose it. */
export const SessionConnection = z.object({
  connectionId: ConnectionId,
  connector: z.string(),
  name: z.string(),
  chosen: z.boolean(),
})
export type SessionConnection = z.infer<typeof SessionConnection>

/** The file of a conversation's machine, as a download: `GET`, the bytes with their type, for the owner alone. */
export function assistantFilePath(ids: {
  companyId: string
  conversationId: string
  path: string
}): string {
  const url = ASSISTANT_FILE.url
    .replace(':companyId', encodeURIComponent(ids.companyId))
    .replace(':conversationId', encodeURIComponent(ids.conversationId))
  return `${url}?${new URLSearchParams({ path: ids.path })}`
}

/** What `data_describe` answers the model, and the screen reads from the stored result (code C21): the systems the place reads live. */
export const DataResult = z.object({
  kind: z.literal('CATALOG'),
  systems: z.array(
    z.object({
      name: z.string(),
      connector: z.string(),
      reads: z.array(OfferedRead.omit({ allowed: true })),
    }),
  ),
})
export type DataResult = z.infer<typeof DataResult>

/** A read's value that is a list of rows. */
export const ReadRows = z.looseObject({ linhas: z.array(z.unknown()) })

/** A read the provider asked to wait for, with the wait it named. */
export const ReadBusy = z.object({ kind: z.literal('BUSY'), waitMs: z.number().nullable() })

const Summary = z.string().min(1).max(4000)

/** What the model gives `propose_app` and `propose_app_change` (step 24.3.2): the plan is a file, never the chat's text. */
export const ProposeAppInput = z.object({
  summary: Summary.describe(
    'A few lines the person reads on the button: who uses the app, what they record or see, which systems it reads.',
  ),
  briefing: z.string().min(1).max(500).describe('The path of the briefing file you wrote.'),
})
export type ProposeAppInput = z.infer<typeof ProposeAppInput>

/** The briefing as the tool read it when it ran, kept with the call: the machine may be gone at the touch. */
export const Briefing = z.object({ name: z.string(), content: z.string().max(SHOWN_TEXT_MAX) })
export type Briefing = z.infer<typeof Briefing>

/**
 * What `propose_app` (Início, **Criar app**) and `propose_app_change` (a Projeto, **Mandar para
 * Construir**) answer: the need, summarized, and its briefing. Mastra keeps each output as stored,
 * so a proposal stored before step 24.3.2 has no briefing.
 */
export const ProposedApp = z.object({ summary: Summary, briefing: Briefing.optional() })
export type ProposedApp = z.infer<typeof ProposedApp>

/** Why a proposal was not made: the model writes the briefing again and calls again. */
export const ProposeRefused = z.object({
  kind: z.literal('PROPOSE_REFUSED'),
  reason: z.enum(['OUTSIDE', 'NOT_FOUND', 'NOT_TEXT', 'TOO_LARGE', 'MACHINE_UNAVAILABLE']),
})
export type ProposeRefused = z.infer<typeof ProposeRefused>

/** What `conexus_overview` answers (code C21: a list per kind of thing, no free text). */
export type Overview = {
  projects: readonly {
    projectId: ProjectId
    name: string
    app: { kind: 'PUBLISHED'; version: string } | { kind: 'NOT_PUBLISHED' }
  }[]
  /** The company has more live Projetos than the page `projects` holds. */
  moreProjects: boolean
  connections: readonly SessionConnection[]
}

const InCompany = z.object({ companyId: CompanyId })
const OfConversation = InCompany.extend({ conversationId: ConversationId })
const READ_FAILURES = [
  'NOT_FOUND',
  'SESSION_REQUIRED',
  'DATABASE_UNAVAILABLE',
] as const satisfies readonly FailureCode[]

/** The longest title a person gives a conversation. */
export const CONVERSATION_TITLE_MAX = 120

/** The title a person gives a conversation, as the screen's field and the Hub's guard both read it. */
export const ConversationTitle = z.string().trim().min(1).max(CONVERSATION_TITLE_MAX)

/**
 * The route that gives the bytes of a file of the conversation's machine, `GET` with the file's
 * `path` in the query, to the conversation's owner alone. It answers bytes, which an operation
 * (JSON bodies) does not declare: the server registers it beside the operations.
 */
export const ASSISTANT_FILE = {
  url: '/api/companies/:companyId/assistant/conversations/:conversationId/files',
  params: OfConversation,
  query: MachineFileQuery,
  failures: [
    ...READ_FAILURES,
    'REQUEST_MALFORMED',
    'REQUEST_ORIGIN_REFUSED',
    'CONVERSATION_NOT_FOUND',
    ...MACHINE_FILE_FAILURES,
  ] as const satisfies readonly FailureCode[],
}
