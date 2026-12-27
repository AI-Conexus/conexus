// One id for a request (decision 0097): the trace id of its span is the id in its log lines, in the
// error the person reads and on the round it opens.
import type { FastifyInstance } from 'fastify'
import { currentTraceId, newTraceId, noteRoute } from './trace.ts'

/** Fastify's `genReqId`: the trace's id, or one of the same shape where no span covers the request. */
export function requestId(): string {
  return currentTraceId() ?? newTraceId()
}

/** The route's pattern names the request's span; the path itself may hold an id or a token. */
export function nameRequestSpans(app: FastifyInstance): FastifyInstance {
  return app.addHook('onRequest', (request, _reply, done) => {
    noteRoute(request.routeOptions.url)
    done()
  })
}
