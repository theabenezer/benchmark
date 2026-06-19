import { Modal } from '@carbon/react'
import type { CaseResult } from '../types'

interface RationaleModalProps {
  result: CaseResult | null
  onClose: () => void
}

export default function RationaleModal({ result, onClose }: RationaleModalProps) {
  if (!result || !result.rationale) return null

  return (
    <Modal
      open={!!result}
      passiveModal
      size="md"
      hasScrollingContent
      modalLabel={`${result.modelLabel} · ${result.caseId}`}
      modalHeading="Judge's rationale"
      aria-label="Judge's rationale"
      onRequestClose={onClose}
    >
      <p style={{ whiteSpace: 'pre-wrap', lineHeight: '1.6' }}>{result.rationale}</p>
    </Modal>
  )
}

// Made with Bob
