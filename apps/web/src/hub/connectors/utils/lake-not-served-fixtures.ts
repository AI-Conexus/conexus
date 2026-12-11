import { LakeTablesOfConnection } from '@conexus/hub-api'

/** The lake of a Sankhya on SQL Server, with the reason its connector declares. */
export const NOT_SERVED = LakeTablesOfConnection.shape.lake.parse({
  kind: 'NOT_SERVED',
  reason: {
    'pt-BR': 'Este Sankhya roda em SQL Server; a cópia lê só Oracle 12c ou mais novo.',
    en: 'This Sankhya runs on SQL Server; the copy reads only Oracle 12c or later.',
  },
})

/** The whole notice, as a person reads it. */
export const NOT_SERVED_PT =
  'A cópia para o lake ainda não serve a esta ligação. Este Sankhya roda em SQL Server; a cópia lê só Oracle 12c ou mais novo. As leituras ao vivo não mudam.'
export const NOT_SERVED_EN =
  'The lake copy does not serve this connection yet. This Sankhya runs on SQL Server; the copy reads only Oracle 12c or later. Live reads do not change.'
