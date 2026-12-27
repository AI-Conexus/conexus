import type { FastifyInstance } from 'fastify'
import type { Config } from '../config/config.ts'
import { installEdgeAccess } from './access.ts'
import { baseServer, installErrorHandling } from './http.ts'

/**
 * The listener on `HUB_EDGE_PORT`, which only the apps' dispatcher reaches through Workers VPC
 * (decision 0041): its `edge` routes and nothing else, no page and no session.
 */
export async function createEdgeServer(config: Config): Promise<FastifyInstance> {
  const app = await baseServer(config)
  installEdgeAccess(app)
  installErrorHandling(app, { built: false })
  return app
}
