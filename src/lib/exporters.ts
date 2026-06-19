import type { CaseResult, ModelSummary } from '../types'

/** Trigger a browser download of in-memory text content (no server needed). */
export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function resultsToJson(
  results: CaseResult[],
  summaries: ModelSummary[],
  meta: Record<string, unknown> = {},
): string {
  return JSON.stringify({ ...meta, summaries, results }, null, 2)
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const CSV_COLUMNS: Array<keyof CaseResult> = [
  'caseId',
  'modelLabel',
  'status',
  'score',
  'pass',
  'latencyMs',
  'rationale',
  'error',
]

export function resultsToCsv(results: CaseResult[]): string {
  const header = CSV_COLUMNS.join(',')
  const rows = results.map((r) => CSV_COLUMNS.map((c) => csvCell(r[c])).join(','))
  return [header, ...rows].join('\n')
}

/** Filesystem-safe slug for download filenames. */
export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'run'
}
