import type { CaseResult, ModelConfig, ModelSummary } from '../types'

/** Aggregate per-model stats from the raw case results. */
export function summarize(models: ModelConfig[], results: CaseResult[]): ModelSummary[] {
  return models
    .map((m) => {
      const rs = results.filter(
        (r) => r.modelId === m.id && (r.status === 'succeeded' || r.status === 'failed'),
      )
      const scored = rs.filter((r) => typeof r.score === 'number')
      const avgScore = scored.length
        ? scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length
        : 0
      const passes = rs.filter((r) => r.pass).length
      const passRate = rs.length ? (passes / rs.length) * 100 : 0
      const lat = rs.filter((r) => typeof r.latencyMs === 'number')
      const avgLatencyMs = lat.length
        ? lat.reduce((a, r) => a + (r.latencyMs ?? 0), 0) / lat.length
        : 0
      return { modelId: m.id, modelLabel: m.label, avgScore, passRate, avgLatencyMs, count: rs.length }
    })
    .sort((a, b) => b.avgScore - a.avgScore)
}

/** Per-model summary derived directly from results (no separate model list
 *  needed) — so a loaded/saved run is self-contained. */
export function summarizeResults(results: CaseResult[]): ModelSummary[] {
  const byModel = new Map<string, { label: string; rs: CaseResult[] }>()
  for (const r of results) {
    if (r.status !== 'succeeded' && r.status !== 'failed') continue
    const e = byModel.get(r.modelId) ?? { label: r.modelLabel, rs: [] }
    e.rs.push(r)
    byModel.set(r.modelId, e)
  }
  const out: ModelSummary[] = []
  for (const [modelId, { label, rs }] of byModel) {
    const scored = rs.filter((r) => typeof r.score === 'number')
    const avgScore = scored.length
      ? scored.reduce((a, r) => a + (r.score ?? 0), 0) / scored.length
      : 0
    const passRate = rs.length ? (rs.filter((r) => r.pass).length / rs.length) * 100 : 0
    const lat = rs.filter((r) => typeof r.latencyMs === 'number')
    const avgLatencyMs = lat.length
      ? lat.reduce((a, r) => a + (r.latencyMs ?? 0), 0) / lat.length
      : 0
    
    // Calculate breakdown averages if present
    const withBreakdown = rs.filter((r) => r.breakdown != null)
    const avgLocalization = withBreakdown.length
      ? withBreakdown.reduce((a, r) => a + (r.breakdown?.localization ?? 0), 0) / withBreakdown.length
      : undefined
    const avgPropagation = withBreakdown.length
      ? withBreakdown.reduce((a, r) => a + (r.breakdown?.propagation ?? 0), 0) / withBreakdown.length
      : undefined
    const avgRemediation = withBreakdown.length
      ? withBreakdown.reduce((a, r) => a + (r.breakdown?.remediation ?? 0), 0) / withBreakdown.length
      : undefined
    
    // Calculate agent metrics if present
    const withAgent = rs.filter((r) => r.agentMetrics != null)
    const avgStepsUsed = withAgent.length
      ? withAgent.reduce((a, r) => a + (r.agentMetrics?.stepsUsed ?? 0), 0) / withAgent.length
      : undefined
    const avgToolCalls = withAgent.length
      ? withAgent.reduce((a, r) => a + (r.agentMetrics?.toolCalls ?? 0), 0) / withAgent.length
      : undefined
    const avgDistinctTools = withAgent.length
      ? withAgent.reduce((a, r) => a + (r.agentMetrics?.distinctToolsUsed ?? 0), 0) / withAgent.length
      : undefined
    const budgetExceededRate = withAgent.length
      ? (withAgent.filter((r) => r.agentMetrics?.budgetExceeded).length / withAgent.length) * 100
      : undefined
    const avgAgentLatencyMs = withAgent.length
      ? withAgent.reduce((a, r) => a + (r.agentMetrics?.totalLatencyMs ?? 0), 0) / withAgent.length
      : undefined
    
    out.push({
      modelId,
      modelLabel: label,
      avgScore,
      passRate,
      avgLatencyMs,
      count: rs.length,
      avgLocalization,
      avgPropagation,
      avgRemediation,
      avgStepsUsed,
      avgToolCalls,
      avgDistinctTools,
      budgetExceededRate,
      avgAgentLatencyMs,
    })
  }
  return out.sort((a, b) => b.avgScore - a.avgScore)
}

/** Overall pass rate across all results (0-100). */
export function overallPassRate(results: CaseResult[]): number {
  const done = results.filter((r) => r.status === 'succeeded' || r.status === 'failed')
  if (!done.length) return 0
  return (done.filter((r) => r.pass).length / done.length) * 100
}
