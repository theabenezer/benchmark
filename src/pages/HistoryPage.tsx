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
} from '@carbon/react'
import { useBench } from '../state/store'
import { summarizeResults } from '../lib/summary'
import { resultsToJson, resultsToCsv, downloadFile, slug } from '../lib/exporters'

export default function HistoryPage() {
  const { savedRuns, loadRun, deleteRun, setPage } = useBench()

  if (savedRuns.length === 0) {
    return (
      <Tile>
        <h2 className="section__title">No saved runs</h2>
        <p className="section__desc">
          After a benchmark finishes, use <strong>Save run</strong> on the Dashboard to keep it here.
          Saved runs persist in this browser.
        </p>
        <Button onClick={() => setPage('dashboard')}>Go to Dashboard</Button>
      </Tile>
    )
  }

  return (
    <section className="section">
      <h2 className="section__title">Saved runs</h2>
      <p className="section__desc">
        {savedRuns.length} saved run{savedRuns.length === 1 ? '' : 's'}, stored in this browser. Load one
        to view it on the Dashboard, or export it.
      </p>

      <TableContainer title="History" description="Saved benchmark runs">
        <Table size="md">
          <TableHead>
            <TableRow>
              <TableHeader>Name</TableHeader>
              <TableHeader>Saved</TableHeader>
              <TableHeader>Framework</TableHeader>
              <TableHeader>Models</TableHeader>
              <TableHeader>Cases</TableHeader>
              <TableHeader>Pass rate</TableHeader>
              <TableHeader>Actions</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {savedRuns.map((run) => (
              <TableRow key={run.id}>
                <TableCell>{run.name}</TableCell>
                <TableCell>{new Date(run.savedAt).toLocaleString()}</TableCell>
                <TableCell>{run.frameworkName}</TableCell>
                <TableCell>{run.modelCount}</TableCell>
                <TableCell>{run.caseCount}</TableCell>
                <TableCell>{`${run.passRate.toFixed(0)}%`}</TableCell>
                <TableCell>
                  <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
                    <Button size="sm" kind="ghost" onClick={() => loadRun(run.id)}>
                      Load
                    </Button>
                    <Button
                      size="sm"
                      kind="ghost"
                      onClick={() =>
                        downloadFile(
                          `${slug(run.name)}.json`,
                          resultsToJson(run.results, summarizeResults(run.results), {
                            savedAt: run.savedAt,
                            framework: run.frameworkName,
                          }),
                          'application/json',
                        )
                      }
                    >
                      JSON
                    </Button>
                    <Button
                      size="sm"
                      kind="ghost"
                      onClick={() => downloadFile(`${slug(run.name)}.csv`, resultsToCsv(run.results), 'text/csv')}
                    >
                      CSV
                    </Button>
                    <Button size="sm" kind="danger--ghost" onClick={() => deleteRun(run.id)}>
                      Delete
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </section>
  )
}
