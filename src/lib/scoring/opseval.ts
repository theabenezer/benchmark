/**
 * Deterministic scorer for OpsEval multiple-choice questions.
 * 
 * Computes a reproducible 0-100 score by comparing the candidate's selected
 * option letters against the correct answer letters from the reference.
 * No LLM calls, fully auditable, fully deterministic.
 */

export interface OpsEvalScore {
  total: number  // 0-100, integer
  pass: boolean  // true only if exact match
  details: {
    correctLetters: string[]
    candidateLetters: string[]
    matched: string[]
    missed: string[]
    extra: string[]
    parseError?: string
  }
}

/**
 * Extract option letters (A-F) from text.
 * Handles various formats: "C, D, F", "C D F", "The answer is c.", etc.
 */
function extractLetters(text: string): Set<string> {
  const letters = new Set<string>()
  // Match standalone A-F letters (case-insensitive)
  const matches = text.toUpperCase().match(/\b[A-F]\b/g)
  if (matches) {
    matches.forEach(letter => letters.add(letter))
  }
  return letters
}

/**
 * Parse correct answer letters from reference string.
 * Expected format: "Correct answer: C, D, F. ..." or "Correct answer: B. ..." or "Correct answer: B and E. ..."
 */
function parseCorrectAnswer(reference: string): Set<string> {
  // Look for "Correct answer:" followed by letters (with commas, "and", or spaces)
  const match = reference.match(/Correct answer:\s*([A-F,\s]+?(?:\s+and\s+[A-F])?)[\.\n]/i)
  if (!match) {
    return new Set()
  }
  
  const answerPart = match[1]
  return extractLetters(answerPart)
}

/**
 * Compute F1 score between two sets.
 */
function f1Score(predicted: Set<string>, reference: Set<string>): number {
  if (reference.size === 0 && predicted.size === 0) return 1
  if (reference.size === 0 || predicted.size === 0) return 0
  
  const intersection = new Set([...predicted].filter(x => reference.has(x)))
  const precision = intersection.size / predicted.size
  const recall = intersection.size / reference.size
  
  if (precision + recall === 0) return 0
  return 2 * (precision * recall) / (precision + recall)
}

/**
 * Score an OpsEval multiple-choice answer deterministically.
 * 
 * @param reference - The reference string containing "Correct answer: X, Y, Z. Explanation: ..."
 * @param candidateOutput - The model's raw answer text
 * @returns Score object with total (0-100), pass (exact match only), and details
 */
export function scoreOpsEval(reference: string, candidateOutput: string): OpsEvalScore {
  // Parse correct answer from reference
  const correctSet = parseCorrectAnswer(reference)
  const correctLetters = Array.from(correctSet).sort()
  
  if (correctLetters.length === 0) {
    // Reference doesn't contain parseable correct answer
    return {
      total: 0,
      pass: false,
      details: {
        correctLetters: [],
        candidateLetters: [],
        matched: [],
        missed: [],
        extra: [],
        parseError: 'Could not parse correct answer from reference'
      }
    }
  }
  
  // Parse candidate's selected letters
  const candidateSet = extractLetters(candidateOutput)
  const candidateLetters = Array.from(candidateSet).sort()
  
  if (candidateLetters.length === 0) {
    // Candidate didn't provide any valid letters
    return {
      total: 0,
      pass: false,
      details: {
        correctLetters,
        candidateLetters: [],
        matched: [],
        missed: correctLetters,
        extra: [],
        parseError: 'No valid option letters found in candidate output'
      }
    }
  }
  
  // Compute set operations
  const matched = candidateLetters.filter(l => correctSet.has(l))
  const missed = correctLetters.filter(l => !candidateSet.has(l))
  const extra = candidateLetters.filter(l => !correctSet.has(l))
  
  // Check for exact match
  const exactMatch = matched.length === correctLetters.length && 
                     candidateLetters.length === correctLetters.length
  
  // Score: exact match → 100, otherwise F1-based partial credit
  let total: number
  if (exactMatch) {
    total = 100
  } else {
    const f1 = f1Score(candidateSet, correctSet)
    total = Math.round(100 * f1)
  }
  
  // Pass only on exact match (per rubric: partial selections fail)
  const pass = exactMatch
  
  return {
    total,
    pass,
    details: {
      correctLetters,
      candidateLetters,
      matched,
      missed,
      extra
    }
  }
}

// Made with Bob
