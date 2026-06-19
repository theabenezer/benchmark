import { useMemo, useState } from 'react'
import {
  Tile,
  Button,
  Table,
  TableHead,
  TableRow,
  TableHeader,
  TableBody,
  TableCell,
  TableContainer,
  InlineNotification,
  Tag,
  IconButton,
} from '@carbon/react'
import { Save, DocumentExport, Download, View } from '@carbon/icons-react'
import { useBench } from '../state/store'
import { summarizeResults, overallPassRate } from '../lib/summary'
import { resultsToJson, resultsToCsv, downloadFile, slug } from '../lib/exporters'
import type { CaseResult } from '../types'
import Leaderboard from '../components/Leaderboard'
import ScoreChart from '../components/ScoreChart'
import PassRateMeter from '../components/PassRateMeter'
import StatusIndicator from '../components/StatusIndicator'
import BreakdownChart from '../components/BreakdownChart'
import TrajectoryModal from '../components/TrajectoryModal'
import RationaleModal from '../components/RationaleModal'

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

export default function DashboardPage() {
  const { results, runStatus, setPage, saveCurrentRun, loadSampleResults, framework } = useBench()
  const [saved, setSaved] = useState(false)
  const [openResult, setOpenResult] = useState<CaseResult | null>(null)
  const [rationaleResult, setRationaleResult] = useState<CaseResult | null>(null)

  const allResults = useMemo(() => Object.values(results), [results])
  const summaries = useMemo(() => summarizeResults(allResults), [allResults])
  const passRate = useMemo(() => overallPassRate(allResults), [allResults])
  const hasBreakdown = useMemo(() => allResults.some(r => r.breakdown != null), [allResults])
  const hasAgentResults = useMemo(() => allResults.some(r => r.mode === 'agent'), [allResults])

  if (allResults.length === 0) {
    return (
      <Tile>
        <h2 className="section__title">No results yet</h2>
        <p className="section__desc">
          Run a benchmark to populate the dashboard — or load sample results to preview it.
        </p>
        <div style={{ display: 'flex', gap: '1rem' }}>
          <Button onClick={() => setPage('configure')}>Go to Configure</Button>
          <Button kind="tertiary" onClick={loadSampleResults}>
            Load sample results
          </Button>
        </div>
      </Tile>
    )
  }

  const caseCount = new Set(allResults.map((r) => r.caseId)).size
  const baseName = slug(`${framework.name}-${caseCount}cases`)

  function exportJson() {
    downloadFile(
      `${baseName}.json`,
      resultsToJson(allResults, summaries, { exportedAt: new Date().toISOString(), framework: framework.name }),
      'application/json',
    )
  }
  function exportCsv() {
    downloadFile(`${baseName}.csv`, resultsToCsv(allResults), 'text/csv')
  }
  function onSave() {
    saveCurrentRun()
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  return (
    <section className="section">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: '1rem',
        }}
      >
        <div>
          <h2 className="section__title">Results dashboard</h2>
          <p className="section__desc">
            {runStatus === 'running' ? 'Updating live as the benchmark runs…' : 'Benchmark complete.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Button kind="tertiary" size="md" renderIcon={Save} onClick={onSave}>
            Save run
          </Button>
          <Button kind="ghost" size="md" renderIcon={DocumentExport} onClick={exportJson}>
            Export JSON
          </Button>
          <Button kind="ghost" size="md" renderIcon={Download} onClick={exportCsv}>
            Export CSV
          </Button>
          <Button kind="ghost" size="md" onClick={() => setPage('history')}>
            Saved runs
          </Button>
        </div>
      </div>

      {saved && (
        <div style={{ margin: '0.5rem 0 1rem' }}>
          <InlineNotification
            kind="success"
            lowContrast
            title="Run saved"
            subtitle="Find it under Saved runs."
            hideCloseButton
          />
        </div>
      )}

      <div className="tile-grid" style={{ margin: '1.5rem 0 2rem' }}>
        <Tile>
          <div className="chart-card" style={{ border: 'none', padding: 0 }}>
            <PassRateMeter passRate={passRate} />
          </div>
        </Tile>
        <Tile>
          <div className="stat">
            <span className="stat__value">{summaries.length}</span>
            <span className="stat__label">Models compared</span>
          </div>
        </Tile>
        <Tile>
          <div className="stat">
            <span className="stat__value">{caseCount}</span>
            <span className="stat__label">Benchmark cases</span>
          </div>
        </Tile>
        <Tile>
          <div className="stat">
            <span className="stat__value">{allResults.length}</span>
            <span className="stat__label">Judged answers</span>
          </div>
        </Tile>
      </div>

      <div style={{ marginBottom: '2rem' }}>
        <Leaderboard summaries={summaries} />
      </div>

      <div className="chart-card" style={{ marginBottom: '2rem' }}>
        <ScoreChart summaries={summaries} />
      </div>

      {hasBreakdown && (
        <div style={{ marginBottom: '2rem' }}>
          <BreakdownChart summaries={summaries} />
        </div>
      )}

      <TableContainer
        title="Per-answer detail"
        description="Every model's answer to every case, with the judge's score and rationale"
      >
        <Table size="sm">
          <TableHead>
            <TableRow>
              <TableHeader>Case</TableHeader>
              <TableHeader>Model</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader>Score</TableHeader>
              {hasBreakdown && (
                <>
                  <TableHeader>Loc</TableHeader>
                  <TableHeader>Prop</TableHeader>
                  <TableHeader>Rem</TableHeader>
                </>
              )}
              {hasAgentResults && (
                <>
                  <TableHeader>Steps</TableHeader>
                  <TableHeader>Tools</TableHeader>
                </>
              )}
              <TableHeader>Latency</TableHeader>
              <TableHeader>Rationale</TableHeader>
              <TableHeader />
            </TableRow>
          </TableHead>
          <TableBody>
            {allResults.map((r) => {
              const toolNames = r.trajectory?.steps
                .map(s => s.toolName)
                .filter((name): name is string => !!name)
              const distinctTools = toolNames ? Array.from(new Set(toolNames)) : []
              
              return (
                <TableRow key={r.key}>
                  <TableCell>{r.caseId}</TableCell>
                  <TableCell>{r.modelLabel}</TableCell>
                  <TableCell>
                    <span className="status-cell">
                      <StatusIndicator r={r} />
                    </span>
                  </TableCell>
                  <TableCell>{r.score != null ? r.score : '—'}</TableCell>
                  {hasBreakdown && (
                    <>
                      <TableCell>{r.breakdown?.localization != null ? r.breakdown.localization : '—'}</TableCell>
                      <TableCell>{r.breakdown?.propagation != null ? r.breakdown.propagation : '—'}</TableCell>
                      <TableCell>{r.breakdown?.remediation != null ? r.breakdown.remediation : '—'}</TableCell>
                    </>
                  )}
                  {hasAgentResults && (
                    <>
                      <TableCell style={{ textAlign: 'right' }}>
                        {r.agentMetrics?.stepsUsed ?? '—'}
                      </TableCell>
                      <TableCell>
                        {distinctTools.length > 0 ? (
                          <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                            {distinctTools.slice(0, 3).map((tool, i) => (
                              <Tag key={i} type="outline" size="sm">
                                {tool}
                              </Tag>
                            ))}
                            {distinctTools.length > 3 && (
                              <Tag type="outline" size="sm">
                                +{distinctTools.length - 3}
                              </Tag>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                    </>
                  )}
                  <TableCell>{r.latencyMs != null ? `${r.latencyMs} ms` : '—'}</TableCell>
                  <TableCell>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span style={{ flex: 1 }}>{r.error ? r.error : truncate(r.rationale ?? '', 120)}</span>
                      {r.rationale && r.rationale.length > 120 && (
                        <IconButton
                          kind="ghost"
                          size="sm"
                          align="left"
                          label="View full rationale"
                          onClick={() => setRationaleResult(r)}
                        >
                          <View />
                        </IconButton>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <IconButton
                      kind="ghost"
                      size="sm"
                      align="left"
                      label={
                        r.trajectory?.steps.length
                          ? 'View trajectory'
                          : 'No trajectory (single-shot)'
                      }
                      disabled={!r.trajectory?.steps.length}
                      onClick={() => setOpenResult(r)}
                    >
                      <View />
                    </IconButton>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <TrajectoryModal result={openResult} onClose={() => setOpenResult(null)} />
      <RationaleModal result={rationaleResult} onClose={() => setRationaleResult(null)} />
    </section>
  )
}
