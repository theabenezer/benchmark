export type Role = 'system' | 'user' | 'assistant'

export interface ChatMessage {
  role: Role
  content: string
}

export interface AgentConfig {
  enabled: boolean        // the "Evaluate as agent" toggle on a model row
  maxSteps: number        // NumberInput; min 1; default 8
  toolset: string         // id of the offline toolset, e.g. 'itbench-offline'
  systemPrompt?: string   // prefilled from the framework default; editable
}

/** A single model endpoint to call. Provider-agnostic: any OpenAI-compatible
 *  /chat/completions endpoint works (OpenAI, vLLM, OpenRouter, Groq, watsonx
 *  gateways, etc.). The judge is just another ModelConfig. */
export interface ModelConfig {
  id: string
  label: string
  /** Base URL up to (but not including) /chat/completions, e.g. https://api.openai.com/v1 */
  baseUrl: string
  /** Model id sent in the request body, e.g. gpt-4o-mini */
  model: string
  /** Bearer API key. Kept in memory only; never persisted or logged. */
  apiKey: string
  agent?: AgentConfig
}

/** One benchmark item. Produced by a framework adapter from an uploaded snapshot. */
export interface TestCase {
  id: string
  /** Input sent to each model under test. */
  prompt: string
  /** Expected / gold answer from the snapshot (Mode B). Optional. */
  reference?: string
  /** Optional per-case scoring guidance for the judge. */
  rubric?: string
  /** Original row, kept for display/debugging. */
  metadata?: Record<string, unknown>
}

export type RunPhase = 'idle' | 'running' | 'done' | 'cancelled' | 'error'
export type CaseStatus = 'pending' | 'running' | 'succeeded' | 'failed'

export interface CaseResult {
  key: string // `${modelId}::${caseId}`
  caseId: string
  modelId: string
  modelLabel: string
  status: CaseStatus
  output?: string
  latencyMs?: number
  score?: number // 0-100 from the judge or deterministic scorer
  pass?: boolean
  rationale?: string
  error?: string
  scorer?: 'llm' | 'deterministic' // Which scoring method was used
  breakdown?: { localization: number; propagation: number; remediation: number } // Per-metric breakdown
  judgeScore?: number // Only set in 'both' mode to preserve LLM judge score separately
  trajectory?: import('./lib/agent/trajectory').Trajectory         // present only in agent mode
  agentMetrics?: import('./lib/agent/trajectory').AgentMetrics     // denormalized mirror of trajectory.metrics
  mode?: 'single-shot' | 'agent'  // absent/'single-shot' is the default
}

export interface ModelSummary {
  modelId: string
  modelLabel: string
  avgScore: number
  passRate: number // 0-100
  avgLatencyMs: number
  count: number
  avgLocalization?: number // Average localization score (0-50)
  avgPropagation?: number // Average propagation score (0-30)
  avgRemediation?: number // Average remediation score (0-20)
  avgStepsUsed?: number
  avgToolCalls?: number
  avgDistinctTools?: number
  budgetExceededRate?: number
  avgAgentLatencyMs?: number
}

/** A saved benchmark run, persisted to localStorage. Self-contained: results
 *  carry their own model labels, so no separate model list is needed. */
export interface SavedRun {
  id: string
  name: string
  savedAt: string // ISO
  frameworkName: string
  caseCount: number
  modelCount: number
  passRate: number // 0-100
  results: CaseResult[]
}
