import { GroupedBarChart } from '@carbon/charts-react'
import { ScaleTypes, type BarChartOptions, type ChartTabularData } from '@carbon/charts'
import type { ModelSummary } from '../types'

/** Grouped bar: average score and pass rate per model. */
export default function ScoreChart({ summaries }: { summaries: ModelSummary[] }) {
  const data: ChartTabularData = summaries.flatMap((s) => [
    { group: s.modelLabel, key: 'Avg score', value: Math.round(s.avgScore) },
    { group: s.modelLabel, key: 'Pass rate', value: Math.round(s.passRate) },
  ])

  const options: BarChartOptions = {
    title: 'Average score and pass rate by model',
    axes: {
      left: { mapsTo: 'value', title: 'Score / %', domain: [0, 100] },
      bottom: { mapsTo: 'key', scaleType: ScaleTypes.LABELS },
    },
    height: '360px',
  }

  return <GroupedBarChart data={data} options={options} />
}
