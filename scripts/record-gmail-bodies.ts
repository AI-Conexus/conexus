// Two Google refusals as its pages document them (handle-errors, quota): the 429 of parallel calls
// and the full RESOURCE_EXHAUSTED with its details. Only the tests read them.
export const GOOGLE_BODIES = [
  {
    error: {
      code: 429,
      message: 'Too many concurrent requests for user',
      errors: [
        {
          message: 'Too many concurrent requests for user',
          domain: 'global',
          reason: 'rateLimitExceeded',
        },
      ],
    },
  },
  {
    error: {
      code: 429,
      message:
        "Quota exceeded for quota metric 'Queries' and limit 'Queries per minute per user' of service 'gmail.googleapis.com' for consumer 'project_number:123456789012'.",
      status: 'RESOURCE_EXHAUSTED',
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
          reason: 'RATE_LIMIT_EXCEEDED',
          domain: 'googleapis.com',
          metadata: { quota_limit: 'defaultPerMinutePerUser', service: 'gmail.googleapis.com' },
        },
        {
          '@type': 'type.googleapis.com/google.rpc.Help',
          links: [
            {
              description: 'Request a higher quota limit.',
              url: 'https://cloud.google.com/docs/quotas/help/request_increase',
            },
          ],
        },
      ],
    },
  },
]
