/**
 * Tests for OpsEval deterministic scorer.
 * 
 * Run with: npx tsx src/lib/scoring/opseval.test.ts
 * (Requires tsx: npm install -D tsx)
 */

import { scoreOpsEval } from './opseval'

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`)
  }
}

function testSingleAnswerExactMatch(): void {
  const reference = 'Correct answer: B. B. NGAP'
  const candidate = 'B'
  const result = scoreOpsEval(reference, candidate)
  
  assert(result.total === 100, `Expected 100, got ${result.total}`)
  assert(result.pass === true, 'Expected pass=true')
  assert(result.details.correctLetters.length === 1, 'Expected 1 correct letter')
  assert(result.details.correctLetters[0] === 'B', 'Expected correct letter B')
  assert(result.details.candidateLetters[0] === 'B', 'Expected candidate letter B')
  console.log('✓ testSingleAnswerExactMatch passed')
}

function testMultiAnswerExactMatch(): void {
  const reference = 'Correct answer: C, D, F. C. EIGRP D. OSPF F. RIPv2'
  const candidate = 'C, D, F'
  const result = scoreOpsEval(reference, candidate)
  
  assert(result.total === 100, `Expected 100, got ${result.total}`)
  assert(result.pass === true, 'Expected pass=true')
  assert(result.details.correctLetters.length === 3, 'Expected 3 correct letters')
  assert(result.details.matched.length === 3, 'Expected 3 matched letters')
  console.log('✓ testMultiAnswerExactMatch passed')
}

function testWrongLetter(): void {
  const reference = 'Correct answer: B. B. NGAP'
  const candidate = 'A'
  const result = scoreOpsEval(reference, candidate)
  
  assert(result.total === 0, `Expected 0, got ${result.total}`)
  assert(result.pass === false, 'Expected pass=false')
  assert(result.details.missed.length === 1, 'Expected 1 missed letter')
  assert(result.details.extra.length === 1, 'Expected 1 extra letter')
  console.log('✓ testWrongLetter passed')
}

function testPartialMultiAnswer(): void {
  const reference = 'Correct answer: C, D, F. C. EIGRP D. OSPF F. RIPv2'
  const candidate = 'C, D'  // 2 of 3
  const result = scoreOpsEval(reference, candidate)
  
  // F1 = 2 * (2/2 * 2/3) / (2/2 + 2/3) = 2 * (2/3) / (5/3) = (4/3) / (5/3) = 4/5 = 0.8
  assert(result.total === 80, `Expected 80, got ${result.total}`)
  assert(result.pass === false, 'Expected pass=false (partial selections fail)')
  assert(result.details.matched.length === 2, 'Expected 2 matched letters')
  assert(result.details.missed.length === 1, 'Expected 1 missed letter')
  console.log('✓ testPartialMultiAnswer passed')
}

function testMessyCandidateFormatting(): void {
  const reference = 'Correct answer: B, D. B. The local router\'s LAN interface D. Other hosts'
  const candidate = 'The answer is b and d.'
  const result = scoreOpsEval(reference, candidate)
  
  assert(result.total === 100, `Expected 100, got ${result.total}`)
  assert(result.pass === true, 'Expected pass=true')
  assert(result.details.candidateLetters.length === 2, 'Expected 2 candidate letters')
  console.log('✓ testMessyCandidateFormatting passed')
}

function testUnparseableCandidate(): void {
  const reference = 'Correct answer: B. B. NGAP'
  const candidate = 'I think the network is down'
  const result = scoreOpsEval(reference, candidate)
  
  assert(result.total === 0, `Expected 0, got ${result.total}`)
  assert(result.pass === false, 'Expected pass=false')
  assert(result.details.parseError != null, 'Expected parseError to be set')
  console.log('✓ testUnparseableCandidate passed')
}

function testDeterminism(): void {
  const reference = 'Correct answer: A, C. A. Match the exact source IP address. C. Match all IP addresses'
  const candidate = 'A, C'
  
  const result1 = scoreOpsEval(reference, candidate)
  const result2 = scoreOpsEval(reference, candidate)
  
  assert(result1.total === result2.total, 'Expected identical total scores')
  assert(result1.pass === result2.pass, 'Expected identical pass values')
  assert(JSON.stringify(result1.details) === JSON.stringify(result2.details), 'Expected identical details')
  console.log('✓ testDeterminism passed')
}

function testMultiAnswerWithAnd(): void {
  const reference = 'Correct answer: B and E. B. BGP E. EIGRP'
  const candidate = 'B, E'
  const result = scoreOpsEval(reference, candidate)
  
  assert(result.total === 100, `Expected 100, got ${result.total}`)
  assert(result.pass === true, 'Expected pass=true')
  console.log('✓ testMultiAnswerWithAnd passed')
}

function testExtraLetters(): void {
  const reference = 'Correct answer: B. B. NGAP'
  const candidate = 'B, C, D'  // Correct + extras
  const result = scoreOpsEval(reference, candidate)
  
  // F1 = 2 * (1/3 * 1/1) / (1/3 + 1/1) = 2 * (1/3) / (4/3) = (2/3) / (4/3) = 2/4 = 0.5
  assert(result.total === 50, `Expected 50, got ${result.total}`)
  assert(result.pass === false, 'Expected pass=false')
  assert(result.details.extra.length === 2, 'Expected 2 extra letters')
  console.log('✓ testExtraLetters passed')
}

// Run all tests
function runTests(): void {
  console.log('Running OpsEval scorer tests...\n')
  
  try {
    testSingleAnswerExactMatch()
    testMultiAnswerExactMatch()
    testWrongLetter()
    testPartialMultiAnswer()
    testMessyCandidateFormatting()
    testUnparseableCandidate()
    testDeterminism()
    testMultiAnswerWithAnd()
    testExtraLetters()
    
    console.log('\n✅ All tests passed!')
  } catch (error) {
    console.error('\n❌ Test failed:', error)
    process.exit(1)
  }
}

runTests()

// Made with Bob
