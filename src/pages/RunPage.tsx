import { useMemo } from 'react'
import {
  Button,
  ProgressBar,
  Table,
  TableHead,
  TableRow,
  TableHeader,
  TableBody,
  TableCell,
  TableContainer,
  Tile,
} from '@carbon/react'
import { useBench } from '../state/store'
import { resultKey } from '../lib/runner'
import StatusIndicator from '../components/StatusIndicator'

export default function RunPage() {
  const { cases, models, results, runStatus, cancelRun, setPage } = useBench()

  const jobs = useMemo(
    () => cases.flatMap((c) => models.map((m) => ({ c, m, key: resultKey(m.id, c.id) }))),
    [cases, models],
  )

  const total = jobs.length
  const done = jobs.filter((j) => {
    const r = results[j.key]
    return r && (r.status === 'succeeded' || r.status === 'failed')
  }).length
  const passes = Object.values(results).filter((r) => r.pass).length
  const errors = Object.values(results).filter((r) => r.status === 'failed').length

  if (runStatus === 'idle') {
    return (
      <Tile>
        <h2 className="section__title">No run yet</h2>
        <p className="section__desc">Configure your snapshot, models, and judge, then start a benchmark.</p>
        <Button onClick={() => setPage('configure')}>Go to Configure</Button>
      </Tile>
    )
  }

  return (
    <section className="section">
      <h2 className="section__title">
        {runStatus === 'running' ? 'Running benchmark…' : runStatus === 'cancelled' ? 'Run cancelled' : 'Run complete'}
      </h2>
      <p className="section__desc">
        {done} / {total} jobs · {passes} passed · {errors} errored
      </p>

      <div style={{ maxWidth: '40rem', marginBottom: '1.5rem' }}>
        <ProgressBar
          label="Benchmark progress"
          helperText={`${done} of ${total} (case × model) jobs complete`}
          value={done}
          max={total || 1}
          status={runStatus !== 'running' && done === total ? 'finished' : 'active'}
        />
      </div>

      <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
        {runStatus === 'running' && (
          <Button kind="danger--tertiary" onClick={cancelRun}>
            Cancel run
          </Button>
        )}
        {runStatus !== 'running' && (
          <Button onClick={() => setPage('dashboard')}>View dashboard</Button>
        )}
      </div>

      <TableContainer title="Live results" description="Each model's answer to each case, scored by the judge">
        <Table size="sm">
          <TableHead>
            <TableRow>
              <TableHeader>Case</TableHeader>
              <TableHeader>Model</TableHeader>
              <TableHeader>Status</TableHeader>
              <TableHeader>Latency</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {jobs.map((j) => {
              const r = results[j.key]
              return (
                <TableRow key={j.key}>
                  <TableCell>{j.c.id}</TableCell>
                  <TableCell>{j.m.label}</TableCell>
                  <TableCell>
                    <span className="status-cell">
                      <StatusIndicator r={r} />
                    </span>
                  </TableCell>
                  <TableCell>{r?.latencyMs != null ? `${r.latencyMs} ms` : '—'}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </section>
  )
}
