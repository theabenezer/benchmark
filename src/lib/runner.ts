import type { CaseResult, ModelConfig, TestCase } from '../types'
import type { BenchmarkFramework } from './frameworks/types'
import { chatComplete } from './providers'
import { judgeCase } from './judge'

export type ScoringMode = 'llm' | 'deterministic' | 'both'

export interface RunEvent {
  type: 'case-start' | 'case-result' | 'done' | 'cancelled'
  result?: CaseResult
}

export interface RunArgs {
  cases: TestCase[]
  models: ModelConfig[]
  judge: ModelConfig
  framework: BenchmarkFramework
  signal: AbortSignal
  onEvent: (e: RunEvent) => void
  /** Max concurrent (case × model) jobs in flight. */
  concurrency?: number
  /** Scoring mode: LLM judge, deterministic, or both. */
  scoringMode?: ScoringMode
}

export function resultKey(modelId: string, caseId: string): string {
  return `${modelId}::${caseId}`
}

function baseResult(tc: TestCase, m: ModelConfig, status: CaseResult['status']): CaseResult {
  return {
    key: resultKey(m.id, tc.id),
    caseId: tc.id,
    modelId: m.id,
    modelLabel: m.label,
    status,
  }
}

async function runOne(
  tc: TestCase,
  m: ModelConfig,
  judge: ModelConfig,
  framework: BenchmarkFramework,
  signal: AbortSignal,
  scoringMode: ScoringMode = 'llm',
): Promise<CaseResult> {
  const r = baseResult(tc, m, 'succeeded')
  try {
    const { text, latencyMs } = await chatComplete(m, [{ role: 'user', content: tc.prompt }], { signal })
    r.output = text
    r.latencyMs = latencyMs

    // Branch based on scoring mode
    if (scoringMode === 'deterministic') {
      // Deterministic scoring only
      if (framework.scoreDeterministic) {
        const breakdown = framework.scoreDeterministic(tc, text)
        r.score = breakdown.total
        r.pass = breakdown.pass
        r.scorer = 'deterministic'
        r.breakdown = {
          localization: breakdown.localization,
          propagation: breakdown.propagation,
          remediation: breakdown.remediation,
        }
        r.rationale = `Deterministic: ${breakdown.details.rootCauseCorrect ? 'root cause correct' : 'root cause incorrect'}, ${breakdown.details.matchedEntities.length}/${breakdown.details.matchedEntities.length + breakdown.details.missedEntities.length} entities matched, ${breakdown.details.matchedEdges}/${breakdown.details.referenceEdges} edges matched`
      } else {
        // Framework doesn't support deterministic scoring, fall back to LLM
        const verdict = await judgeCase(judge, framework, tc, text, signal)
        r.score = verdict.score
        r.pass = verdict.pass
        r.rationale = verdict.rationale + ' (deterministic scorer not available, used LLM judge)'
        r.scorer = 'llm'
      }
    } else if (scoringMode === 'both') {
      // Both deterministic and LLM judge
      if (framework.scoreDeterministic) {
        const breakdown = framework.scoreDeterministic(tc, text)
        r.score = breakdown.total
        r.pass = breakdown.pass
        r.scorer = 'deterministic'
        r.breakdown = {
          localization: breakdown.localization,
          propagation: breakdown.propagation,
          remediation: breakdown.remediation,
        }
        r.rationale = `Deterministic: ${breakdown.details.rootCauseCorrect ? 'root cause correct' : 'root cause incorrect'}, ${breakdown.details.matchedEntities.length}/${breakdown.details.matchedEntities.length + breakdown.details.missedEntities.length} entities matched, ${breakdown.details.matchedEdges}/${breakdown.details.referenceEdges} edges matched`
        
        // Also get LLM judge score
        const verdict = await judgeCase(judge, framework, tc, text, signal)
        r.judgeScore = verdict.score
        r.rationale += ` | LLM judge: ${verdict.score}/100 - ${verdict.rationale}`
      } else {
        // Framework doesn't support deterministic, just use LLM
        const verdict = await judgeCase(judge, framework, tc, text, signal)
        r.score = verdict.score
        r.pass = verdict.pass
        r.rationale = verdict.rationale
        r.scorer = 'llm'
      }
    } else {
      // Default: LLM judge only
      const verdict = await judgeCase(judge, framework, tc, text, signal)
      r.score = verdict.score
      r.pass = verdict.pass
      r.rationale = verdict.rationale
      r.scorer = 'llm'
    }

    r.status = 'succeeded'
  } catch (e: any) {
    r.status = 'failed'
    r.error = e?.message ? String(e.message) : String(e)
  }
  return r
}

/** Run every (case × model) pair through the model then the judge, with a small
 *  concurrency pool, emitting progress events as each job starts and finishes. */
export async function runBenchmark(args: RunArgs): Promise<void> {
  const { cases, models, judge, framework, signal, onEvent, scoringMode = 'llm' } = args
  const concurrency = Math.max(1, args.concurrency ?? 4)

  const jobs: Array<{ tc: TestCase; m: ModelConfig }> = []
  for (const tc of cases) for (const m of models) jobs.push({ tc, m })

  let idx = 0
  async function worker(): Promise<void> {
    while (!signal.aborted) {
      const i = idx++
      if (i >= jobs.length) return
      const { tc, m } = jobs[i]
      onEvent({ type: 'case-start', result: baseResult(tc, m, 'running') })
      const r = await runOne(tc, m, judge, framework, signal, scoringMode)
      if (signal.aborted) return
      onEvent({ type: 'case-result', result: r })
    }
  }

  const pool = Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker())
  await Promise.all(pool)
  onEvent({ type: signal.aborted ? 'cancelled' : 'done' })
}
