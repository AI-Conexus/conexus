import {
  assignModelAccount,
  changeModelAccount,
  clearMyModelDefault,
  completeModelAccountSignIn,
  connectModelAccount,
  getAccountKinds,
  listModelAccounts,
  listModelProviders,
  orderModelAccounts,
  pollModelAccountSignIn,
  removeModelAccount,
  setAccountKinds,
  setDefaultModel,
  setModelFallback,
  setMyModelDefault,
  startModelAccountSignIn,
} from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { answering } from '../../../infra/edit/edit.ts'
import { answer, serve } from '../../../infra/http/http.ts'
import type { Deps } from './accounts.ts'
import { readKinds, setKinds } from './kinds.ts'
import { registerObservationalMemoryModelRoutes } from './observational-memory-settings.ts'
import { listKeyProviders } from './providers.ts'
import { pollSignIn } from './sign-in-poll.ts'
import type { SignInDeps } from './sign-ins.ts'
import { completeSignIn, startSignIn } from './sign-ins.ts'
import type { ModelAccountStore } from './store.ts'

const PROVIDERS = { providers: listKeyProviders() }

export function registerModelAccountRoutes(
  app: FastifyInstance,
  deps: Deps & SignInDeps & { store: ModelAccountStore },
): void {
  const { store } = deps

  serve(app, listModelProviders, () => answer(PROVIDERS))
  registerObservationalMemoryModelRoutes(app, deps)

  serve(app, listModelAccounts, async ({ person, params }) =>
    answer(await store.list({ person, ...params })),
  )

  serve(app, connectModelAccount, async ({ person, params, body, attemptKey, log }) => {
    const made = await store.connect({ person, ...params, ...body, attemptKey })
    if (made.created) {
      const { id, provider, owner } = made.account
      log.info(
        { by: person.id, companyId: params.companyId, accountId: id, provider, owner },
        'MODEL_ACCOUNT_LINKED',
      )
    }
    return answer({ account: made.account })
  })

  serve(app, changeModelAccount, async ({ person, params, edit, log }) => {
    const changed = await store.change({ person, ...params }, edit)
    log.info(
      {
        by: person.id,
        companyId: params.companyId,
        accountId: params.accountId,
        state: changed.answer.account.state,
      },
      'MODEL_ACCOUNT_CHANGED',
    )
    return answering(changed, answer)
  })

  serve(app, assignModelAccount, async ({ person, params, edit, log }) => {
    const given = await store.assign({ person, ...params }, edit)
    const fields = {
      by: person.id,
      companyId: params.companyId,
      accountId: params.accountId,
      assignees: given.answer.account.assignees.length,
    }
    log.info(fields, 'MODEL_ACCOUNT_CHANGED')
    return answering(given, answer)
  })

  serve(app, setModelFallback, async ({ person, params, edit, log }) => {
    const set = await store.setFallback({ person, ...params }, edit)
    log.info(
      {
        by: person.id,
        companyId: params.companyId,
        enabled: set.answer.enabled,
        models: set.answer.chain.length,
      },
      'MODEL_FALLBACK_SET',
    )
    return answering(set, answer)
  })

  registerQueueRoutes(app, deps)
  registerDefaultRoutes(app, deps)
  registerSignInRoutes(app, deps)
}

/** The order of a provider's queue, the removal of an account and the kinds the operator turns on. */
function registerQueueRoutes(
  app: FastifyInstance,
  deps: Deps & { store: ModelAccountStore },
): void {
  const { store } = deps

  serve(app, orderModelAccounts, async ({ person, params, edit, log }) => {
    const ordered = await store.order({ person, ...params }, edit)
    const { companyId, owner, provider } = params
    log.info(
      { by: person.id, companyId, owner, provider, accounts: ordered.answer.accounts.length },
      'MODEL_ACCOUNTS_ORDERED',
    )
    return answering(ordered, answer)
  })

  serve(app, removeModelAccount, async ({ person, params, log }) => {
    const { removed } = await store.remove({ person, ...params })
    if (removed !== undefined) {
      log.info(
        {
          by: person.id,
          companyId: params.companyId,
          accountId: params.accountId,
          provider: removed.provider,
        },
        'MODEL_ACCOUNT_REMOVED',
      )
    }
    return answer(undefined)
  })

  serve(app, getAccountKinds, async ({ person, params }) =>
    answer(await readKinds(deps, { person, ...params })),
  )

  serve(app, setAccountKinds, async ({ person, params, edit, log }) => {
    const set = await setKinds(deps, { person, ...params }, edit)
    log.info(
      {
        by: person.id,
        companyId: params.companyId,
        personId: person.id,
        kinds: set.answer.kinds.join(','),
      },
      'ACCOUNT_KINDS_SET',
    )
    return answering(set, answer)
  })
}

/** The company's default model and the person's own, each at a level (card 12.3). */
function registerDefaultRoutes(app: FastifyInstance, deps: Deps & { store: ModelAccountStore }) {
  const { store } = deps

  serve(app, setDefaultModel, async ({ person, params, body, log }) => {
    const set = await store.setDefault({ person, ...params, ...body })
    log.info(
      { by: person.id, companyId: params.companyId, scope: 'company' },
      'MODEL_ACCOUNT_CHANGED',
    )
    return answer(set)
  })

  serve(app, setMyModelDefault, async ({ person, params, body, log }) => {
    const set = await store.setMine({ person, ...params, ...body })
    log.info({ by: person.id, companyId: params.companyId, scope: 'mine' }, 'MODEL_ACCOUNT_CHANGED')
    return answer(set)
  })

  serve(app, clearMyModelDefault, async ({ person, params, log }) => {
    await store.clearMine({ person, ...params })
    log.info({ by: person.id, companyId: params.companyId, scope: 'mine' }, 'MODEL_ACCOUNT_CHANGED')
    return answer(undefined)
  })
}

function registerSignInRoutes(app: FastifyInstance, deps: Deps & SignInDeps) {
  serve(app, startModelAccountSignIn, async ({ person, params, body, log }) => {
    const started = await startSignIn(deps, { person, ...params, ...body })
    log.info(
      {
        by: person.id,
        companyId: params.companyId,
        signInId: started.signInId,
        kind: body.kind,
        owner: body.owner,
      },
      'MODEL_ACCOUNT_SIGN_IN_STARTED',
    )
    return answer(started)
  })

  serve(app, completeModelAccountSignIn, async ({ person, params, body, log }) => {
    const linked = await completeSignIn(deps, { person, ...params, code: body.code })
    const { id, provider, owner, kind } = linked.account
    log.info(
      { by: person.id, companyId: params.companyId, accountId: id, provider, owner, kind },
      'MODEL_ACCOUNT_LINKED',
    )
    return answer(linked)
  })

  serve(app, pollModelAccountSignIn, async ({ person, params, log }) => {
    const polled = await pollSignIn(deps, { person, ...params })
    if (polled.status === 'linked') {
      const { id, provider, owner, kind } = polled.account
      log.info(
        { by: person.id, companyId: params.companyId, accountId: id, provider, owner, kind },
        'MODEL_ACCOUNT_SIGN_IN_LINKED',
      )
    }
    return answer(polled)
  })
}
