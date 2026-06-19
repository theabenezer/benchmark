import type { ChatMessage, TestCase } from '../../types'
import type { BenchmarkFramework, FrameworkManifest } from './types'

const DEFAULT_JUDGE_SYSTEM = `You are a strict, fair evaluation judge (LLM-as-judge) for an AI model benchmark.
You will be given: the original PROMPT, the REFERENCE answer (the expected/gold result from the
benchmark snapshot), an optional RUBRIC, and a CANDIDATE answer produced by a model under test.

Score how well the CANDIDATE matches the intent and correctness of the REFERENCE, applying the
RUBRIC if one is present. Be consistent and avoid rewarding verbosity.

Respond with STRICT JSON ONLY — no prose, no code fences — in exactly this shape:
{"score": <integer 0-100>, "pass": <true|false>, "rationale": "<one or two sentences>"}`

type FieldMap = Required<NonNullable<FrameworkManifest['fields']>>

function pick(row: any, key: string): unknown {
  return row?.[key]
}

function coerceCases(raw: unknown, map: FieldMap): TestCase[] {
  const arr: any[] = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as any)?.cases)
      ? (raw as any).cases
      : Array.isArray((raw as any)?.tests)
        ? (raw as any).tests
        : Array.isArray((raw as any)?.data)
          ? (raw as any).data
          : []

  if (!arr.length) {
    throw new Error(
      'Snapshot did not contain an array of cases (looked for a top-level array, or .cases / .tests / .data).',
    )
  }

  return arr.map((row, i) => {
    const id = String(pick(row, map.id) ?? i + 1)
    const prompt = pick(row, map.prompt)
    if (prompt == null || String(prompt).trim() === '') {
      throw new Error(`Case ${id} is missing a "${map.prompt}" (prompt) field.`)
    }
    const reference = pick(row, map.reference)
    const rubric = pick(row, map.rubric)
    return {
      id,
      prompt: String(prompt),
      reference: reference != null ? String(reference) : undefined,
      rubric: rubric != null ? String(rubric) : undefined,
      metadata: row && typeof row === 'object' ? row : undefined,
    }
  })
}

/** Build a framework from a manifest (used for both the built-in snapshot mode
 *  and any uploaded custom framework). */
export function makeFramework(manifest: FrameworkManifest): BenchmarkFramework {
  const fields: FieldMap = {
    id: manifest.fields?.id ?? 'id',
    prompt: manifest.fields?.prompt ?? 'prompt',
    reference: manifest.fields?.reference ?? 'reference',
    rubric: manifest.fields?.rubric ?? 'rubric',
  }
  const judgeSystem = manifest.judgeSystemPrompt ?? DEFAULT_JUDGE_SYSTEM

  return {
    id: manifest.id,
    name: manifest.name,
    description: manifest.description ?? '',
    passThreshold: manifest.passThreshold ?? 60,
    parseSnapshot: (raw) => coerceCases(raw, fields),
    buildJudgeMessages: (testCase, modelOutput): ChatMessage[] => [
      { role: 'system', content: judgeSystem },
      {
        role: 'user',
        content: `PROMPT:
${testCase.prompt}

REFERENCE:
${testCase.reference ?? '(none provided — judge on correctness and quality of the answer to the prompt)'}

RUBRIC:
${testCase.rubric ?? '(none — use general correctness, completeness, and faithfulness to the reference)'}

CANDIDATE:
${modelOutput}

Return STRICT JSON only.`,
      },
    ],
  }
}

/** Built-in default: Mode B / snapshot. */
export const SNAPSHOT_FRAMEWORK = makeFramework({
  id: 'snapshot',
  name: 'Snapshot (Mode B)',
  description:
    'Upload a results snapshot (JSON array of cases, each with a prompt and a reference answer). ' +
    'Each model under test answers every prompt; the judge scores the answer against the reference.',
})
