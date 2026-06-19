import { useState } from 'react'
import {
  Stack,
  TextInput,
  PasswordInput,
  Button,
  FileUploader,
  TileGroup,
  RadioTile,
  DefinitionTooltip,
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

// Plain-language labels for each built-in test (decoupled from source names).
const FRAMEWORK_UI: Record<string, { title: string; blurb: string }> = {
  'itbench-sre': {
    title: 'Real IT incidents (ITBench)',
    blurb:
      'A built-in set of real Kubernetes outages; each model has to find what caused the problem, checked against the recorded answer.',
  },
  snapshot: {
    title: 'Your own questions',
    blurb: "Upload a list of questions and their expected answers, and we'll grade against them.",
  },
}

const SCORING_OPTS: Array<{ value: ScoringMode; title: string; desc: string }> = [
  {
    value: 'llm',
    title: 'AI judge',
    desc: 'A second AI reads each answer and scores it. Flexible, but results can vary slightly between runs.',
  },
  {
    value: 'deterministic',
    title: 'Exact check',
    desc: 'Code checks each answer against the correct one. Exact and repeatable, with no AI needed.',
  },
  {
    value: 'both',
    title: 'Both',
    desc: "Run both checks so you can compare the AI's scores with the exact ones, side by side.",
  },
]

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

  const judgeDisabled = scoringMode === 'deterministic'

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
      {/* Intro */}
      <section className="section">
        <h1 className="section__title" style={{ fontSize: '1.75rem' }}>
          Compare AI models
        </h1>
        <p className="section__desc">
          Put AI models side by side on the same set of questions, and see which one does best.
        </p>
        <Tile>
          <p style={{ marginBottom: '0.75rem', fontWeight: 500 }}>How it works</p>
          <ol className="how-it-works">
            <li>Pick a test and add the questions you want to ask.</li>
            <li>Add the AI models you want to compare, then run them.</li>
            <li>See the scores on a leaderboard and dig into the answers.</li>
          </ol>
        </Tile>
      </section>

      {/* 1. Choose a test */}
      <section className="section">
        <h2 className="section__title">1 · Choose a test</h2>
        <p className="section__desc">
          Start with a built-in{' '}
          <DefinitionTooltip
            openOnHover
            align="top"
            definition="Your list of questions and their expected answers, used to score each model."
          >
            test
          </DefinitionTooltip>
          , or upload your own questions.
        </p>
        <Stack gap={5}>
          <TileGroup
            name="benchmark"
            legend="Available tests"
            valueSelected={mode}
            onChange={(value) => onModeChange(String(value))}
          >
            {BUILT_IN_FRAMEWORKS.map((f) => (
              <RadioTile key={f.id} id={`fw-${f.id}`} value={f.id} className="mb-tile">
                <div className="tile-opt">
                  <span className="tile-opt__title">{FRAMEWORK_UI[f.id]?.title ?? f.name}</span>
                  <span className="tile-opt__desc">{FRAMEWORK_UI[f.id]?.blurb ?? f.description}</span>
                </div>
              </RadioTile>
            ))}
            <RadioTile id="fw-custom" value="custom" className="mb-tile">
              <div className="tile-opt">
                <span className="tile-opt__title">Custom mapping (advanced)</span>
                <span className="tile-opt__desc">
                  Already have a test set in a different format? Remap field names and grading rules to match
                  it.
                </span>
              </div>
            </RadioTile>
          </TileGroup>

          {mode === 'custom' && (
            <>
              <FileUploader
                accept={['.json']}
                buttonLabel="Upload mapping file"
                labelTitle="Custom mapping file (optional)"
                labelDescription="A JSON file that remaps field names or changes grading instructions for a test set that doesn't match the default format."
                filenameStatus="edit"
                onChange={onManifest}
              />
              {customManifestName && (
                <p className="section__desc">
                  Using mapping: <strong>{framework.name}</strong> ({customManifestName})
                </p>
              )}
              {manifestErr && (
                <InlineNotification
                  kind="error"
                  lowContrast
                  title="Couldn't load mapping file"
                  subtitle={manifestErr}
                  hideCloseButton
                />
              )}
            </>
          )}

          <FileUploader
            accept={['.json']}
            buttonLabel="Upload file"
            labelTitle="Upload your question set"
            labelDescription="A JSON file where each item has a question and its expected answer."
            filenameStatus="edit"
            onChange={onSnapshot}
          />
          {snapErr && (
            <InlineNotification
              kind="error"
              lowContrast
              title="Couldn't read that file"
              subtitle={snapErr}
              hideCloseButton
            />
          )}
          {cases.length > 0 && (
            <Tile>
              <p>
                Loaded <strong>{cases.length}</strong> questions
                {snapshotFileName ? ` from ${snapshotFileName}` : ''}.
              </p>
              <TableContainer title="Preview" description="First 5 questions">
                <Table size="sm">
                  <TableHead>
                    <TableRow>
                      <TableHeader>ID</TableHeader>
                      <TableHeader>Question</TableHeader>
                      <TableHeader>Has answer</TableHeader>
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

      {/* 2. Add models */}
      <section className="section">
        <h2 className="section__title">2 · Add models to compare</h2>
        <p className="section__desc">
          Add one or more AI models. Each model will answer every question in your test. Your keys stay in
          your browser and are only sent to the models you set up — never saved to our servers.
        </p>
        <Stack gap={4}>
          {models.map((m, idx) => (
            <Tile key={m.id}>
              <Stack gap={5}>
                <div className="card-head">
                  <strong>Model {idx + 1}</strong>
                  <Button
                    kind="ghost"
                    size="sm"
                    disabled={models.length <= 1}
                    onClick={() => removeModel(m.id)}
                  >
                    Remove
                  </Button>
                </div>

                <div className="field-grid">
                  <TextInput
                    id={`label-${m.id}`}
                    labelText="Display name"
                    placeholder="e.g. Granite 3.3"
                    helperText="A short name to tell models apart on the leaderboard."
                    value={m.label}
                    onChange={(e) => updateModel(m.id, { label: e.target.value })}
                  />
                  <TextInput
                    id={`base-${m.id}`}
                    labelText="Server address"
                    placeholder="https://api.openai.com/v1"
                    helperText="Where the model is hosted (an OpenAI-compatible URL)."
                    value={m.baseUrl}
                    onChange={(e) => updateModel(m.id, { baseUrl: e.target.value })}
                  />
                  <TextInput
                    id={`model-${m.id}`}
                    labelText="Model id"
                    placeholder="gpt-4o-mini"
                    helperText="The exact model name the server expects."
                    value={m.model}
                    onChange={(e) => updateModel(m.id, { model: e.target.value })}
                  />
                  <PasswordInput
                    id={`key-${m.id}`}
                    labelText="API key"
                    helperText="Your access key for this model."
                    value={m.apiKey}
                    onChange={(e) => updateModel(m.id, { apiKey: e.target.value })}
                  />
                </div>

                <div className="agent-block">
                  <Toggle
                    id={`agent-toggle-${m.id}`}
                    labelText="Let the model investigate before answering"
                    labelA="Answers in one go"
                    labelB="Investigates step by step"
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
                  <p className="tile-opt__desc" style={{ marginTop: '0.5rem' }}>
                    Off, the model answers right away. On, it works like an engineer — checking offline
                    tools over a few steps before answering.
                  </p>

                  {m.agent?.enabled && (
                    <Stack gap={4} style={{ marginTop: '1rem' }}>
                      <NumberInput
                        id={`agent-maxsteps-${m.id}`}
                        label="Step limit"
                        min={1}
                        step={1}
                        value={m.agent.maxSteps}
                        invalid={m.agent.maxSteps < 1}
                        invalidText="The step limit must be at least 1."
                        helperText="The most steps a model can take before it has to answer."
                        onChange={(_, { value }) =>
                          updateModel(m.id, { agent: { ...m.agent!, maxSteps: Number(value) } })
                        }
                      />
                      <TextArea
                        id={`agent-prompt-${m.id}`}
                        labelText="Agent instructions (optional)"
                        rows={3}
                        value={m.agent.systemPrompt ?? ''}
                        helperText="Leave blank to use the default for this test."
                        onChange={(e) =>
                          updateModel(m.id, { agent: { ...m.agent!, systemPrompt: e.target.value } })
                        }
                      />
                      <div>
                        <Tag type="cool-gray" size="md" renderIcon={Application}>
                          Offline practice tools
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
              Add another model
            </Button>
          </div>
        </Stack>
      </section>

      {/* 3. Grading */}
      <section className="section">
        <h2 className="section__title">3 · Choose how answers are graded</h2>
        <p className="section__desc">Pick how each model's answers get checked for correctness.</p>
        <TileGroup
          name="grading"
          legend="Grading options"
          valueSelected={scoringMode}
          onChange={(value) => setScoringMode(String(value) as ScoringMode)}
        >
          {SCORING_OPTS.map((o) => (
            <RadioTile key={o.value} id={`scoring-${o.value}`} value={o.value} className="mb-tile">
              <div className="tile-opt">
                <span className="tile-opt__title">{o.title}</span>
                <span className="tile-opt__desc">{o.desc}</span>
              </div>
            </RadioTile>
          ))}
        </TileGroup>
      </section>

      {/* 4. Judge */}
      <section className="section">
        <h2 className="section__title">4 · Choose the judge model</h2>
        <p className="section__desc">
          Only needed for AI grading. This is the{' '}
          <DefinitionTooltip
            openOnHover
            align="top"
            definition="A second AI that reads each answer and scores it. Only used for AI grading."
          >
            judge
          </DefinitionTooltip>{' '}
          — the AI that reads and scores each answer.
          {judgeDisabled && ' Not used with exact checking, but you can still set it up for later.'}
        </p>
        <Tile style={{ opacity: judgeDisabled ? 0.6 : 1 }}>
          <div className="field-grid">
            <TextInput
              id="judge-label"
              labelText="Display name"
              value={judge.label}
              onChange={(e) => updateJudge({ label: e.target.value })}
              disabled={judgeDisabled}
            />
            <TextInput
              id="judge-base"
              labelText="Server address"
              placeholder="https://api.openai.com/v1"
              value={judge.baseUrl}
              onChange={(e) => updateJudge({ baseUrl: e.target.value })}
              disabled={judgeDisabled}
            />
            <TextInput
              id="judge-model"
              labelText="Model id"
              placeholder="gpt-4o"
              value={judge.model}
              onChange={(e) => updateJudge({ model: e.target.value })}
              disabled={judgeDisabled}
            />
            <PasswordInput
              id="judge-key"
              labelText="API key"
              value={judge.apiKey}
              onChange={(e) => updateJudge({ apiKey: e.target.value })}
              disabled={judgeDisabled}
            />
          </div>
        </Tile>
      </section>

      {/* 5. Run */}
      <section className="section">
        {blockers.length > 0 ? (
          <InlineNotification
            kind="warning"
            lowContrast
            title="Almost there"
            subtitle={blockers.join(' ')}
            hideCloseButton
          />
        ) : (
          <InlineNotification
            kind="success"
            lowContrast
            title="You're all set"
            subtitle={`${cases.length} questions × ${models.length} model(s). Run the comparison to start scoring.`}
            hideCloseButton
          />
        )}
        <div style={{ marginTop: '1rem' }}>
          <Button
            disabled={blockers.length > 0}
            onClick={() => {
              startRun()
              setPage('run')
            }}
          >
            Run comparison
          </Button>
        </div>
      </section>
    </Stack>
  )
}
