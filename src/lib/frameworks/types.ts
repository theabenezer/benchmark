import type { ChatMessage, TestCase } from '../../types'
import type { ScoreBreakdown } from '../scoring/deterministic'

/** A benchmark framework knows how to turn an uploaded snapshot into test cases
 *  and how to ask the judge to score a model's answer. */
export interface BenchmarkFramework {
  id: string
  name: string
  description: string
  /** Score at/above which a case counts as a pass (0-100). */
  passThreshold: number
  /** Parse a raw uploaded snapshot (already JSON-parsed) into test cases. */
  parseSnapshot(raw: unknown, fileName: string): TestCase[]
  /** Build the LLM-as-judge messages for one (case, candidate output) pair. */
  buildJudgeMessages(testCase: TestCase, modelOutput: string): ChatMessage[]
  /** Optional: compute a deterministic score without calling an LLM judge. */
  scoreDeterministic?(testCase: TestCase, modelOutput: string): ScoreBreakdown
}

/** Declarative description of a custom framework. Users can upload one of these
 *  as JSON — no code execution, just field mapping + judge instructions. */
export interface FrameworkManifest {
  id: string
  name: string
  description?: string
  passThreshold?: number
  /** Which fields in each snapshot row map to which TestCase field. */
  fields?: {
    id?: string
    prompt?: string
    reference?: string
    rubric?: string
  }
  /** Override the judge's system prompt for domain-specific scoring. */
  judgeSystemPrompt?: string
}
