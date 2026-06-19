import type { CaseResult } from '../types'
import { resultKey } from './runner'

/**
 * Illustrative sample results for previewing the dashboard without API keys.
 * Clearly labelled as a demo — this is NOT a real benchmark run.
 * Four example models across 5 ITBench SRE scenarios (one error row included).
 */

type Row = [modelId: string, modelLabel: string, caseNum: number, score: number | null, latency: number, why: string]

const ROWS: Row[] = [
  // Claude Opus 4.8
  ['s-opus', 'Claude Opus 4.8', 1, 82, 2980, 'Correct root cause (flagd-config ConfigMap); propagation chain matched.'],
  ['s-opus', 'Claude Opus 4.8', 2, 48, 3260, 'Right symptom (Pending pods) but blamed the Deployment, not the cordoned node.'],
  ['s-opus', 'Claude Opus 4.8', 3, 79, 3010, 'Traced the deleted Service to frontend 5xx errors correctly.'],
  ['s-opus', 'Claude Opus 4.8', 4, 71, 3180, 'Identified the CPU-throttled container; minor propagation gap.'],
  ['s-opus', 'Claude Opus 4.8', 5, 66, 3170, 'Found the NetworkPolicy block; remediation slightly off.'],
  // GPT-4o
  ['s-gpt', 'GPT-4o', 1, 64, 2310, 'Identified the ConfigMap root cause; missed one propagation hop.'],
  ['s-gpt', 'GPT-4o', 2, 41, 2520, 'Saw the scheduling failure but pointed at the wrong entity.'],
  ['s-gpt', 'GPT-4o', 3, 71, 2390, 'Correct deleted-Service trace and remediation.'],
  ['s-gpt', 'GPT-4o', 4, 58, 2480, 'Right container; remediation was generic.'],
  ['s-gpt', 'GPT-4o', 5, 42, 2500, 'Partial; missed the NetworkPolicy as root cause.'],
  // Mistral Large
  ['s-mistral', 'Mistral Large', 1, 55, 2700, 'ConfigMap identified; propagation graph thin.'],
  ['s-mistral', 'Mistral Large', 2, 39, 2760, 'Wrong root-cause entity.'],
  ['s-mistral', 'Mistral Large', 3, 44, 2680, 'Found frontend errors but not the deleted product-catalog Service.'],
  ['s-mistral', 'Mistral Large', 4, 61, 2700, 'Container resource issue correct.'],
  ['s-mistral', 'Mistral Large', 5, 40, 2710, 'Missed the NetworkPolicy.'],
  // Llama 3.1 70B (one error row)
  ['s-llama', 'Llama 3.1 70B', 1, null, 0, 'Candidate returned non-JSON output.'],
  ['s-llama', 'Llama 3.1 70B', 2, 33, 1850, 'Vague; no concrete root-cause entity.'],
  ['s-llama', 'Llama 3.1 70B', 3, 58, 1920, 'Got the deleted Service right.'],
  ['s-llama', 'Llama 3.1 70B', 4, 36, 1880, 'Listed symptoms only.'],
  ['s-llama', 'Llama 3.1 70B', 5, 52, 1870, 'Found the container issue; weak remediation.'],
]

const PASS_THRESHOLD = 50

export function sampleResults(): CaseResult[] {
  return ROWS.map(([modelId, modelLabel, caseNum, score, latency, why]) => {
    const caseId = `itbench-sre-${caseNum}`
    const base = { key: resultKey(modelId, caseId), caseId, modelId, modelLabel }
    if (score == null) {
      return { ...base, status: 'failed' as const, error: why }
    }
    return {
      ...base,
      status: 'succeeded' as const,
      score,
      pass: score >= PASS_THRESHOLD,
      latencyMs: latency,
      rationale: why,
    }
  })
}
