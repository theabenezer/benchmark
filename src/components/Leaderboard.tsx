import {
  DataTable,
  Table,
  TableHead,
  TableRow,
  TableHeader,
  TableBody,
  TableCell,
  TableContainer,
} from '@carbon/react'
import type { ModelSummary } from '../types'

const headers = [
  { key: 'rank', header: 'Rank' },
  { key: 'model', header: 'Model' },
  { key: 'avgScore', header: 'Avg score' },
  { key: 'passRate', header: 'Pass rate' },
  { key: 'latency', header: 'Avg latency' },
  { key: 'count', header: 'Cases' },
]

export default function Leaderboard({ summaries }: { summaries: ModelSummary[] }) {
  const rows = summaries.map((s, i) => ({
    id: s.modelId,
    rank: String(i + 1),
    model: s.modelLabel,
    avgScore: s.avgScore.toFixed(1),
    passRate: `${s.passRate.toFixed(0)}%`,
    latency: `${Math.round(s.avgLatencyMs)} ms`,
    count: String(s.count),
  }))

  return (
    <DataTable rows={rows} headers={headers} isSortable>
      {({ rows, headers, getHeaderProps, getRowProps, getTableProps }) => (
        <TableContainer title="Leaderboard" description="Ranked by average judge score">
          <Table {...getTableProps()}>
            <TableHead>
              <TableRow>
                {headers.map((header) => {
                  const { key, ...rest } = getHeaderProps({ header })
                  return (
                    <TableHeader key={header.key} {...rest}>
                      {header.header}
                    </TableHeader>
                  )
                })}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => {
                const { key, ...rest } = getRowProps({ row })
                return (
                  <TableRow key={row.id} {...rest}>
                    {row.cells.map((cell) => (
                      <TableCell key={cell.id}>{cell.value}</TableCell>
                    ))}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </DataTable>
  )
}
