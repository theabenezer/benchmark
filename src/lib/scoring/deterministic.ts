/**
 * Deterministic scorer for ITBench SRE diagnosis tasks.
 * 
 * Computes a reproducible 0-100 score by comparing a candidate diagnosis
 * against ground-truth fault graphs using set/graph-overlap math (an offline
 * approximation of ITBench's NTAM metric). No LLM calls, fully auditable.
 */

export interface ScoreBreakdown {
  total: number          // 0-100, integer
  localization: number   // 0-50
  propagation: number    // 0-30
  remediation: number    // 0-20
  pass: boolean          // total >= passThreshold
  details: {
    matchedEntities: string[]
    missedEntities: string[]
    extraEntities: string[]
    rootCauseCorrect: boolean
    matchedEdges: number
    referenceEdges: number
    parseError?: string
  }
}

interface GroundTruth {
  root_cause_entities?: string[]
  entities: Array<{ id: string; root_cause?: boolean }>
  propagations: Array<{ source: string; target: string; condition?: string; effect?: string }>
  remediation?: Array<{ action: string }>
  alerts?: string[]
}

interface CandidateDiagnosis {
  entities: Array<{ id: string; root_cause?: boolean }>
  propagations: Array<{ source: string; target: string; condition?: string; effect?: string }>
  remediation?: Array<{ action: string }>
}

interface NormalizedId {
  ns: string
  kind: string
  name: string
  key: string  // kind/name (namespace excluded for matching)
}

/**
 * Normalize a topology ID (namespace/Kind/name) for comparison.
 * Handles inconsistent casing, missing namespace, etc.
 */
function normId(id: string): NormalizedId {
  const cleaned = id.trim().toLowerCase().replace(/\/+/g, '/').replace(/^\/|\/$/g, '')
  const parts = cleaned.split('/')
  
  let ns = '', kind = '', name = ''
  if (parts.length >= 3) {
    ns = parts[0]
    kind = parts[1]
    name = parts.slice(2).join('/')
  } else if (parts.length === 2) {
    kind = parts[0]
    name = parts[1]
  } else if (parts.length === 1) {
    name = parts[0]
  }
  
  const key = kind ? `${kind}/${name}` : name
  return { ns, kind, name, key }
}

/**
 * Extract JSON from text, tolerating markdown fences and prose.
 * Reuses the lenient extraction logic from judge.ts.
 */
function extractJson(text: string): any | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1] : text
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end === -1 || end < start) return null
  try {
    return JSON.parse(candidate.slice(start, end + 1))
  } catch {
    return null
  }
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
 * Compute Jaccard similarity between two sets.
 */
function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1
  const intersection = new Set([...a].filter(x => b.has(x)))
  const union = new Set([...a, ...b])
  return union.size === 0 ? 0 : intersection.size / union.size
}

/**
 * Clamp a number to [0, 1].
 */
function clamp01(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0))
}

/**
 * Tokenize an action string for keyword matching.
 */
function tokenize(text: string): Set<string> {
  const stopwords = new Set(['kubectl', 'the', 'a', 'to', 'of', 'in', 'on', 'at', 'for', 'with', '-n'])
  return new Set(
    text.toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(t => t.length > 0 && !stopwords.has(t))
  )
}

/**
 * Score localization: entity identification and root cause detection.
 */
function scoreLocalization(
  candidateEntities: Array<{ id: string; root_cause?: boolean }>,
  referenceEntities: Array<{ id: string; root_cause?: boolean }>,
  referenceRootCauseEntities: string[]
): { score: number; details: { matched: string[]; missed: string[]; extra: string[]; rootCorrect: boolean } } {
  const Gent = new Set(referenceEntities.map(e => normId(e.id).key))
  const Cent = new Set(candidateEntities.map(e => normId(e.id).key))
  
  const matched = [...Cent].filter(k => Gent.has(k))
  const missed = [...Gent].filter(k => !Cent.has(k))
  const extra = [...Cent].filter(k => !Gent.has(k))
  
  const entityF1 = f1Score(Cent, Gent)
  
  // Root cause scoring
  const Groot = new Set([
    ...referenceEntities.filter(e => e.root_cause === true).map(e => normId(e.id).key),
    ...referenceRootCauseEntities.map(id => normId(id).key)
  ])
  const Croot = new Set(
    candidateEntities.filter(e => e.root_cause === true).map(e => normId(e.id).key)
  )
  
  const rootScore = jaccard(Croot, Groot)
  const rootCauseCorrect = Groot.size > 0 && [...Croot].some(k => Groot.has(k))
  
  const score = 50 * (0.5 * entityF1 + 0.5 * rootScore)
  
  return {
    score,
    details: { matched, missed, extra, rootCorrect: rootCauseCorrect }
  }
}

/**
 * Score propagation: fault propagation graph edges.
 */
function scorePropagation(
  candidatePropagations: Array<{ source: string; target: string }>,
  referencePropagations: Array<{ source: string; target: string }>,
  rootScore: number
): { score: number; matchedEdges: number; referenceEdges: number } {
  const Gedge = new Set(
    referencePropagations.map(p => `${normId(p.source).key}->${normId(p.target).key}`)
  )
  const Cedge = new Set(
    candidatePropagations.map(p => `${normId(p.source).key}->${normId(p.target).key}`)
  )
  
  if (Gedge.size === 0) {
    // No reference propagations: fall back to root correctness
    return { score: 30 * rootScore, matchedEdges: 0, referenceEdges: 0 }
  }
  
  const edgeF1 = f1Score(Cedge, Gedge)
  
  // Endpoint recall: fraction of reference edges where candidate has some edge sharing an endpoint
  let endpointMatches = 0
  for (const refEdge of referencePropagations) {
    const refSrc = normId(refEdge.source).key
    const refTgt = normId(refEdge.target).key
    const hasMatch = candidatePropagations.some(candEdge => {
      const candSrc = normId(candEdge.source).key
      const candTgt = normId(candEdge.target).key
      return candSrc === refSrc || candSrc === refTgt || candTgt === refSrc || candTgt === refTgt
    })
    if (hasMatch) endpointMatches++
  }
  const endpointRecall = Gedge.size > 0 ? endpointMatches / Gedge.size : 0
  
  const score = 30 * (0.7 * edgeF1 + 0.3 * endpointRecall)
  const matchedEdges = new Set([...Cedge].filter(e => Gedge.has(e))).size
  
  return { score, matchedEdges, referenceEdges: Gedge.size }
}

/**
 * Score remediation: heuristic keyword overlap with reference actions.
 */
function scoreRemediation(
  candidateRemediation: Array<{ action: string }> | undefined,
  referenceRemediation: Array<{ action: string }> | undefined,
  referenceRootCauseEntities: string[]
): number {
  if (!referenceRemediation || referenceRemediation.length === 0) {
    // No reference remediation: redistribute points by scaling total to 100
    // (handled by caller dividing by 0.8)
    return 0
  }
  
  if (!candidateRemediation || candidateRemediation.length === 0) {
    return 0
  }
  
  const correctiveVerbs = new Set([
    'apply', 'restart', 'rollback', 'undo', 'uncordon', 'delete', 'recreate',
    'scale', 'edit', 'patch', 'cordon', 'drain', 'create'
  ])
  
  // Extract the correct object name from root cause
  const correctObjectNames = new Set(
    referenceRootCauseEntities.map(id => normId(id).name)
  )
  
  let bestScore = 0
  for (const candAction of candidateRemediation) {
    const candTokens = tokenize(candAction.action)
    
    for (const refAction of referenceRemediation) {
      const refTokens = tokenize(refAction.action)
      const jaccardScore = jaccard(candTokens, refTokens)
      
      // Check if mentions correct object and has corrective verb
      const mentionsCorrectObject = [...correctObjectNames].some(name => 
        candAction.action.toLowerCase().includes(name)
      )
      const hasCorrectiveVerb = [...correctiveVerbs].some(verb =>
        candTokens.has(verb)
      )
      
      const score = 0.5 * jaccardScore + 0.5 * (mentionsCorrectObject && hasCorrectiveVerb ? 1 : 0)
      bestScore = Math.max(bestScore, score)
    }
  }
  
  return 20 * clamp01(bestScore)
}

/**
 * Main deterministic scoring function.
 */
export function scoreDeterministic(
  referenceJson: string,
  candidateOutput: string,
  passThreshold = 50
): ScoreBreakdown {
  // Parse reference (always valid JSON from our system)
  let reference: GroundTruth
  try {
    reference = JSON.parse(referenceJson)
  } catch (e) {
    // Should never happen, but handle gracefully
    return {
      total: 0,
      localization: 0,
      propagation: 0,
      remediation: 0,
      pass: false,
      details: {
        matchedEntities: [],
        missedEntities: [],
        extraEntities: [],
        rootCauseCorrect: false,
        matchedEdges: 0,
        referenceEdges: 0,
        parseError: 'Invalid reference JSON'
      }
    }
  }
  
  // Parse candidate (may be malformed)
  const candidateJson = extractJson(candidateOutput)
  if (!candidateJson) {
    return {
      total: 0,
      localization: 0,
      propagation: 0,
      remediation: 0,
      pass: false,
      details: {
        matchedEntities: [],
        missedEntities: [],
        extraEntities: [],
        rootCauseCorrect: false,
        matchedEdges: 0,
        referenceEdges: 0,
        parseError: 'Candidate was not valid JSON'
      }
    }
  }
  
  // Coerce missing/invalid arrays
  const candidate: CandidateDiagnosis = {
    entities: Array.isArray(candidateJson.entities) ? candidateJson.entities : [],
    propagations: Array.isArray(candidateJson.propagations) ? candidateJson.propagations : [],
    remediation: Array.isArray(candidateJson.remediation) ? candidateJson.remediation : undefined
  }
  
  const refEntities = Array.isArray(reference.entities) ? reference.entities : []
  const refPropagations = Array.isArray(reference.propagations) ? reference.propagations : []
  const refRootCauseEntities = Array.isArray(reference.root_cause_entities) ? reference.root_cause_entities : []
  
  // Score localization
  const locResult = scoreLocalization(candidate.entities, refEntities, refRootCauseEntities)
  
  // Score propagation
  const propResult = scorePropagation(
    candidate.propagations,
    refPropagations,
    locResult.details.rootCorrect ? 1 : 0
  )
  
  // Score remediation
  const remScore = scoreRemediation(
    candidate.remediation,
    reference.remediation,
    refRootCauseEntities
  )
  
  // Combine scores
  let total = locResult.score + propResult.score + remScore
  
  // If no reference remediation, scale to 100 by dividing by 0.8
  if (!reference.remediation || reference.remediation.length === 0) {
    total = total / 0.8
  }
  
  total = Math.round(Math.max(0, Math.min(100, total)))
  
  return {
    total,
    localization: Math.round(locResult.score),
    propagation: Math.round(propResult.score),
    remediation: Math.round(remScore),
    pass: total >= passThreshold,
    details: {
      matchedEntities: locResult.details.matched,
      missedEntities: locResult.details.missed,
      extraEntities: locResult.details.extra,
      rootCauseCorrect: locResult.details.rootCorrect,
      matchedEdges: propResult.matchedEdges,
      referenceEdges: propResult.referenceEdges
    }
  }
}

// Made with Bob
