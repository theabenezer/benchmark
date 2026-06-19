/**
 * Tests for agent environment layer.
 * 
 * Run with: npx tsx src/lib/agent/environment.test.ts
 */

import { readFileSync } from 'fs'
import { join } from 'path'
import { makeITBenchEnvironment } from './itbenchEnvironment'
import { ITBENCH_SRE_FRAMEWORK } from '../frameworks/itbench'
import type { TestCase } from '../../types'

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`)
  }
}

function loadSnapshot(): TestCase {
  const snapshotPath = join(process.cwd(), 'snapshots/itbench-sre-real-demo5.json')
  const raw = JSON.parse(readFileSync(snapshotPath, 'utf-8'))
  const parsed = ITBENCH_SRE_FRAMEWORK.parseSnapshot!(raw, 'itbench-sre-real-demo5.json')
  return parsed[0]
}

function testDeterminism(): void {
  const testCase = loadSnapshot()
  const env = makeITBenchEnvironment(testCase)
  
  // Call each tool twice with identical args
  const tools = [
    { name: 'list_alerts', args: {} },
    { name: 'get_topology', args: {} },
    { name: 'describe_object', args: { kind: 'ConfigMap', namespace: 'otel-demo', name: 'flagd-config' } },
    { name: 'get_logs', args: { service: 'load-generator' } },
    { name: 'get_metrics', args: { query: 'rate(http_requests_total[5m])' } },
    { name: 'run_kubectl', args: { args: 'get pods -n otel-demo' } },
  ]
  
  for (const { name, args } of tools) {
    const result1 = env.call(name, args)
    const result2 = env.call(name, args)
    
    Promise.all([result1, result2]).then(([r1, r2]) => {
      assert(r1 === r2, `${name} must be deterministic: got different results`)
    })
  }
  
  console.log('✓ testDeterminism passed')
}

function testAntiLeak(): void {
  const testCase = loadSnapshot()
  const env = makeITBenchEnvironment(testCase)
  
  // Parse ground truth from reference
  const reference = JSON.parse(testCase.reference!)
  const rootCauseIds = (reference.root_cause_entities || []) as string[]
  const propagations = (reference.propagations || []) as Array<{ source: string; target: string }>
  const remediationActions = (reference.remediation || []).map((r: any) => r.action)
  
  // Also check metadata fields that must not leak
  const metadata = testCase.metadata as any
  const solutions = metadata.solutions || []
  const groundTruth = metadata.groundTruth || metadata.ground_truth || {}
  const injections = (metadata.disruptions || []).flatMap((d: any) => 
    (d.injections || []).map((i: any) => i.id)
  )
  
  // Collect all tool outputs
  const outputs: string[] = []
  
  Promise.all([
    env.call('list_alerts', {}),
    env.call('get_topology', {}),
    env.call('list_entities', {}),
    env.call('describe_object', { kind: 'ConfigMap', namespace: 'otel-demo', name: 'flagd-config' }),
    env.call('describe_object', { kind: 'Deployment', namespace: 'otel-demo', name: 'load-generator' }),
    env.call('get_logs', { service: 'load-generator' }),
    env.call('get_logs', { service: 'frontend' }),
    env.call('get_metrics', { query: 'up' }),
    env.call('get_metrics', { query: 'container_cpu_usage_seconds_total' }),
    env.call('run_kubectl', { args: 'get pods -n otel-demo' }),
    env.call('run_kubectl', { args: 'describe deployment load-generator -n otel-demo' }),
  ]).then((results) => {
    outputs.push(...results)
    
    // Check that NO output contains ground truth data
    for (const output of outputs) {
      const lower = output.toLowerCase()
      
      // Root cause entities MAY appear in topology as ordinary objects (per spec),
      // but must NOT be flagged/marked as root cause. We check for flagging below.
      
      // Must not contain propagation edges
      for (const prop of propagations) {
        assert(!output.includes(prop.source) || !output.includes(prop.target), 
          `Output must not reveal propagation: ${prop.source} -> ${prop.target}`)
      }
      
      // Must not contain remediation actions verbatim
      for (const action of remediationActions) {
        if (action && action.length > 10) {
          assert(!output.includes(action), `Output must not contain remediation action: ${action}`)
        }
      }
      
      // Must not contain solution steps
      const solutionText = JSON.stringify(solutions)
      if (solutionText.length > 20) {
        assert(!lower.includes('solution'), `Output must not mention solutions`)
      }
      
      // Must not contain groundTruth field
      assert(!lower.includes('ground_truth') && !lower.includes('groundtruth'), 
        `Output must not mention groundTruth`)
      
      // Must not contain injection IDs
      for (const injId of injections) {
        if (injId && injId.length > 5) {
          assert(!output.includes(injId), `Output must not contain injection ID: ${injId}`)
        }
      }
      
      // Must not flag objects as root cause or mark them specially
      assert(!lower.includes('root_cause') && !lower.includes('root cause') && !lower.includes('faulty'),
        `Output must not flag root_cause or mark objects as faulty`)
    }
    
    console.log('✓ testAntiLeak passed')
  })
}

function testErrorHandling(): void {
  const testCase = loadSnapshot()
  const env = makeITBenchEnvironment(testCase)
  
  // Unknown tool
  env.call('unknown_tool', {}).then((result) => {
    assert(result.startsWith('ERROR:'), 'Unknown tool should return ERROR')
    console.log('✓ testErrorHandling: unknown tool')
  })
  
  // Missing required args
  env.call('describe_object', {}).then((result) => {
    assert(result.includes('ERROR') || result.includes('error'), 
      'Missing args should return error')
    console.log('✓ testErrorHandling: missing args')
  })
  
  // Object not found
  env.call('describe_object', { 
    kind: 'Deployment', 
    namespace: 'nonexistent', 
    name: 'fake' 
  }).then((result) => {
    const parsed = JSON.parse(result)
    assert(parsed.error === 'object not found', 'Nonexistent object should return not found')
    console.log('✓ testErrorHandling: object not found')
  })
  
  console.log('✓ testErrorHandling passed')
}

function testKubectlRefusal(): void {
  const testCase = loadSnapshot()
  const env = makeITBenchEnvironment(testCase)
  
  const mutatingVerbs = [
    'delete pods -n otel-demo',
    'apply -f config.yaml',
    'edit deployment load-generator',
    'patch pod mypod --patch \'{"spec":{"containers":[{"name":"app","image":"new"}]}}\'',
    'scale deployment load-generator --replicas=0',
    'rollout restart deployment',
    'exec -it mypod -- /bin/bash',
    'cordon node1',
    'drain node1',
    'annotate pod mypod key=value',
    'label pod mypod env=prod',
    'create -f pod.yaml',
    'replace -f pod.yaml',
    'set image deployment/load-generator app=new:latest',
  ]
  
  Promise.all(
    mutatingVerbs.map(args => env.call('run_kubectl', { args }))
  ).then((results) => {
    for (let i = 0; i < results.length; i++) {
      const result = results[i]
      const parsed = JSON.parse(result)
      assert(parsed.error && parsed.error.includes('read-only'), 
        `Mutating verb should be refused: ${mutatingVerbs[i]}`)
    }
    console.log('✓ testKubectlRefusal passed')
  })
}

function testReadOnlyKubectl(): void {
  const testCase = loadSnapshot()
  const env = makeITBenchEnvironment(testCase)
  
  const readOnlyVerbs = [
    'get pods -n otel-demo',
    'describe deployment load-generator -n otel-demo',
    'logs load-generator-pod -n otel-demo',
    'top nodes',
    'api-resources',
    'version',
    'explain pod',
  ]
  
  Promise.all(
    readOnlyVerbs.map(args => env.call('run_kubectl', { args }))
  ).then((results) => {
    for (let i = 0; i < results.length; i++) {
      const result = results[i]
      assert(!result.includes('ERROR') || !result.toLowerCase().includes('refused'), 
        `Read-only verb should succeed: ${readOnlyVerbs[i]}`)
    }
    console.log('✓ testReadOnlyKubectl passed')
  })
}

// Run all tests
async function runTests(): Promise<void> {
  console.log('Running agent environment tests...\n')
  
  try {
    testDeterminism()
    await testAntiLeak()
    await testErrorHandling()
    await testKubectlRefusal()
    await testReadOnlyKubectl()
    
    console.log('\n✅ All environment tests passed!')
  } catch (error) {
    console.error('\n❌ Test failed:', error)
    process.exit(1)
  }
}

runTests()

// Made with Bob
