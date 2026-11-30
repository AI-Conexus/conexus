// What a test does to a Projeto's logins in a company database of the test server: asks as one of
// them, or takes the database back to how an older app has it.
import type { ProjectId } from '@conexus/hub-api'
import { appLogin, appLoginPassword, dataSchema } from '@conexus/hub-api'
import pg from 'pg'
import type { AppLoginKey } from './config-apps.ts'
import type { DatabaseUrl } from './database.ts'

/**
 * The company's database as an app made before the published data has it: no place for it, the
 * login's path with the app's schema alone and temporary tables everyone's.
 */
export async function forgetPublishedPlace(owner: DatabaseUrl, projectId: ProjectId) {
  const { schema, runLogin, readLogin, migrateLogin } = appLogin(projectId)
  const database = new URL(owner.reveal()).pathname.slice(1)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    await client.query(`DROP SCHEMA "${dataSchema(projectId)}" CASCADE`)
    for (const login of [runLogin, readLogin].map((name) => `"${name}"`))
      await client.query(`ALTER ROLE ${login} SET search_path = "${schema}"`)
    await client.query(`REVOKE TEMPORARY ON DATABASE ${database} FROM "${migrateLogin}"`)
    await client.query(`GRANT TEMPORARY ON DATABASE ${database} TO PUBLIC`)
  } finally {
    await client.end()
  }
}

/** Takes the published data's grants out of a read login, which `DROP ROLE` would refuse. */
export async function forgetPublishedRead(owner: DatabaseUrl, projectId: ProjectId) {
  const { readLogin } = appLogin(projectId)
  const data = dataSchema(projectId)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    const publisher = await client.query(
      `select a.rolname from pg_default_acl d join pg_roles a on a.oid = d.defaclrole
        where d.defaclnamespace = to_regnamespace($1)`,
      [`"${data}"`],
    )
    await client.query('BEGIN')
    await client.query(`SET LOCAL ROLE "${publisher.rows[0].rolname}"`)
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA "${data}" REVOKE SELECT ON TABLES FROM "${readLogin}"`,
    )
    await client.query(`REVOKE SELECT ON ALL TABLES IN SCHEMA "${data}" FROM "${readLogin}"`)
    await client.query('COMMIT')
    await client.query(`REVOKE USAGE ON SCHEMA "${data}" FROM "${readLogin}"`)
  } finally {
    await client.end()
  }
}

/** One statement as one of the company database's logins, with the password derived from the key. */
export async function queryAsLogin(
  owner: DatabaseUrl,
  login: string,
  appLoginKey: AppLoginKey,
  text: string,
) {
  const url = new URL(owner.reveal())
  url.username = login
  url.password = await appLoginPassword({ key: appLoginKey.reveal(), login })
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  try {
    return (await client.query(text)).rows
  } finally {
    await client.end()
  }
}
