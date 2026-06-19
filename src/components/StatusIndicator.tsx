import { Tag, InlineLoading } from '@carbon/react'
import type { CaseResult } from '../types'

/**
 * Status for a single (case × model) job. Always pairs a colour with a text
 * label, so severity is never conveyed by colour alone (a11y for on-call-grade
 * status, per Carbon guidance).
 */
export default function StatusIndicator({ r }: { r?: CaseResult }) {
  const status = r?.status ?? 'pending'

  if (status === 'pending') {
    return (
      <Tag type="gray" size="sm">
        Queued
      </Tag>
    )
  }
  if (status === 'running') {
    return <InlineLoading status="active" description="Running…" />
  }
  if (status === 'failed') {
    return (
      <Tag type="red" size="sm">
        Error
      </Tag>
    )
  }
  // succeeded
  if (r?.pass) {
    return (
      <Tag type="green" size="sm">
        {`Pass · ${Math.round(r.score ?? 0)}`}
      </Tag>
    )
  }
  return (
    <Tag type="cool-gray" size="sm">
      {`Below · ${Math.round(r?.score ?? 0)}`}
    </Tag>
  )
}
