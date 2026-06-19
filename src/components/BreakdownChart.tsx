import { StackedBarChart } from '@carbon/charts-react'
import type { StackedBarChartOptions } from '@carbon/charts'
import type { ModelSummary } from '../types'

interface BreakdownChartProps {
  summaries: ModelSummary[]
}

export default function BreakdownChart({ summaries }: BreakdownChartProps) {
  // Filter summaries that have breakdown data
  const summariesWithBreakdown = summaries.filter(s =>
    s.avgLocalization != null &&
    s.avgPropagation != null &&
    s.avgRemediation != null
  )

  if (summariesWithBreakdown.length === 0) {
    return null
  }

  // Transform data for stacked bar chart
  const data = summariesWithBreakdown.flatMap(s => [
    { group: 'Localization', key: s.modelLabel, value: Math.round(s.avgLocalization || 0) },
    { group: 'Propagation', key: s.modelLabel, value: Math.round(s.avgPropagation || 0) },
    { group: 'Remediation', key: s.modelLabel, value: Math.round(s.avgRemediation || 0) },
  ])

  const options: StackedBarChartOptions = {
    title: 'Score breakdown by metric',
    axes: {
      left: {
        mapsTo: 'value',
        stacked: true,
        title: 'Score',
      },
      bottom: {
        mapsTo: 'key',
        scaleType: 'labels' as any,
        title: 'Model',
      },
    },
    height: '400px',
    legend: {
      alignment: 'center' as any,
    },
    toolbar: {
      enabled: false,
    },
  }

  return (
    <div className="chart-card">
      <StackedBarChart data={data} options={options} />
    </div>
  )
}

// Made with Bob
