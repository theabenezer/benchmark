import { MeterChart } from '@carbon/charts-react'
import { type MeterChartOptions, type ChartTabularData } from '@carbon/charts'

/** Meter chart: overall pass rate with success / warning / danger bands. */
export default function PassRateMeter({ passRate }: { passRate: number }) {
  const data: ChartTabularData = [{ group: 'Pass rate', value: Math.round(passRate) }]

  const options: MeterChartOptions = {
    title: 'Overall pass rate',
    meter: {
      peak: 100,
      status: {
        ranges: [
          { range: [0, 50], status: 'danger' },
          { range: [50, 75], status: 'warning' },
          { range: [75, 100], status: 'success' },
        ],
      },
    },
    height: '120px',
  }

  return <MeterChart data={data} options={options} />
}
