/** Outputs of an agent as Mastra stores them, for the tests that score an answer. */

/** An assistant message that holds one result for each tool call made, as Mastra stores a run's output (testing T24). */
export function toolCalls(...made: { args: Record<string, unknown>; tool?: string }[]) {
  return [
    {
      id: '1',
      role: 'assistant',
      content: {
        format: 2,
        parts: made.map(({ args, tool = 'responder' }, index) => ({
          type: 'tool-invocation',
          toolInvocation: {
            state: 'result',
            toolCallId: String.fromCharCode(97 + index),
            toolName: tool,
            args,
            result: {},
          },
        })),
      },
    },
  ]
}

export function call(args: Record<string, unknown>, tool = 'responder') {
  return toolCalls({ args, tool })
}

/** The output of an agent that only said a line. */
export function text(line: string) {
  return [
    {
      id: '1',
      role: 'assistant',
      content: { format: 2, parts: [{ type: 'text', text: line }], content: line },
    },
  ]
}
