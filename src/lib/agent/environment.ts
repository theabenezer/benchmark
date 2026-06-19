import type { TestCase } from '../../types'
import type { ToolDef } from '../providers'

/** The environment handed to the agent loop. `call` NEVER throws — failures come back as observation text. */
export interface AgentEnvironment {
  tools: ToolDef[]                                       // OpenAI function schemas; STABLE order
  call(name: string, args: unknown): Promise<string>    // dispatch one tool call -> observation string
}

/** Signature of a per-framework environment factory (the shape of BenchmarkFramework.makeEnvironment). */
export type EnvironmentFactory = (testCase: TestCase) => AgentEnvironment

// Deterministic-synthesis helper. FNV-1a. The ONLY entropy source allowed in this layer.
export function hash32(s: string): number {
  let hash = 2166136261
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

export const BASE_EPOCH = 1_700_000_000_000   // fixed; never use Date.now()
export const STEP = 15_000                      // ms between synthetic samples

// Made with Bob
