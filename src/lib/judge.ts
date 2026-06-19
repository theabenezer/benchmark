import type { ModelConfig, TestCase } from '../types'
import { chatComplete } from './providers'
import type { BenchmarkFramework } from './frameworks/types'

export interface Verdict {
  score: number // 0-100
  pass: boolean
  rationale: string
}

const clamp = (n: number): number => Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0))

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

/** Parse a judge response into a Verdict, tolerating loose formatting. */
export function parseVerdict(text: string, passThreshold = 60): Verdict {
  const json = extractJson(text)
  if (!json) {
    const m = text.match(/\b(\d{1,3})\b/)
    const score = m ? clamp(Number(m[1])) : 0
    return { score, pass: score >= passThreshold, rationale: text.trim().slice(0, 500) }
  }
  const score = clamp(Number(json.score ?? json.rating ?? 0))
  const pass = typeof json.pass === 'boolean' ? json.pass : score >= passThreshold
  const rationale = String(json.rationale ?? json.reason ?? json.explanation ?? '').slice(0, 1000)
  return { score, pass, rationale }
}

export async function judgeCase(
  judge: ModelConfig,
  framework: BenchmarkFramework,
  testCase: TestCase,
  modelOutput: string,
  signal?: AbortSignal,
): Promise<Verdict> {
  const messages = framework.buildJudgeMessages(testCase, modelOutput)
  const { text } = await chatComplete(judge, messages, { temperature: 0, signal })
  return parseVerdict(text, framework.passThreshold)
}
