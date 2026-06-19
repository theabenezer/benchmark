import { useState } from 'react'
import {
  Stack,
  TextInput,
  PasswordInput,
  Button,
  FileUploader,
  RadioButtonGroup,
  RadioButton,
  InlineNotification,
  Tile,
  Table,
  TableHead,
  TableRow,
  TableHeader,
  TableBody,
  TableCell,
  TableContainer,
  Toggle,
  NumberInput,
  TextArea,
  Tag,
} from '@carbon/react'
import { Application } from '@carbon/icons-react'
import { useBench } from '../state/store'
import { BUILT_IN_FRAMEWORKS, getBuiltInFramework, frameworkFromManifest } from '../lib/frameworks/registry'
import type { ScoringMode } from '../lib/runner'

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(fr.error)
    fr.readAsText(file)
  })
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

export default function ConfigurePage() {
  const {
    framework,
    setFramework,
    cases,
    snapshotFileName,
    setCases,
    clearCases,
    customManifestName,
    models,
    addModel,
    updateModel,
    removeModel,
    judge,
    updateJudge,
    scoringMode,
    setScoringMode,
    blockers,
    startRun,
    setPage,
  } = useBench()

  const [mode, setMode] = useState<string>(
    BUILT_IN_FRAMEWORKS.some((f) => f.id === framework.id) ? framework.id : 'custom',
  )
  const [snapErr, setSnapErr] = useState<string | null>(null)
  const [manifestErr, setManifestErr] = useState<string | null>(null)

  async function onSnapshot(e: React.SyntheticEvent<HTMLElement>) {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
      const raw = JSON.parse(await readText(file))
      const parsed = framework.parseSnapshot(raw, file.name)
      setCases(parsed, file.name)
      setSnapErr(null)
    } catch (err: any) {
      clearCases()
      setSnapErr(err?.message ? String(err.message) : String(err))
    }
  }

  async function onManifest(e: React.SyntheticEvent<HTMLElement>) {
    const file = (e.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
      const manifest = JSON.parse(await readText(file))
      const fw = frameworkFromManifest(manifest)
      setFramework(fw, file.name)
      setManifestErr(null)
      // a snapshot loaded under a different field-mapping must be re-uploaded
      if (cases.length) clearCases()
    } catch (err: any) {
      setManifestErr(err?.message ? String(err.message) : String(err))
    }
  }

  function onModeChange(next: string) {
    setMode(next)
    if (next === 'custom') {
      setManifestErr(null)
      return
    }
    const fw = getBuiltInFramework(next)
    if (fw) {
      setFramework(fw)
      if (cases.length) clearCases()
    }
  }

  return (
    <Stack gap={8}>
      {/* 1. Framework */}
      <section className="section">
        <h2 className="section__title">1 · Benchmark framework</h2>
        <p className="section__desc">
          Upload benchmark input for a built-in framework, or upload a custom framework manifest to
          remap fields and change the judge's scoring instructions.
        </p>
        <Stack gap={5}>
          <RadioButtonGroup
            name="framework-mode"
            legendText="Framework"
            valueSelected={mode}
            onChange={(v) => onModeChange(String(v))}
          >
            {BUILT_IN_FRAMEWORKS.map((f) => (
              <RadioButton key={f.id} labelText={f.name} value={f.id} id={`fw-${f.id}`} />
            ))}
            <RadioButton labelText="Custom framework (upload manifest)" value="custom" id="fw-custom" />
          </RadioButtonGroup>

          {mode !== 'custom' && <p className="section__desc">{framework.description}</p>}

          {mode === 'custom' && (
            <>
              <FileUploader
                accept={['.json']}
                buttonLabel="Add manifest"
                labelTitle="Custom framework manifest (.json)"
                labelDescription="A JSON manifest: { id, name, fields:{prompt,reference,...}, judgeSystemPrompt }"
                filenameStatus="edit"
                onChange={onManifest}
              />
              {customManifestName && (
                <p className="section__desc">
                  Active framework: <strong>{framework.name}</strong> ({customManifestName})
                </p>
              )}
              {manifestErr && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  title="Couldn't load manifest"
                  subtitle={manifestErr}
                  hideCloseButton
                />
              )}
            </>
          )}

          <FileUploader
            accept={['.json']}
            buttonLabel="Add snapshot"
            labelTitle={`Snapshot for: ${framework.name}`}
            labelDescription={`JSON input for the ${framework.name} framework.`}
            filenameStatus="edit"
            onChange={onSnapshot}
          />
          {snapErr && (
            <InlineNotification
              kind="error"
              lowContrast
              title="Couldn't parse snapshot"
              subtitle={snapErr}
              hideCloseButton
            />
          )}
          {cases.length > 0 && (
            <Tile>
              <p>
                Loaded <strong>{cases.length}</strong> cases
                {snapshotFileName ? ` from ${snapshotFileName}` : ''}.
              </p>
              <TableContainer title="Preview" description="First 5 cases">
                <Table size="sm">
                  <TableHead>
                    <TableRow>
                      <TableHeader>ID</TableHeader>
                      <TableHeader>Prompt</TableHeader>
                      <TableHeader>Has reference</TableHeader>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {cases.slice(0, 5).map((c) => (
                      <TableRow key={c.id}>
                        <TableCell>{c.id}</TableCell>
                        <TableCell>{truncate(c.prompt, 90)}</TableCell>
                        <TableCell>{c.reference ? 'Yes' : 'No'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            </Tile>
          )}
        </Stack>
      </section>

      {/* 2. Models under test */}
      <section className="section">
        <h2 className="section__title">2 · Models under test</h2>
        <p className="section__desc">
          Add any OpenAI-compatible endpoint. Keys are kept in memory only — never saved to disk or
          logged. (Other config is remembered per browser, without keys.)
        </p>
        <Stack gap={3}>
          {models.map((m) => (
            <Tile key={m.id}>
              <Stack gap={4}>
                <div className="model-row">
                  <TextInput
                    id={`label-${m.id}`}
                    labelText="Display name"
                    value={m.label}
                    onChange={(e) => updateModel(m.id, { label: e.target.value })}
                  />
                  <TextInput
                    id={`base-${m.id}`}
                    labelText="Base URL"
                    placeholder="https://api.openai.com/v1"
                    value={m.baseUrl}
                    onChange={(e) => updateModel(m.id, { baseUrl: e.target.value })}
                  />
                  <TextInput
                    id={`model-${m.id}`}
                    labelText="Model id"
                    placeholder="gpt-4o-mini"
                    value={m.model}
                    onChange={(e) => updateModel(m.id, { model: e.target.value })}
                  />
                  <PasswordInput
                    id={`key-${m.id}`}
                    labelText="API key"
                    value={m.apiKey}
                    onChange={(e) => updateModel(m.id, { apiKey: e.target.value })}
                  />
                  <Button
                    kind="ghost"
                    size="md"
                    disabled={models.length <= 1}
                    onClick={() => removeModel(m.id)}
                  >
                    Remove
                  </Button>
                </div>

                {/* Agent controls */}
                <div style={{ borderTop: '1px solid var(--cds-border-subtle)', paddingTop: '1rem' }}>
                  <Toggle
                    id={`agent-toggle-${m.id}`}
                    labelText="Evaluate as agent"
                    labelA="Single-shot"
                    labelB="Agent"
                    size="sm"
                    toggled={!!m.agent?.enabled}
                    onToggle={(checked) =>
                      updateModel(m.id, {
                        agent: checked
                          ? {
                              enabled: true,
                              maxSteps: m.agent?.maxSteps ?? 8,
                              toolset: 'itbench-offline',
                              systemPrompt: m.agent?.systemPrompt ?? framework.defaultAgentSystemPrompt,
                            }
                          : {
                              enabled: false,
                              maxSteps: m.agent?.maxSteps ?? 8,
                              toolset: m.agent?.toolset ?? 'itbench-offline',
                              systemPrompt: m.agent?.systemPrompt,
                            },
                      })
                    }
                  />

                  {m.agent?.enabled && (
                    <Stack gap={3} style={{ marginTop: '1rem' }}>
                      <NumberInput
                        id={`agent-maxsteps-${m.id}`}
                        label="Max steps"
                        min={1}
                        step={1}
                        value={m.agent.maxSteps}
                        invalid={m.agent.maxSteps < 1}
                        invalidText="Max steps must be at least 1."
                        helperText="Tool-calling rounds before the agent must answer."
                        onChange={(_, { value }) =>
                          updateModel(m.id, { agent: { ...m.agent!, maxSteps: Number(value) } })
                        }
                      />
                      <TextArea
                        id={`agent-prompt-${m.id}`}
                        labelText="Agent system prompt"
                        rows={4}
                        value={m.agent.systemPrompt ?? ''}
                        helperText="Instructions for the agent loop. Leave empty to use framework default."
                        onChange={(e) =>
                          updateModel(m.id, {
                            agent: { ...m.agent!, systemPrompt: e.target.value },
                          })
                        }
                      />
                      <div>
                        <Tag type="cool-gray" size="md" renderIcon={Application}>
                          Offline: ITBench tools
                        </Tag>
                      </div>
                    </Stack>
                  )}
                </div>
              </Stack>
            </Tile>
          ))}
          <div>
            <Button kind="tertiary" onClick={addModel}>
              Add model
            </Button>
          </div>
        </Stack>
      </section>

      {/* 3. Scoring mode */}
      <section className="section">
        <h2 className="section__title">3 · Scoring mode</h2>
        <p className="section__desc">
          Choose how to score each model's answer against the reference ground truth.
        </p>
        <Stack gap={5}>
          <RadioButtonGroup
            name="scoring-mode"
            legendText="Scoring method"
            valueSelected={scoringMode}
            onChange={(v) => setScoringMode(v as ScoringMode)}
          >
            <RadioButton
              labelText="LLM judge"
              value="llm"
              id="scoring-llm"
            />
            <RadioButton
              labelText="Deterministic"
              value="deterministic"
              id="scoring-deterministic"
            />
            <RadioButton
              labelText="Both"
              value="both"
              id="scoring-both"
            />
          </RadioButtonGroup>

          {scoringMode === 'llm' && (
            <p className="section__desc" style={{ marginTop: '-0.5rem' }}>
              <strong>LLM judge:</strong> A second LLM scores each answer by comparing it to the reference.
              Non-deterministic but flexible. Requires a judge model configured below.
            </p>
          )}
          {scoringMode === 'deterministic' && (
            <p className="section__desc" style={{ marginTop: '-0.5rem' }}>
              <strong>Deterministic scoring:</strong> Compares your model's fault graph to ITBench's ground truth
              using set/graph-overlap math — no judge model needed, fully reproducible, fully auditable.
            </p>
          )}
          {scoringMode === 'both' && (
            <p className="section__desc" style={{ marginTop: '-0.5rem' }}>
              <strong>Both modes:</strong> Runs deterministic scoring AND the LLM judge, showing both scores
              for comparison. Requires a judge model configured below.
            </p>
          )}
        </Stack>
      </section>

      {/* 4. Judge */}
      <section className="section">
        <h2 className="section__title">4 · Judge model (LLM-as-judge)</h2>
        <p className="section__desc">
          {scoringMode === 'deterministic'
            ? 'Not used in deterministic mode, but you can still configure it for future runs.'
            : "The judge scores each model's answer against the reference. Use your strongest reasoning model here for the most reliable grades."}
        </p>
        <div className="model-row" style={{ opacity: scoringMode === 'deterministic' ? 0.6 : 1 }}>
          <TextInput
            id="judge-label"
            labelText="Display name"
            value={judge.label}
            onChange={(e) => updateJudge({ label: e.target.value })}
            disabled={scoringMode === 'deterministic'}
          />
          <TextInput
            id="judge-base"
            labelText="Base URL"
            placeholder="https://api.openai.com/v1"
            value={judge.baseUrl}
            onChange={(e) => updateJudge({ baseUrl: e.target.value })}
            disabled={scoringMode === 'deterministic'}
          />
          <TextInput
            id="judge-model"
            labelText="Model id"
            placeholder="gpt-4o"
            value={judge.model}
            onChange={(e) => updateJudge({ model: e.target.value })}
            disabled={scoringMode === 'deterministic'}
          />
          <PasswordInput
            id="judge-key"
            labelText="API key"
            value={judge.apiKey}
            onChange={(e) => updateJudge({ apiKey: e.target.value })}
            disabled={scoringMode === 'deterministic'}
          />
          <span />
        </div>
      </section>

      {/* 5. Launch */}
      <section className="section">
        {blockers.length > 0 ? (
          <InlineNotification
            kind="warning"
            lowContrast
            title="Before you can run"
            subtitle={blockers.join(' ')}
            hideCloseButton
          />
        ) : (
          <InlineNotification
            kind="success"
            lowContrast
            title="Ready"
            subtitle={`${cases.length} cases × ${models.length} model(s), judged by ${judge.label}.`}
            hideCloseButton
          />
        )}
        <div style={{ marginTop: '1rem', display: 'flex', gap: '1rem' }}>
          <Button
            disabled={blockers.length > 0}
            onClick={() => {
              startRun()
              setPage('run')
            }}
          >
            Start benchmark
          </Button>
        </div>
      </section>
    </Stack>
  )
}
