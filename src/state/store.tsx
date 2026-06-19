import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type ReactNode,
} from 'react'
import type { CaseResult, ModelConfig, RunPhase, SavedRun, TestCase } from '../types'
import type { BenchmarkFramework } from '../lib/frameworks/types'
import { ITBENCH_SRE_FRAMEWORK } from '../lib/frameworks/itbench'
import { runBenchmark, type ScoringMode } from '../lib/runner'
import { overallPassRate } from '../lib/summary'
import { sampleResults } from '../lib/sampleResults'

export type Page = 'configure' | 'run' | 'dashboard' | 'history'

interface BenchState {
  page: Page
  framework: BenchmarkFramework
  customManifestName?: string
  cases: TestCase[]
  snapshotFileName?: string
  models: ModelConfig[]
  judge: ModelConfig
  scoringMode: ScoringMode
  results: Record<string, CaseResult>
  runStatus: RunPhase
  savedRuns: SavedRun[]
}

type Action =
  | { type: 'SET_PAGE'; page: Page }
  | { type: 'SET_FRAMEWORK'; framework: BenchmarkFramework; customManifestName?: string }
  | { type: 'SET_CASES'; cases: TestCase[]; fileName?: string }
  | { type: 'CLEAR_CASES' }
  | { type: 'ADD_MODEL' }
  | { type: 'UPDATE_MODEL'; id: string; patch: Partial<ModelConfig> }
  | { type: 'REMOVE_MODEL'; id: string }
  | { type: 'UPDATE_JUDGE'; patch: Partial<ModelConfig> }
  | { type: 'SET_SCORING_MODE'; mode: ScoringMode }
  | { type: 'RUN_START' }
  | { type: 'UPSERT_RESULT'; result: CaseResult }
  | { type: 'RUN_FINISH'; status: RunPhase }
  | { type: 'HYDRATE'; models: ModelConfig[]; judge: ModelConfig; scoringMode?: ScoringMode }
  | { type: 'LOAD_RESULTS'; results: CaseResult[]; page?: Page }
  | { type: 'SET_SAVED_RUNS'; runs: SavedRun[] }
  | { type: 'SAVE_RUN'; run: SavedRun }
  | { type: 'DELETE_RUN'; id: string }

const STORAGE_KEY = 'benchmark-lab.config.v1'
const RUNS_KEY = 'benchmark-lab.runs.v1'
const LASTRUN_KEY = 'benchmark-lab.lastrun.v1'

function uid(prefix = 'm'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

function emptyModel(label = ''): ModelConfig {
  return { id: uid(), label, baseUrl: 'https://api.openai.com/v1', model: '', apiKey: '' }
}

function toMap(results: CaseResult[]): Record<string, CaseResult> {
  const m: Record<string, CaseResult> = {}
  for (const r of results) m[r.key] = r
  return m
}

function initialState(): BenchState {
  return {
    page: 'configure',
    framework: ITBENCH_SRE_FRAMEWORK,
    cases: [],
    models: [emptyModel('Model A')],
    judge: { id: 'judge', label: 'Judge', baseUrl: 'https://api.openai.com/v1', model: '', apiKey: '' },
    scoringMode: 'llm',
    results: {},
    runStatus: 'idle',
    savedRuns: [],
  }
}

function reducer(state: BenchState, action: Action): BenchState {
  switch (action.type) {
    case 'SET_PAGE':
      return { ...state, page: action.page }
    case 'SET_FRAMEWORK':
      return { ...state, framework: action.framework, customManifestName: action.customManifestName }
    case 'SET_CASES':
      return { ...state, cases: action.cases, snapshotFileName: action.fileName }
    case 'CLEAR_CASES':
      return { ...state, cases: [], snapshotFileName: undefined }
    case 'ADD_MODEL':
      return { ...state, models: [...state.models, emptyModel(`Model ${String.fromCharCode(65 + state.models.length)}`)] }
    case 'UPDATE_MODEL':
      return {
        ...state,
        models: state.models.map((m) => (m.id === action.id ? { ...m, ...action.patch } : m)),
      }
    case 'REMOVE_MODEL':
      return { ...state, models: state.models.filter((m) => m.id !== action.id) }
    case 'UPDATE_JUDGE':
      return { ...state, judge: { ...state.judge, ...action.patch } }
    case 'SET_SCORING_MODE':
      return { ...state, scoringMode: action.mode }
    case 'RUN_START':
      return { ...state, results: {}, runStatus: 'running', page: 'run' }
    case 'UPSERT_RESULT':
      return { ...state, results: { ...state.results, [action.result.key]: action.result } }
    case 'RUN_FINISH':
      return { ...state, runStatus: action.status }
    case 'HYDRATE':
      return {
        ...state,
        models: action.models,
        judge: action.judge,
        scoringMode: action.scoringMode ?? state.scoringMode,
      }
    case 'LOAD_RESULTS':
      return {
        ...state,
        results: toMap(action.results),
        runStatus: 'done',
        page: action.page ?? state.page,
      }
    case 'SET_SAVED_RUNS':
      return { ...state, savedRuns: action.runs }
    case 'SAVE_RUN':
      return {
        ...state,
        savedRuns: [action.run, ...state.savedRuns.filter((r) => r.id !== action.run.id)],
      }
    case 'DELETE_RUN':
      return { ...state, savedRuns: state.savedRuns.filter((r) => r.id !== action.id) }
    default:
      return state
  }
}

interface BenchContextValue extends BenchState {
  setPage(page: Page): void
  setFramework(framework: BenchmarkFramework, customManifestName?: string): void
  setCases(cases: TestCase[], fileName?: string): void
  clearCases(): void
  addModel(): void
  updateModel(id: string, patch: Partial<ModelConfig>): void
  removeModel(id: string): void
  updateJudge(patch: Partial<ModelConfig>): void
  setScoringMode(mode: ScoringMode): void
  startRun(): void
  cancelRun(): void
  saveCurrentRun(name?: string): void
  deleteRun(id: string): void
  loadRun(id: string): void
  loadSampleResults(): void
  /** Validation: list of human-readable reasons the benchmark can't start yet. */
  blockers: string[]
}

const BenchContext = createContext<BenchContextValue | null>(null)

function stripSecrets(m: ModelConfig): ModelConfig {
  return { ...m, apiKey: '' }
}

export function BenchProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, initialState)
  const abortRef = useRef<AbortController | null>(null)

  // Hydrate non-secret config (never keys), saved runs, and the last run.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as { models?: ModelConfig[]; judge?: ModelConfig; scoringMode?: ScoringMode }
        if (saved.models?.length || saved.judge || saved.scoringMode) {
          dispatch({
            type: 'HYDRATE',
            models: (saved.models ?? []).map((m) => ({ ...m, apiKey: '' })),
            judge: saved.judge ? { ...saved.judge, apiKey: '' } : initialState().judge,
            scoringMode: saved.scoringMode,
          })
        }
      }
      const runsRaw = localStorage.getItem(RUNS_KEY)
      if (runsRaw) dispatch({ type: 'SET_SAVED_RUNS', runs: JSON.parse(runsRaw) as SavedRun[] })

      const lastRaw = localStorage.getItem(LASTRUN_KEY)
      if (lastRaw) {
        const last = JSON.parse(lastRaw) as { results?: CaseResult[] }
        if (last.results?.length) dispatch({ type: 'LOAD_RESULTS', results: last.results })
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, [])

  // Deep-link demo preview: #demo loads sample results onto the Dashboard,
  // #history also creates a sample saved run and opens the History page.
  // Lets the dashboard be previewed (and shared) without API keys.
  useEffect(() => {
    function applyHash() {
      const h = (window.location.hash || '').toLowerCase()
      if (!h.includes('demo') && !h.includes('history')) return
      const rs = sampleResults()
      dispatch({
        type: 'SAVE_RUN',
        run: {
          id: 'demo-run',
          name: 'Sample ITBench SRE run',
          savedAt: new Date().toISOString(),
          frameworkName: ITBENCH_SRE_FRAMEWORK.name,
          caseCount: new Set(rs.map((r) => r.caseId)).size,
          modelCount: new Set(rs.map((r) => r.modelId)).size,
          passRate: overallPassRate(rs),
          results: rs,
        },
      })
      dispatch({ type: 'LOAD_RESULTS', results: rs, page: h.includes('history') ? 'history' : 'dashboard' })
    }
    applyHash()
    window.addEventListener('hashchange', applyHash)
    return () => window.removeEventListener('hashchange', applyHash)
  }, [])

  // Persist non-secret config whenever models/judge change. API keys are stripped.
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          models: state.models.map(stripSecrets),
          judge: stripSecrets(state.judge),
          scoringMode: state.scoringMode,
        }),
      )
    } catch {
      /* storage may be unavailable */
    }
  }, [state.models, state.judge, state.scoringMode])

  // Persist saved runs.
  useEffect(() => {
    try {
      localStorage.setItem(RUNS_KEY, JSON.stringify(state.savedRuns))
    } catch {
      /* quota or unavailable */
    }
  }, [state.savedRuns])

  // Persist the latest finished run so the dashboard survives a reload.
  useEffect(() => {
    if (state.runStatus !== 'done' && state.runStatus !== 'cancelled') return
    try {
      localStorage.setItem(LASTRUN_KEY, JSON.stringify({ results: Object.values(state.results) }))
    } catch {
      /* quota or unavailable */
    }
  }, [state.results, state.runStatus])

  const startRun = useCallback(() => {
    // Only run fully-configured models — skip blank/partial rows so they don't
    // hit the proxy with an empty URL.
    const models = state.models.filter(
      (m) => m.baseUrl.trim() && m.model.trim() && m.apiKey.trim(),
    )
    if (models.length === 0) return
    const controller = new AbortController()
    abortRef.current = controller
    dispatch({ type: 'RUN_START' })
    runBenchmark({
      cases: state.cases,
      models,
      judge: state.judge,
      framework: state.framework,
      scoringMode: state.scoringMode,
      signal: controller.signal,
      onEvent: (e) => {
        if (e.result) dispatch({ type: 'UPSERT_RESULT', result: e.result })
        if (e.type === 'done') dispatch({ type: 'RUN_FINISH', status: 'done' })
        if (e.type === 'cancelled') dispatch({ type: 'RUN_FINISH', status: 'cancelled' })
      },
    }).catch((err) => {
      console.error('benchmark run failed', err)
      dispatch({ type: 'RUN_FINISH', status: 'error' })
    })
  }, [state.cases, state.models, state.judge, state.framework, state.scoringMode])

  const cancelRun = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const saveCurrentRun = useCallback(
    (name?: string) => {
      const results = Object.values(state.results)
      if (!results.length) return
      const caseCount = new Set(results.map((r) => r.caseId)).size
      const modelCount = new Set(results.map((r) => r.modelId)).size
      const run: SavedRun = {
        id: uid('run'),
        name: name?.trim() || `${state.framework.name} — ${new Date().toLocaleString()}`,
        savedAt: new Date().toISOString(),
        frameworkName: state.framework.name,
        caseCount,
        modelCount,
        passRate: overallPassRate(results),
        results,
      }
      dispatch({ type: 'SAVE_RUN', run })
    },
    [state.results, state.framework],
  )

  const deleteRun = useCallback((id: string) => dispatch({ type: 'DELETE_RUN', id }), [])

  const loadRun = useCallback(
    (id: string) => {
      const run = state.savedRuns.find((r) => r.id === id)
      if (run) dispatch({ type: 'LOAD_RESULTS', results: run.results, page: 'dashboard' })
    },
    [state.savedRuns],
  )

  const loadSampleResults = useCallback(() => {
    dispatch({ type: 'LOAD_RESULTS', results: sampleResults(), page: 'dashboard' })
  }, [])

  const blockers = useMemo(() => {
    const out: string[] = []
    if (state.cases.length === 0) out.push('Upload a snapshot to load benchmark cases.')
    const validModels = state.models.filter((m) => m.baseUrl && m.model && m.apiKey)
    if (validModels.length === 0) out.push('Add at least one model under test (base URL, model id, and API key).')
    
    // Only require judge if using LLM or both modes
    if (state.scoringMode === 'llm' || state.scoringMode === 'both') {
      if (!state.judge.baseUrl || !state.judge.model || !state.judge.apiKey)
        out.push('Configure the judge model (base URL, model id, and API key).')
    }
    return out
  }, [state.cases, state.models, state.judge, state.scoringMode])

  const value: BenchContextValue = {
    ...state,
    setPage: useCallback((page) => dispatch({ type: 'SET_PAGE', page }), []),
    setFramework: useCallback(
      (framework, customManifestName) => dispatch({ type: 'SET_FRAMEWORK', framework, customManifestName }),
      [],
    ),
    setCases: useCallback((cases, fileName) => dispatch({ type: 'SET_CASES', cases, fileName }), []),
    clearCases: useCallback(() => dispatch({ type: 'CLEAR_CASES' }), []),
    addModel: useCallback(() => dispatch({ type: 'ADD_MODEL' }), []),
    updateModel: useCallback((id, patch) => dispatch({ type: 'UPDATE_MODEL', id, patch }), []),
    removeModel: useCallback((id) => dispatch({ type: 'REMOVE_MODEL', id }), []),
    updateJudge: useCallback((patch) => dispatch({ type: 'UPDATE_JUDGE', patch }), []),
    setScoringMode: useCallback((mode) => dispatch({ type: 'SET_SCORING_MODE', mode }), []),
    startRun,
    cancelRun,
    saveCurrentRun,
    deleteRun,
    loadRun,
    loadSampleResults,
    blockers,
  }

  return <BenchContext.Provider value={value}>{children}</BenchContext.Provider>
}

export function useBench(): BenchContextValue {
  const ctx = useContext(BenchContext)
  if (!ctx) throw new Error('useBench must be used within <BenchProvider>')
  return ctx
}
