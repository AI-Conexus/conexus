import { z } from 'zod'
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
