/** What a company's reader does, and the most the boundary lets a company's role do. */
export const READER_ACTIONS = {
  athena: [
    'athena:StartQueryExecution',
    'athena:GetQueryExecution',
    'athena:GetQueryResults',
    'athena:StopQueryExecution',
    'athena:GetWorkGroup',
  ],
  glue: [
    'glue:GetCatalog',
    'glue:GetCatalogs',
    'glue:GetDatabase',
    'glue:GetDatabases',
    'glue:GetTable',
    'glue:GetTables',
  ],
}

/** What a company's writer does in its own table bucket, through the S3 Tables Iceberg REST endpoint. */
export const WRITER_TABLE_ACTIONS = [
  's3tables:GetTableBucket',
  's3tables:GetNamespace',
  's3tables:ListNamespaces',
  's3tables:ListTables',
  's3tables:GetTable',
  's3tables:CreateTable',
  's3tables:GetTableMetadataLocation',
  's3tables:UpdateTableMetadataLocation',
  's3tables:GetTableData',
  's3tables:PutTableData',
]

export const WRITER_GRANTS = ['SELECT', 'INSERT', 'DELETE', 'DESCRIBE', 'ALTER']

/** The writer's table actions with no `s3tables:namespace` condition key, as the authorization reference lists them. */
export const WRITER_BUCKET_ACTIONS = ['s3tables:GetTableBucket', 's3tables:ListNamespaces']

/**
 * The lake's areas by role. The server's list is `apps/server/src/platform/lake-areas.ts`, and
 * `apps/server/src/platform/lake-areas.test.ts` checks the two agree.
 */
export const COPY_AREAS = ['raw', 'current'] as const
export const TREAT_AREAS = ['tratado', 'negocio'] as const
export const TREAT_READS = ['current'] as const

/**
 * What the treatment does to a table it swaps, through the S3 Tables API: `GetTable` for the version
 * token and `RenameTable` for both renames (the card's U1 measured exactly these two).
 */
export const TREAT_TABLE_ACTIONS = ['s3tables:GetTable', 's3tables:RenameTable']

/** What the treatment holds in Lake Formation on the tables of the areas it writes, as U1 measured. */
export const TREAT_TABLE_GRANTS = ['SELECT', 'DESCRIBE', 'DROP']

/**
 * What the treatment may grant on a table it swaps: the readers' marks, which a rename erases
 * (card #1647, decision B1), as its U1 measured.
 */
export const TREAT_MARK_GRANTS = ['SELECT', 'DESCRIBE']

/**
 * What a lake's granter calls in Lake Formation: the readers' marks, its own grant before a listing,
 * and the listing (card #1647, U1). Lake Formation takes no resource here; the granter's own grant
 * option, on its one lake, is what bounds it.
 */
export const LAKE_GRANT_ACTIONS = [
  'lakeformation:GrantPermissions',
  'lakeformation:RevokePermissions',
  'lakeformation:BatchGrantPermissions',
  'lakeformation:BatchRevokePermissions',
  'lakeformation:ListPermissions',
]

/** What the treatment calls to grant the marks again after a swap (card #1647, U1). */
export const TREAT_MARK_ACTIONS = [
  'lakeformation:GrantPermissions',
  'lakeformation:BatchGrantPermissions',
]

/** What the treatment changes in Glue: dbt drops a table and writes it again with an Athena `CREATE TABLE AS`. */
export const TREAT_CHANGE_ACTIONS = ['glue:CreateTable', 'glue:DeleteTable', 'glue:UpdateTable']

export function catalogChain(bucket: string): string[] {
  return ['catalog', 'catalog/s3tablescatalog', `catalog/s3tablescatalog/${bucket}`]
}

/**
 * What a Glue action that changes a table of these areas names: the table and each of its
 * ancestors, since Glue asks for the action on all of them (AWS Glue guide, "Specifying AWS Glue
 * resource ARNs").
 */
export function changedTableResources(bucket: string, areas: readonly string[]): string[] {
  const child = `s3tablescatalog/${bucket}`
  return [
    ...catalogChain(bucket),
    ...areas.flatMap((area) => [`database/${child}/${area}`, `table/${child}/${area}/*`]),
  ]
}

/** What AWS::Logs::LogGroup's handlers call for one of our groups, with no KMS or delivery. */
export const LOG_GROUP_ACTIONS = [
  'logs:CreateLogGroup',
  'logs:DeleteLogGroup',
  'logs:PutRetentionPolicy',
  'logs:TagResource',
  'logs:UntagResource',
  'logs:ListTagsForResource',
  'logs:GetDataProtectionPolicy',
  'logs:DescribeIndexPolicies',
]
