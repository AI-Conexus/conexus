import { z } from 'zod'
import type { ToolVersionId } from './agent-ids.ts'
import { MACHINE_TOOL } from './machine.ts'

/** The tool of each card the person answers, as the controller names the call it parks. */
export const CARD_TOOLS = { question: 'ask_user', plan: 'submit_plan' } as const

/** The controller's tools that keep the task list, which the screen shows as one list and not as calls. */
export const TASK_TOOLS = ['task_write', 'task_update', 'task_complete', 'task_check'] as const

/** The controller's tool that starts a helper, which the screen shows as the research line (U12). */
export const SUBAGENT_TOOL = 'subagent'

/** The tools that load a skill, which the Builder calls on its own. */
export const SKILL_TOOLS = ['skill', 'skill_read', 'skill_search'] as const

/**
 * The workspace's tools as Mastra names them (`WORKSPACE_TOOLS`), the ones the Builder's closure
 * offers; the server proves each equal to Mastra's constant (`closure.test.ts`, code C27).
 */
export const WORKSPACE_TOOL = {
  readFile: 'mastra_workspace_read_file',
  writeFile: 'mastra_workspace_write_file',
  editFile: 'mastra_workspace_edit_file',
  listFiles: 'mastra_workspace_list_files',
  delete: 'mastra_workspace_delete',
  fileStat: 'mastra_workspace_file_stat',
  mkdir: 'mastra_workspace_mkdir',
  grep: 'mastra_workspace_grep',
  executeCommand: 'mastra_workspace_execute_command',
  getProcessOutput: 'mastra_workspace_get_process_output',
  killProcess: 'mastra_workspace_kill_process',
} as const

/** The app-data tools, the Builder's and the agents' (one name per tool, code C26). */
export const APP_DATA_TOOL = { read: 'app_data_read', check: 'app_data_check' } as const

/** The company-data tools, the same three agents' (one name per tool, code C26). */
export const DATA_TOOL = { describe: 'data_describe', query: 'data_query' } as const

/**
 * The Builder's own tools besides the workspace's: the web, the memory's recall, the check, the
 * three of a Projeto's granted connections, the two that read its app's data, and the two of the company's data; the server proves them equal to its own (code C27).
 */
export const CONVERSATION_TOOL = {
  webSearch: 'web_search',
  webFetch: 'web_fetch',
  recall: 'recall',
  check: 'conexus_check',
  connectorRead: 'connector_read',
  connectorNotes: 'connector_notes',
  connectorNoteSave: 'connector_note_save',
  appDataRead: APP_DATA_TOOL.read,
  appDataCheck: APP_DATA_TOOL.check,
  dataDescribe: DATA_TOOL.describe,
  dataQuery: DATA_TOOL.query,
} as const

/** Every tool the Builder's closure offers (the Builder's mode, `availableTools: [...CLOSED_TOOLS]` in `builder.ts`), each named once. */
export const CLOSED_TOOLS = [
  ...Object.values(WORKSPACE_TOOL),
  ...Object.values(CONVERSATION_TOOL),
  ...SKILL_TOOLS,
  ...Object.values(CARD_TOOLS),
  ...TASK_TOOLS,
  MACHINE_TOOL.requestNetwork,
] as const
export type ClosedTool = (typeof CLOSED_TOOLS)[number]

/**
 * A connector operation's id, the kit's own form (`connector-sdk`'s `operation.ts`); the Hub finds it in the kit
 * through the connectors' door, which alone may read the kit (security S36).
 */
export const OperationId = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9]{1,39}$/)
  .brand('OperationId')
export type OperationId = z.infer<typeof OperationId>

/** What a tool is: a library read of one connection, or code the Construtor wrote and tested (step 24.4). */
export const ToolKind = z.enum(['PRESET', 'CODE'])
export type ToolKind = z.infer<typeof ToolKind>

/** A JSON Schema as `z.toJSONSchema` makes it; the Hub keeps it as data and the thin tool hands it to the model. */
export const JsonSchema = z.record(z.string(), z.unknown())
export type JsonSchema = z.infer<typeof JsonSchema>

/** A `CODE` version's Worker in the tools' namespace, named by its id: step 24.4's U3 uploads and removes it. */
export const ToolWorker = z.string().regex(/^t-[A-Za-z0-9-]{32,36}$/)
export function toolWorkerOf(id: ToolVersionId) {
  return ToolWorker.parse(`t-${id}`)
}

/**
 * One live call of a saved tool, which the Hub opens before it calls the edge and closes after: the
 * edge carries only this key, and the Hub finds the conversation, the version and the turn by it.
 */
export const ToolCallKey = z.uuid().brand('ToolCallKey')
export type ToolCallKey = z.infer<typeof ToolCallKey>

/** What the Hub sends the tools' host at `/<toolVersionId>`, behind Cloudflare Access. */
export const ToolCall = z.object({ call: ToolCallKey, input: z.unknown() })
export type ToolCall = z.infer<typeof ToolCall>

/**
 * Why a call of a saved tool failed, as the edge saw it: its CPU, the call's deadline, an answer
 * that is not JSON or not a success, a throw of its own, or the code its `data.read` rejected with.
 */
const TOOL_FAILURE_REASONS = [
  'CPU',
  'DEADLINE',
  'NOT_JSON',
  'STATUS',
  'THREW',
  'NOT_DECLARED',
  'CALLS_SPENT',
  'NOT_GRANTED',
  'REFUSED',
  'AUTH_REFUSED',
  'UNREADABLE',
  'BUSY',
  'UNREACHABLE',
] as const
export const ToolFailureReason = z.enum(TOOL_FAILURE_REASONS)
export type ToolFailureReason = z.infer<typeof ToolFailureReason>

/** What the tools' host answers: the tool's JSON, why it failed, or that its Worker is gone. */
export const ToolCallAnswer = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('OK'), value: z.unknown() }),
  z.strictObject({ kind: z.literal('FAILED'), reason: ToolFailureReason }),
  z.strictObject({ kind: z.literal('MISSING') }),
])
export type ToolCallAnswer = z.infer<typeof ToolCallAnswer>
