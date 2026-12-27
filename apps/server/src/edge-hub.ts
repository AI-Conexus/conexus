import type { FastifyInstance } from 'fastify'
import type { Config } from './infra/config/config.ts'
import { createEdgeServer } from './infra/http/edge-server.ts'
import type { Apps } from './modules/apps/index.ts'
import type { Connectors } from './modules/connectors/index.ts'

/** The listener on `HUB_EDGE_PORT`: the apps' dispatcher's calls and nothing else (security S48). */
export async function createEdgeHub(
  config: Config,
  deps: { apps: Apps; connectors: Connectors },
): Promise<FastifyInstance> {
  const edge = await createEdgeServer(config)
  deps.apps.edgeRoutes(edge)
  deps.connectors.edgeRoutes(edge)
  await edge.ready()
  return edge
}
