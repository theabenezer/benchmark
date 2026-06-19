import { Modal, Accordion, AccordionItem, CodeSnippet, Tag } from '@carbon/react'
import { ChevronRight, Bot } from '@carbon/icons-react'
import type { CaseResult } from '../types'

interface TrajectoryModalProps {
  result: CaseResult | null
  onClose: () => void
}

export default function TrajectoryModal({ result, onClose }: TrajectoryModalProps) {
  if (!result || !result.trajectory) return null

  const { trajectory } = result
  const distinctTools = Array.from(
    new Set(trajectory.steps.map((s) => s.toolName).filter(Boolean))
  )

  return (
    <Modal
      open={!!result}
      passiveModal
      size="lg"
      modalLabel={`${result.modelLabel} · ${result.caseId}`}
      modalHeading="Agent trajectory"
      onRequestClose={onClose}
    >
      <p style={{ marginBottom: '1rem' }}>
        {trajectory.metrics.stepsUsed} steps · tools:{' '}
        {distinctTools.length > 0 ? distinctTools.join(', ') : 'none'}
      </p>
      <Accordion align="end">
        {trajectory.steps.map((step) => (
          <AccordionItem
            key={step.index}
            open={step.index === 0}
            title={
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Bot size={16} />
                Step {step.index + 1}
                {step.toolName && (
                  <>
                    {' · '}
                    <Tag type="outline" size="sm">
                      {step.toolName}
                    </Tag>
                  </>
                )}
                {step.error && (
                  <Tag type="red" size="sm">
                    Error
                  </Tag>
                )}
              </span>
            }
          >
            {step.assistantContent != null && (
              <>
                <p style={{ marginBottom: '0.5rem', fontWeight: 600 }}>Assistant</p>
                <CodeSnippet type="multi" feedback="Copied to clipboard">
                  {step.assistantContent}
                </CodeSnippet>
              </>
            )}
            {step.toolName && (
              <>
                <p style={{ marginTop: '1rem', marginBottom: '0.5rem', fontWeight: 600 }}>
                  Tool call
                </p>
                <CodeSnippet type="multi" feedback="Copied to clipboard">
                  {JSON.stringify(step.args, null, 2)}
                </CodeSnippet>
                <p
                  style={{
                    marginTop: '1rem',
                    marginBottom: '0.5rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                  }}
                >
                  <ChevronRight size={16} /> Observation
                </p>
                <CodeSnippet type="multi" feedback="Copied to clipboard">
                  {step.observation}
                </CodeSnippet>
              </>
            )}
            {step.error && (
              <p style={{ marginTop: '1rem', color: 'var(--cds-text-error)' }}>
                Error: {step.error}
              </p>
            )}
          </AccordionItem>
        ))}
      </Accordion>
      {trajectory.steps.length === 0 && (
        <p style={{ fontStyle: 'italic', color: 'var(--cds-text-secondary)' }}>
          No steps were recorded for this answer.
        </p>
      )}
    </Modal>
  )
}

// Made with Bob
