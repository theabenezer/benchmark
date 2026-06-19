import type { AgentEnvironment } from './environment'
import type { ModelConfig } from '../../types'
import type { Trajectory, TrajectoryStep, AgentMetrics } from './trajectory'
import { chatRaw, type RawMessage } from '../providers'

export async function runAgent(
  cfg: ModelConfig,
  env: AgentEnvironment,
  systemPrompt: string,
  userPrompt: string,
  maxSteps: number,
  signal?: AbortSignal,
): Promise<Trajectory> {
  const steps: TrajectoryStep[] = []
  const messages: RawMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ]
  
  let totalLatencyMs = 0
  let toolCalls = 0
  let invalidToolCalls = 0
  const distinctTools = new Set<string>()
  let finalText = ''
  let budgetExceeded = false
  let stepIndex = 0
  
  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    
    // Call the model
    const { message, latencyMs, raw } = await chatRaw(cfg, messages, {
      tools: env.tools,
      toolChoice: 'auto',
      signal,
    })
    
    totalLatencyMs += latencyMs
    const tokens = (raw as any)?.usage?.total_tokens
    
    // Record assistant step
    steps.push({
      index: stepIndex++,
      role: 'assistant',
      assistantContent: message.content,
      tokens,
    })
    
    // Add message to history
    messages.push(message)
    
    // Check if done (no tool calls)
    if (!message.tool_calls || message.tool_calls.length === 0) {
      finalText = message.content ?? ''
      break
    }
    
    // Process tool calls
    for (const tc of message.tool_calls) {
      toolCalls++
      distinctTools.add(tc.function.name)
      
      let parsedArgs: unknown
      let observation: string
      let error: string | undefined
      
      try {
        parsedArgs = JSON.parse(tc.function.arguments)
      } catch (parseErr) {
        invalidToolCalls++
        parsedArgs = tc.function.arguments
        observation = `ERROR: arguments were not valid JSON: ${tc.function.arguments}`
        error = 'Invalid JSON arguments'
      }
      
      if (!error) {
        observation = await env.call(tc.function.name, parsedArgs)
        if (observation.startsWith('ERROR:')) {
          error = observation
          invalidToolCalls++
        }
      }
      
      // Record tool step
      steps.push({
        index: stepIndex++,
        role: 'tool',
        toolName: tc.function.name,
        args: parsedArgs,
        observation: observation!,
        error,
      })
      
      // Add tool response to messages
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: observation!,
      })
    }
  }
  
  // Budget exhausted - force final answer
  if (messages[messages.length - 1]?.role !== 'assistant' || 
      (messages[messages.length - 1] as any).tool_calls?.length > 0) {
    budgetExceeded = true
    
    messages.push({
      role: 'user',
      content: 'Step budget exhausted. Do not call any more tools. Give your best final answer now as the required JSON.',
    })
    
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    
    const { message, latencyMs, raw } = await chatRaw(cfg, messages, {
      toolChoice: 'none',
      signal,
    })
    
    totalLatencyMs += latencyMs
    const tokens = (raw as any)?.usage?.total_tokens
    
    steps.push({
      index: stepIndex++,
      role: 'assistant',
      assistantContent: message.content,
      tokens,
    })
    
    finalText = message.content ?? ''
  }
  
  const metrics: AgentMetrics = {
    stepsUsed: steps.filter((s) => s.role === 'assistant').length,
    toolCalls,
    distinctToolsUsed: distinctTools.size,
    budgetExceeded,
    invalidToolCalls,
    totalLatencyMs,
  }
  
  return {
    steps,
    metrics,
    finalText,
  }
}

// Made with Bob
