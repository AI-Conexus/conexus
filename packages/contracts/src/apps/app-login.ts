import type { ProjectId } from '../core/library-ids.ts'
import type { CompanyId } from '../identity/companies.ts'

/**
 * The schema and the three logins of a Projeto's app in its company's database (decision 0021): one
 * runs the app, one applies its migrations, one only reads for the Projeto's agents. Each name keeps the Projeto's id as it is, so SQL quotes
 * it; a login never exists in another company's project, so the derived password opens nothing there.
 */
export function appLogin(projectId: ProjectId) {
  return Object.freeze({
    schema: `app_${projectId}`,
    runLogin: `app_${projectId}_run`,
    migrateLogin: `app_${projectId}_migrate`,
    readLogin: `app_${projectId}_read`,
  })
}
export type AppLogin = ReturnType<typeof appLogin>
/** The schema and the logins a migration needs: the Prévia's, or the conference's. */
export type AppLogins = Readonly<Record<'schema' | 'runLogin' | 'migrateLogin', string>>

/**
 * The schema and two logins of a Projeto's conference, beside the app's (decision 0021): emptied at
 * each conference, with no read login, since no agent reads it. The longest name has 50 characters,
 * under PostgreSQL's 63.
 */
export function appCheckLogin(projectId: ProjectId): AppLogins {
  return Object.freeze({
    schema: `app_${projectId}_check`,
    runLogin: `app_${projectId}_check_run`,
    migrateLogin: `app_${projectId}_check_migrate`,
  })
}

/**
 * The login that owns every published table of one company's database; the company id keeps its
 * derived password from opening another company's database.
 */
export function publishLogin(companyId: CompanyId): string {
  return `conexus_publish_${companyId}`
}

/** The schema of a Projeto's published lake data, owned by the database owner. */
export function dataSchema(projectId: ProjectId): string {
  return `dados_${projectId}`
}

function base64Url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/**
 * A login's password, `HMAC-SHA-256(key, login)` in base64url (decision 0043): the Hub and the
 * dispatcher derive the same one, so no password is stored or sent, and a repeated creation sets
 * the same one again. Web Crypto, which both runtimes have.
 */
export async function appLoginPassword(input: Readonly<{ key: string; login: string }>) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(input.key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return base64Url(await crypto.subtle.sign('HMAC', key, encoder.encode(input.login)))
}
