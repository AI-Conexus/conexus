import enAccess from './en/access.json' with { type: 'json' }
import enApps from './en/apps.json' with { type: 'json' }
import enCommon from './en/common.json' with { type: 'json' }
import enConnectors from './en/connectors.json' with { type: 'json' }
import enCopies from './en/copies.json' with { type: 'json' }
import enData from './en/data.json' with { type: 'json' }
import enFailures from './en/failures.json' with { type: 'json' }
import enIdentity from './en/identity.json' with { type: 'json' }
import enLab from './en/lab.json' with { type: 'json' }
import enModelAccounts from './en/model-accounts.json' with { type: 'json' }
import enNetwork from './en/network.json' with { type: 'json' }
import enNotifications from './en/notifications.json' with { type: 'json' }
import enObservationalMemory from './en/observational-memory.json' with { type: 'json' }
import enOperations from './en/operations.json' with { type: 'json' }
import enProjects from './en/projects.json' with { type: 'json' }
import enQueries from './en/queries.json' with { type: 'json' }
import enRuns from './en/runs.json' with { type: 'json' }
import enStatus from './en/status.json' with { type: 'json' }
import enTreatment from './en/treatment.json' with { type: 'json' }
import ptAccess from './pt-BR/access.json' with { type: 'json' }
import ptApps from './pt-BR/apps.json' with { type: 'json' }
import ptCommon from './pt-BR/common.json' with { type: 'json' }
import ptConnectors from './pt-BR/connectors.json' with { type: 'json' }
import ptCopies from './pt-BR/copies.json' with { type: 'json' }
import ptData from './pt-BR/data.json' with { type: 'json' }
import ptFailures from './pt-BR/failures.json' with { type: 'json' }
import ptIdentity from './pt-BR/identity.json' with { type: 'json' }
import ptLab from './pt-BR/lab.json' with { type: 'json' }
import ptModelAccounts from './pt-BR/model-accounts.json' with { type: 'json' }
import ptNetwork from './pt-BR/network.json' with { type: 'json' }
import ptNotifications from './pt-BR/notifications.json' with { type: 'json' }
import ptObservationalMemory from './pt-BR/observational-memory.json' with { type: 'json' }
import ptOperations from './pt-BR/operations.json' with { type: 'json' }
import ptProjects from './pt-BR/projects.json' with { type: 'json' }
import ptQueries from './pt-BR/queries.json' with { type: 'json' }
import ptRuns from './pt-BR/runs.json' with { type: 'json' }
import ptStatus from './pt-BR/status.json' with { type: 'json' }
import ptTreatment from './pt-BR/treatment.json' with { type: 'json' }

export const resources = {
  en: {
    data: enData,
    treatment: enTreatment,
    copies: enCopies,
    access: enAccess,
    connectors: enConnectors,
    apps: enApps,
    common: enCommon,
    queries: enQueries,
    failures: enFailures,
    identity: enIdentity,
    lab: enLab,
    'model-accounts': enModelAccounts,
    network: enNetwork,
    notifications: enNotifications,
    'observational-memory': enObservationalMemory,
    operations: enOperations,
    projects: enProjects,
    status: enStatus,
    runs: enRuns,
  },
  'pt-BR': {
    data: ptData,
    treatment: ptTreatment,
    copies: ptCopies,
    access: ptAccess,
    connectors: ptConnectors,
    apps: ptApps,
    common: ptCommon,
    queries: ptQueries,
    failures: ptFailures,
    identity: ptIdentity,
    lab: ptLab,
    'model-accounts': ptModelAccounts,
    network: ptNetwork,
    notifications: ptNotifications,
    'observational-memory': ptObservationalMemory,
    operations: ptOperations,
    projects: ptProjects,
    status: ptStatus,
    runs: ptRuns,
  },
} as const
