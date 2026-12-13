// The Google refusal of parallel calls, as its page documents it (handle-errors). Only the tests read it.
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
]
