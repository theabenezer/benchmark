import type { Trajectory, ITBenchAgentMetrics } from './trajectory'

export function computeITBenchAgentMetrics(
  traj: Trajectory,
  reference: string | undefined,
): ITBenchAgentMetrics {
  // Parse ground truth root cause entities
  let rootCauseIds: string[] = []
  if (reference) {
    try {
      const ref = JSON.parse(reference)
      rootCauseIds = ref.root_cause_entities || []
      // Normalize IDs (lowercase, trim)
      rootCauseIds = rootCauseIds.map((id: string) => id.toLowerCase().trim())
    } catch {
      // Invalid reference, no root cause IDs
    }
  }
  
  // Find first tool call step
  const firstToolStep = traj.steps.find((s) => s.role === 'tool')
  const stepsToFirstToolCall = firstToolStep ? firstToolStep.index : null
  
  // Find first assistant step that mentions a root cause ID
  let stepsToRootCause: number | null = null
  for (const step of traj.steps) {
    if (step.role === 'assistant' && step.assistantContent) {
      const content = step.assistantContent.toLowerCase()
      for (const rcId of rootCauseIds) {
        if (content.includes(rcId)) {
          stepsToRootCause = step.index
          break
        }
      }
      if (stepsToRootCause !== null) break
    }
  }
  
  // Count redundant tool calls (same toolName + args)
  const seen = new Set<string>()
  let redundantToolCalls = 0
  for (const step of traj.steps) {
    if (step.role === 'tool' && step.toolName) {
      const key = `${step.toolName}::${JSON.stringify(step.args)}`
      if (seen.has(key)) {
        redundantToolCalls++
      } else {
        seen.add(key)
      }
    }
  }
  
  // Check if finalText is a usable diagnosis
  let reachedAnswer = false
  try {
    const parsed = JSON.parse(traj.finalText)
    if (parsed.entities && Array.isArray(parsed.entities) && parsed.entities.length > 0) {
      reachedAnswer = true
    }
  } catch {
    // Not valid JSON or missing entities
  }
  
  return {
    stepsToFirstToolCall,
    stepsToRootCause,
    redundantToolCalls,
    budgetExceeded: traj.metrics.budgetExceeded,
    reachedAnswer,
  }
}

// Made with Bob
