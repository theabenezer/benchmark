import type { ChatMessage, TestCase } from '../../types'
import type { BenchmarkFramework } from './types'
import { scoreDeterministic } from '../scoring/deterministic'
import { makeITBenchEnvironment } from '../agent/itbenchEnvironment'

/**
 * ITBench SRE adapter (Mode B / snapshot).
 *
 * Ingests an ITBench SRE *scenario-index* JSON (the files under
 * `scenarios/sre/library/indexes/scenarios/<N>.json` in itbench-hub/ITBench),
 * one object or an array. For each scenario it:
 *   - builds an incident-diagnosis PROMPT (description + alerts + environment),
 *     without leaking the answer, and
 *   - derives the ground-truth REFERENCE: the root-cause entity from the injected
 *     `kubernetesObject`, the remediation from `solutions`, plus any explicit
 *     `groundTruth` fault graph the snapshot carries.
 *
 * The model under test must answer with ITBench's diagnosis shape — `entities`
 * (each {id, root_cause}) + `propagations` (source→target) + a remediation — and
 * the judge approximates ITBench's NTAM (localization + propagation) plus a
 * remediation check. We can't run the live cluster or the official NTAM scorer
 * offline, so the judge is an LLM-as-judge stand-in.
 */

interface K8sObject {
  apiVersion?: string
  kind?: string
  metadata?: { name?: string; namespace?: string }
}

/** Topology id in ITBench's namespace/Kind/name form. */
export function topologyId(obj?: K8sObject): string | undefined {
  if (!obj || !obj.kind) return undefined
  const parts = [obj.metadata?.namespace, obj.kind, obj.metadata?.name].filter(Boolean)
  return parts.length ? parts.join('/') : undefined
}

function asScenarioArray(raw: unknown): any[] {
  if (Array.isArray(raw)) return raw
  for (const k of ['scenarios', 'cases', 'tests', 'data']) {
    const v = (raw as any)?.[k]
    if (Array.isArray(v)) return v
  }
  if (raw && typeof raw === 'object' && ('disruptions' in (raw as any) || 'id' in (raw as any))) {
    return [raw]
  }
  return []
}

export function collectInjectedObjects(s: any): K8sObject[] {
  const out: K8sObject[] = []
  for (const d of s.disruptions ?? []) {
    for (const inj of d.injections ?? []) {
      const obj = inj?.args?.kubernetesObject
      if (obj) out.push(obj)
    }
  }
  return out
}

/** Flatten ITBench's nested `solutions` ([[ {steps:[{text,command}]} ]]) into actions. */
function collectRemediation(s: any): Array<{ action: string }> {
  const out: Array<{ action: string }> = []
  const walk = (node: any): void => {
    if (Array.isArray(node)) {
      node.forEach(walk)
      return
    }
    if (node && typeof node === 'object') {
      if (Array.isArray(node.steps)) {
        for (const st of node.steps) {
          const action = st?.command || st?.text
          if (action) out.push({ action: String(action) })
        }
      } else {
        Object.values(node).forEach(walk)
      }
    }
  }
  walk(s.solutions)
  return out
}

function buildScenario(s: any): { prompt: string; reference: string } {
  const apps: string[] = (s.environment?.applications ?? [])
    .map((a: any) => a?.id)
    .filter(Boolean)
  const alerts: string[] = Array.isArray(s.alerts) ? s.alerts.slice() : []
  const injected = collectInjectedObjects(s)
  const rootIds = injected.map(topologyId).filter(Boolean) as string[]
  const remediation = collectRemediation(s)

  const gt = s.groundTruth ?? s.ground_truth ?? {}
  const entities =
    Array.isArray(gt.entities) && gt.entities.length
      ? gt.entities
      : rootIds.map((id) => ({ id, root_cause: true }))
  const propagations = Array.isArray(gt.propagations) ? gt.propagations : []

  const prompt = `You are a Site Reliability Engineer diagnosing an incident in a Kubernetes cluster${
    apps.length ? ` running the ${apps.join(', ')} application(s)` : ''
  }.

Incident summary: ${s.description ?? '(no description provided — rely on telemetry)'}
Firing alerts: ${alerts.length ? alerts.join(', ') : '(determine from telemetry)'}
Complexity: ${s.complexity ?? 'unknown'} · Platform: ${(s.platforms ?? ['Kubernetes']).join(', ')}
Available telemetry: Prometheus metrics, Jaeger traces, Clickhouse logs, OpenCost cost data.

Task: identify the fault-propagation graph that led to the alerts, then propose a remediation.

Respond with STRICT JSON ONLY (no prose, no code fences) in exactly this shape:
{
  "entities": [ { "id": "<topology id, format namespace/Kind/name>", "root_cause": true } ],
  "propagations": [ { "source": "<entity id>", "target": "<entity id>", "condition": "<why>", "effect": "<observed symptom>" } ],
  "remediation": [ { "action": "<concrete kubectl command or step>" } ]
}
At least one entity must have root_cause:true. Use topology IDs (Kind/namespace/name), not display names.`

  const reference = JSON.stringify(
    { root_cause_entities: rootIds, entities, propagations, remediation, alerts },
    null,
    2,
  )

  return { prompt, reference }
}

const JUDGE_SYSTEM = `You are the scoring harness for ITBench SRE diagnosis tasks. An SRE agent was asked to
produce a fault-propagation graph (entities + propagations) and a remediation for a Kubernetes incident.
You are given the REFERENCE ground truth and the CANDIDATE answer.

Score the candidate 0-100, approximating ITBench's Normalized Topology Aware Metric (NTAM):
- Fault localization (~50 pts): did the candidate identify the correct faulty entities, and especially
  flag the correct root_cause entity? Normalize topology IDs (namespace/Kind/name) before comparing;
  ignore casing and display-name vs id differences.
- Fault propagation (~30 pts): do the candidate's source->target edges match the reference propagation
  graph? Award partial credit for correct endpoints even if an intermediate hop is skipped. If the
  reference propagations list is empty, score this purely on whether the root-cause entity is correct.
- Remediation (~20 pts): does the proposed remediation target the correct Kubernetes object with a
  sensible corrective action, consistent with the reference remediation?

Be strict but award partial credit. Respond with STRICT JSON ONLY:
{"score": <integer 0-100>, "pass": <true|false>, "rationale": "<one or two sentences>"}`

const AGENT_SYSTEM_PROMPT = `You are a Site Reliability Engineer investigating a Kubernetes incident. You have access to observability tools to query the cluster state, metrics, logs, and topology.

Your task is to:
1. Use the provided tools to investigate the incident systematically
2. Identify the root cause entity and any fault propagation
3. Propose a concrete remediation

IMPORTANT: You do NOT know the cluster topology up front. Use the tools to discover it. The answer will NOT appear verbatim in any single tool output — you must synthesize observations across multiple tools.

When you have completed your investigation, respond with STRICT JSON ONLY (no prose, no code fences) in exactly this shape:
{
  "entities": [ { "id": "<namespace/Kind/name>", "root_cause": true } ],
  "propagations": [ { "source": "<entity id>", "target": "<entity id>", "condition": "<why>", "effect": "<observed symptom>" } ],
  "remediation": [ { "action": "<concrete kubectl command or step>" } ]
}

At least one entity must have root_cause:true. Use topology IDs in namespace/Kind/name format.`

export const ITBENCH_SRE_FRAMEWORK: BenchmarkFramework = {
  id: 'itbench-sre',
  name: 'ITBench SRE (Mode B)',
  description:
    'Upload ITBench SRE scenario-index JSON (one object, an array, or { "scenarios": [...] }). Each model ' +
    'diagnoses the incident as a fault-propagation graph (entities + propagations) plus a remediation; the ' +
    "judge scores it against the scenario's ground truth, approximating ITBench's NTAM metric.",
  passThreshold: 50,
  parseSnapshot(raw): TestCase[] {
    const arr = asScenarioArray(raw)
    if (!arr.length) {
      throw new Error(
        'No ITBench scenarios found. Expected an ITBench SRE scenario-index object, an array of them, or { "scenarios": [...] }.',
      )
    }
    return arr.map((s, i) => {
      const id = String(s?.id ?? s?.index ?? i + 1)
      const { prompt, reference } = buildScenario(s)
      return { id: `itbench-sre-${id}`, prompt, reference, metadata: s }
    })
  },
  buildJudgeMessages(testCase, modelOutput): ChatMessage[] {
    return [
      { role: 'system', content: JUDGE_SYSTEM },
      {
        role: 'user',
        content: `INCIDENT CONTEXT:
${testCase.prompt}

REFERENCE GROUND TRUTH (JSON):
${testCase.reference}

CANDIDATE ANSWER:
${modelOutput}

Score per the instructions and return STRICT JSON only.`,
      },
    ]
  },
  scoreDeterministic(testCase, modelOutput) {
    return scoreDeterministic(testCase.reference ?? '', modelOutput, this.passThreshold)
  },
  makeEnvironment: makeITBenchEnvironment,
  defaultAgentSystemPrompt: AGENT_SYSTEM_PROMPT,
}
