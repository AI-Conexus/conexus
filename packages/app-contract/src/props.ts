// What a Projeto's app receives from the platform (decision 0019, security S4). Everything here is
// visible to the app's code, so it carries only what the app may know.
import { z } from 'zod'
import type { Connectors } from './connectors.ts'
import type { Db } from './db.ts'
import { RoleName } from './manifest.ts'

/** How the caller holds the app: a member builds it and holds every role (E1); a person given the app holds one, or none. */
export const CallerAccess = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('BUILDER') }),
  z.strictObject({ kind: z.literal('USER'), role: RoleName.nullable() }),
])
export type CallerAccess = Readonly<z.infer<typeof CallerAccess>>

/** Who calls the app: the person, the Projeto and how they hold the app, never an e-mail or a company. */
export const Caller = z.object({
  personId: z.string().min(1),
  personName: z.string().min(1),
  projectId: z.string().min(1),
  projectName: z.string().min(1),
  access: CallerAccess,
})
export type Caller = Readonly<z.infer<typeof Caller>>

/** The dispatcher's `props` to the app's Worker, which reads them as `ctx.props`. */
export type AppProps = Readonly<{ caller: Caller; db: Db; connectors: Connectors }>

/**
 * What a saved tool's Worker receives from the dispatcher, version 1 (step 24.4): `data.read` reads
 * one of the reads its version declares, through the Hub, and resolves with the read's whole answer;
 * any other answer rejects with its code as the message. The operation and the input come from
 * generated code, so they enter as `string` and `unknown` and the Hub parses them (code C27).
 */
export type ToolProps = Readonly<{
  data: Readonly<{ read(operation: string, input: unknown): Promise<unknown> }>
}>
