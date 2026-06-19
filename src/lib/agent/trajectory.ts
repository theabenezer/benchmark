export type TrajectoryStepRole = 'assistant' | 'tool'

export interface TrajectoryStep {
  index: number               // 0-based step number, monotonic across the whole trajectory
  role: TrajectoryStepRole
  toolName?: string           // set on a tool call step
  args?: unknown              // parsed JSON arguments the assistant passed
  observation?: string        // the offline environment's returned observation string
  assistantContent?: string | null  // assistant text for assistant steps
  error?: string              // present if the tool call / arg-parse failed
  tokens?: number             // best-effort from raw.usage; undefined if absent; never an input to scoring
}

export interface AgentMetrics {
  stepsUsed: number           // assistant model round-trips consumed (1 per chatRaw call); capped by maxSteps
  toolCalls: number           // total tool invocations across all steps (may exceed stepsUsed)
  distinctToolsUsed: number   // size of the set of unique toolName values
  budgetExceeded: boolean     // true if the loop hit the budget before a tool-call-free answer
  invalidToolCalls: number    // count of arg-parse / unknown-tool / validation failures
  totalLatencyMs: number      // sum of chatRaw latencyMs across the loop
}

export interface ITBenchAgentMetrics {
  stepsToFirstToolCall: number | null  // index of first tool step, or null
  stepsToRootCause: number | null      // first assistant step whose content references a ground-truth root-cause id; null if never
  redundantToolCalls: number           // tool calls with an identical (toolName, JSON.stringify(args)) repeated
  budgetExceeded: boolean              // carried from AgentMetrics
  reachedAnswer: boolean               // finalText parsed into a usable diagnosis before the budget was exceeded
}

export interface Trajectory {
  steps: TrajectoryStep[]
  metrics: AgentMetrics
  finalText: string           // final assistant content -> feeds existing scorers as modelOutput
  itbenchAgent?: ITBenchAgentMetrics  // optional, populated post-hoc by us (STEP 5b)
}

// Made with Bob
