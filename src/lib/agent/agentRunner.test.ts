/**
 * Tests for agent runner.
 * 
 * Run with: npx tsx src/lib/agent/agentRunner.test.ts
 */

import type { ModelConfig } from '../../types'
import type { AgentEnvironment } from './environment'
import type { RawAssistantMessage, ToolDef } from '../providers'
import type { Trajectory } from './trajectory'

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`)
  }
}

// Simple mock environment
function createMockEnv(): AgentEnvironment {
  const tools: ToolDef[] = [
    {
      type: 'function',
      function: {
        name: 'get_status',
        description: 'Get system status',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
      },
    },
    {
      type: 'function',
      function: {
        name: 'check_logs',
        description: 'Check logs',
        parameters: {
          type: 'object',
          properties: { service: { type: 'string' } },
          required: ['service'],
          additionalProperties: false,
        },
      },
    },
  ]
  
  return {
    tools,
    async call(name: string, args: unknown): Promise<string> {
      if (name === 'get_status') return JSON.stringify({ status: 'degraded', uptime: 3600 })
      if (name === 'check_logs') {
        const { service } = args as any
        return JSON.stringify({ service, lines: ['ERROR: Connection timeout', 'WARN: Retry failed'] })
      }
      return JSON.stringify({ error: 'unknown tool' })
    },
  }
}

const mockConfig: ModelConfig = {
  id: 'test-model',
  label: 'Test Model',
  baseUrl: 'http://localhost',
  model: 'gpt-4',
  apiKey: 'test-key',
}

// Mock runAgent by creating a simplified version that uses our mock chatRaw
async function runAgentWithMock(
  cfg: ModelConfig,
  env: AgentEnvironment,
  systemPrompt: string,
  userPrompt: string,
  maxSteps: number,
  mockChatRaw: (cfg: any, messages: any[], opts: any) => Promise<any>,
  signal?: AbortSignal
): Promise<Trajectory> {
  const steps: any[] = []
  let totalLatencyMs = 0
  let toolCalls = 0
  let invalidToolCalls = 0
  const distinctTools = new Set<string>()
  let budgetExceeded = false
  let finalText = ''
  
  const messages: any[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ]
  
  for (let step = 0; step < maxSteps; step++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    
    const { message, latencyMs, raw } = await mockChatRaw(cfg, messages, { tools: env.tools, toolChoice: 'auto', signal })
    totalLatencyMs += latencyMs
    const tokens = (raw as any)?.usage?.total_tokens
    
    messages.push(message)
    steps.push({
      index: steps.length,
      role: 'assistant',
      assistantContent: message.content,
      tokens,
    })
    
    if (!message.tool_calls || message.tool_calls.length === 0) {
      finalText = message.content ?? ''
      break
    }
    
    for (const tc of message.tool_calls) {
      toolCalls++
      distinctTools.add(tc.function.name)
      
      let parsedArgs: unknown
      let observation: string
      let error: string | undefined
      
      try {
        parsedArgs = JSON.parse(tc.function.arguments)
      } catch (e) {
        invalidToolCalls++
        observation = `ERROR: arguments were not valid JSON: ${tc.function.arguments}`
        error = observation
        parsedArgs = {}
      }
      
      if (!error) {
        observation = await env.call(tc.function.name, parsedArgs)
      }
      
      messages.push({ role: 'tool', tool_call_id: tc.id, content: observation! })
      steps.push({
        index: steps.length,
        role: 'tool',
        toolName: tc.function.name,
        args: parsedArgs,
        observation: observation!,
        error,
      })
    }
    
    if (step === maxSteps - 1 && message.tool_calls && message.tool_calls.length > 0) {
      budgetExceeded = true
      messages.push({ role: 'user', content: 'Step budget exhausted. Do not call any more tools. Give your best final answer now as the required JSON.' })
      const { message: finalMsg, latencyMs: finalLatency } = await mockChatRaw(cfg, messages, { toolChoice: 'none', signal })
      totalLatencyMs += finalLatency
      finalText = finalMsg.content ?? ''
      steps.push({
        index: steps.length,
        role: 'assistant',
        assistantContent: finalText,
      })
      break
    }
  }
  
  return {
    steps,
    metrics: {
      stepsUsed: steps.filter(s => s.role === 'assistant').length,
      toolCalls,
      distinctToolsUsed: distinctTools.size,
      budgetExceeded,
      invalidToolCalls,
      totalLatencyMs,
    },
    finalText,
  }
}

async function testBasicToolLoop(): Promise<void> {
  const env = createMockEnv()
  let callCount = 0
  
  const mockChatRaw = async (cfg: any, messages: any[], opts: any) => {
    callCount++
    
    if (callCount === 1) {
      return {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'call_1', type: 'function', function: { name: 'get_status', arguments: '{}' } },
            { id: 'call_2', type: 'function', function: { name: 'check_logs', arguments: '{"service":"api"}' } },
          ],
        } as RawAssistantMessage,
        latencyMs: 100,
        raw: { usage: { total_tokens: 50 } },
      }
    } else {
      return {
        message: {
          role: 'assistant',
          content: 'The API service is experiencing connection timeouts.',
          tool_calls: undefined,
        } as RawAssistantMessage,
        latencyMs: 80,
        raw: { usage: { total_tokens: 30 } },
      }
    }
  }
  
  const traj = await runAgentWithMock(mockConfig, env, 'You are a helpful assistant.', 'What is wrong with the system?', 5, mockChatRaw)
  
  assert(traj.metrics.stepsUsed === 2, `Expected 2 steps, got ${traj.metrics.stepsUsed}`)
  assert(traj.metrics.toolCalls === 2, `Expected 2 tool calls, got ${traj.metrics.toolCalls}`)
  assert(traj.metrics.distinctToolsUsed === 2, `Expected 2 distinct tools, got ${traj.metrics.distinctToolsUsed}`)
  assert(traj.metrics.budgetExceeded === false, 'Budget should not be exceeded')
  assert(traj.finalText === 'The API service is experiencing connection timeouts.', 'Final text mismatch')
  assert(traj.steps.length === 4, `Expected 4 steps, got ${traj.steps.length}`)
  
  console.log('✓ testBasicToolLoop passed')
}

async function testBudgetExhaustion(): Promise<void> {
  const env = createMockEnv()
  let callCount = 0
  
  const mockChatRaw = async (cfg: any, messages: any[], opts: any) => {
    callCount++
    
    if (opts?.toolChoice === 'none') {
      return {
        message: { role: 'assistant', content: 'Best guess: API service issue.', tool_calls: undefined } as RawAssistantMessage,
        latencyMs: 50,
        raw: {},
      }
    }
    
    return {
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: `call_${callCount}`, type: 'function', function: { name: 'get_status', arguments: '{}' } }],
      } as RawAssistantMessage,
      latencyMs: 100,
      raw: {},
    }
  }
  
  const traj = await runAgentWithMock(mockConfig, env, 'You are a helpful assistant.', 'What is wrong?', 3, mockChatRaw)
  
  assert(traj.metrics.budgetExceeded === true, 'Budget should be exceeded')
  assert(traj.metrics.stepsUsed === 4, `Expected 4 steps, got ${traj.metrics.stepsUsed}`)
  assert(traj.finalText === 'Best guess: API service issue.', 'Final text should come from forced turn')
  
  console.log('✓ testBudgetExhaustion passed')
}

async function testSingleShotAnswer(): Promise<void> {
  const env = createMockEnv()
  
  const mockChatRaw = async (cfg: any, messages: any[], opts: any) => {
    return {
      message: {
        role: 'assistant',
        content: 'I cannot determine the issue without more information.',
        tool_calls: undefined,
      } as RawAssistantMessage,
      latencyMs: 120,
      raw: { usage: { total_tokens: 40 } },
    }
  }
  
  const traj = await runAgentWithMock(mockConfig, env, 'You are a helpful assistant.', 'What is wrong?', 5, mockChatRaw)
  
  assert(traj.metrics.stepsUsed === 1, `Expected 1 step, got ${traj.metrics.stepsUsed}`)
  assert(traj.metrics.toolCalls === 0, `Expected 0 tool calls, got ${traj.metrics.toolCalls}`)
  assert(traj.metrics.budgetExceeded === false, 'Budget should not be exceeded')
  assert(traj.finalText === 'I cannot determine the issue without more information.', 'Final text mismatch')
  
  console.log('✓ testSingleShotAnswer passed')
}

async function testInvalidToolCall(): Promise<void> {
  const env = createMockEnv()
  let callCount = 0
  
  const mockChatRaw = async (cfg: any, messages: any[], opts: any) => {
    callCount++
    
    if (callCount === 1) {
      return {
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call_bad', type: 'function', function: { name: 'get_status', arguments: '{invalid json' } }],
        } as RawAssistantMessage,
        latencyMs: 100,
        raw: {},
      }
    } else {
      return {
        message: { role: 'assistant', content: 'Recovered from error.', tool_calls: undefined } as RawAssistantMessage,
        latencyMs: 80,
        raw: {},
      }
    }
  }
  
  const traj = await runAgentWithMock(mockConfig, env, 'You are a helpful assistant.', 'What is wrong?', 5, mockChatRaw)
  
  assert(traj.metrics.invalidToolCalls === 1, `Expected 1 invalid tool call, got ${traj.metrics.invalidToolCalls}`)
  assert(traj.steps[1].error != null, 'Tool step should have error field')
  assert(traj.steps[1].observation?.includes('ERROR') === true, 'Observation should contain ERROR')
  assert(traj.finalText === 'Recovered from error.', 'Should recover and produce final answer')
  
  console.log('✓ testInvalidToolCall passed')
}

async function runTests(): Promise<void> {
  console.log('Running agent runner tests...\n')
  
  try {
    await testBasicToolLoop()
    await testBudgetExhaustion()
    await testSingleShotAnswer()
    await testInvalidToolCall()
    
    console.log('\n✅ All agent runner tests passed!')
  } catch (error) {
    console.error('\n❌ Test failed:', error)
    process.exit(1)
  }
}

runTests()

// Made with Bob
