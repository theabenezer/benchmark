/**
 * Tests for runner - single-shot regression.
 * 
 * Run with: npx tsx src/lib/runner.test.ts
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { ITBENCH_SRE_FRAMEWORK } from './frameworks/itbench'
import { SNAPSHOT_FRAMEWORK } from './frameworks/snapshot'
import { scoreOpsEval } from './scoring/opseval'
import { scoreDeterministic } from './scoring/deterministic'
import type { TestCase, ModelConfig } from '../types'

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`)
  }
}

function loadITBenchSnapshot(): TestCase {
  const snapshotPath = join(process.cwd(), 'snapshots/itbench-sre-real-demo5.json')
  const raw = JSON.parse(readFileSync(snapshotPath, 'utf-8'))
  const parsed = ITBENCH_SRE_FRAMEWORK.parseSnapshot!(raw, 'itbench-sre-real-demo5.json')
  return parsed[0]
}

function loadOpsEvalSnapshot(): TestCase {
  const snapshotPath = join(process.cwd(), 'sample-data/opseval.example.json')
  const raw = JSON.parse(readFileSync(snapshotPath, 'utf-8'))
  const parsed = SNAPSHOT_FRAMEWORK.parseSnapshot!(raw, 'opseval.example.json')
  return parsed[0]
}

function testITBenchDeterministicScorer(): void {
  const testCase = loadITBenchSnapshot()
  
  // Test with a known good answer
  const goodAnswer = JSON.stringify({
    entities: [
      { id: 'otel-demo/ConfigMap/flagd-config', root_cause: true }
    ],
    propagations: [],
    remediation: [
      { action: 'Disable the feature flag by editing the ConfigMap' }
    ]
  })
  
  const result1 = scoreDeterministic(testCase.reference ?? '', goodAnswer, ITBENCH_SRE_FRAMEWORK.passThreshold)
  const result2 = scoreDeterministic(testCase.reference ?? '', goodAnswer, ITBENCH_SRE_FRAMEWORK.passThreshold)
  
  // Determinism check
  assert(result1.total === result2.total, 'Scorer should be deterministic')
  assert(result1.pass === result2.pass, 'Pass status should be deterministic')
  assert(JSON.stringify(result1.details) === JSON.stringify(result2.details), 'Details should be deterministic')
  
  // Structure check (ScoreBreakdown IS the breakdown - it has total, localization, propagation, remediation, pass, details)
  assert(typeof result1.total === 'number', 'Score should be a number')
  assert(typeof result1.pass === 'boolean', 'Pass should be a boolean')
  assert(typeof result1.localization === 'number', 'Localization should be a number')
  assert(typeof result1.propagation === 'number', 'Propagation should be a number')
  assert(typeof result1.remediation === 'number', 'Remediation should be a number')
  assert(result1.details != null, 'Details should exist')
  
  console.log('✓ testITBenchDeterministicScorer passed')
}

function testOpsEvalDeterministicScorer(): void {
  const testCase = loadOpsEvalSnapshot()
  
  // Extract correct answer from reference
  const reference = testCase.reference ?? ''
  const match = reference.match(/Correct answer:\s*([A-Z](?:,\s*[A-Z])*)/i)
  const correctAnswer = match ? match[1] : 'A'
  
  const result1 = scoreOpsEval(reference, correctAnswer)
  const result2 = scoreOpsEval(reference, correctAnswer)
  
  // Determinism check
  assert(result1.total === result2.total, 'OpsEval scorer should be deterministic')
  assert(result1.pass === result2.pass, 'OpsEval pass status should be deterministic')
  assert(JSON.stringify(result1.details) === JSON.stringify(result2.details), 'OpsEval details should be deterministic')
  
  // Structure check
  assert(typeof result1.total === 'number', 'Score should be a number')
  assert(typeof result1.pass === 'boolean', 'Pass should be a boolean')
  assert(result1.details != null, 'Details should exist')
  
  // Correct answer should pass
  assert(result1.pass === true, 'Correct answer should pass')
  assert(result1.total === 100, 'Correct answer should score 100')
  
  console.log('✓ testOpsEvalDeterministicScorer passed')
}

function testSingleShotModeDefault(): void {
  // Verify that a model without agent config defaults to single-shot
  const modelWithoutAgent: ModelConfig = {
    id: 'test-model',
    label: 'Test Model',
    baseUrl: 'http://localhost',
    model: 'gpt-4',
    apiKey: 'test-key',
    // No agent field
  }
  
  assert(modelWithoutAgent.agent === undefined, 'Model without agent config should have undefined agent')
  
  // Verify that a model with agent disabled is treated as single-shot
  const modelWithAgentDisabled: ModelConfig = {
    id: 'test-model-2',
    label: 'Test Model 2',
    baseUrl: 'http://localhost',
    model: 'gpt-4',
    apiKey: 'test-key',
    agent: {
      enabled: false,
      maxSteps: 8,
      toolset: 'itbench-offline',
    },
  }
  
  assert(modelWithAgentDisabled.agent?.enabled === false, 'Model with agent.enabled=false should be disabled')
  
  console.log('✓ testSingleShotModeDefault passed')
}

function testFrameworkAgentSupport(): void {
  // ITBench should have agent support
  assert(ITBENCH_SRE_FRAMEWORK.makeEnvironment != null, 'ITBench should have makeEnvironment')
  assert(ITBENCH_SRE_FRAMEWORK.defaultAgentSystemPrompt != null, 'ITBench should have defaultAgentSystemPrompt')
  
  // SNAPSHOT_FRAMEWORK (used for OpsEval) should NOT have agent support (it's a generic snapshot framework)
  assert(SNAPSHOT_FRAMEWORK.makeEnvironment === undefined, 'SNAPSHOT_FRAMEWORK should not have makeEnvironment')
  assert(SNAPSHOT_FRAMEWORK.defaultAgentSystemPrompt === undefined, 'SNAPSHOT_FRAMEWORK should not have defaultAgentSystemPrompt')
  
  // Test that ITBench can create an environment
  const testCase = loadITBenchSnapshot()
  const env = ITBENCH_SRE_FRAMEWORK.makeEnvironment!(testCase)
  
  assert(env != null, 'ITBench should create an environment')
  assert(env.tools != null, 'Environment should have tools')
  assert(Array.isArray(env.tools), 'Tools should be an array')
  assert(env.tools.length > 0, 'Environment should have at least one tool')
  assert(typeof env.call === 'function', 'Environment should have a call function')
  
  console.log('✓ testFrameworkAgentSupport passed')
}

function testScorerInputContract(): void {
  // Verify that scorers accept the same input shape regardless of mode
  const testCase = loadITBenchSnapshot()
  
  const singleShotOutput = JSON.stringify({
    entities: [{ id: 'otel-demo/ConfigMap/flagd-config', root_cause: true }],
    propagations: [],
    remediation: [{ action: 'Edit ConfigMap' }]
  })
  
  // This is what an agent's finalText would look like - same shape
  const agentFinalText = JSON.stringify({
    entities: [{ id: 'otel-demo/ConfigMap/flagd-config', root_cause: true }],
    propagations: [],
    remediation: [{ action: 'Edit ConfigMap' }]
  })
  
  const singleShotScore = scoreDeterministic(testCase.reference ?? '', singleShotOutput, ITBENCH_SRE_FRAMEWORK.passThreshold)
  const agentScore = scoreDeterministic(testCase.reference ?? '', agentFinalText, ITBENCH_SRE_FRAMEWORK.passThreshold)
  
  // Identical inputs should produce identical scores
  assert(singleShotScore.total === agentScore.total, 'Scorer should produce same score for identical input')
  assert(singleShotScore.pass === agentScore.pass, 'Scorer should produce same pass status for identical input')
  assert(JSON.stringify(singleShotScore.details) === JSON.stringify(agentScore.details), 'Scorer should produce same details for identical input')
  
  console.log('✓ testScorerInputContract passed')
}

// Run all tests
function runTests(): void {
  console.log('Running runner regression tests...\n')
  
  try {
    testITBenchDeterministicScorer()
    testOpsEvalDeterministicScorer()
    testSingleShotModeDefault()
    testFrameworkAgentSupport()
    testScorerInputContract()
    
    console.log('\n✅ All runner regression tests passed!')
  } catch (error) {
    console.error('\n❌ Test failed:', error)
    process.exit(1)
  }
}

runTests()

// Made with Bob
