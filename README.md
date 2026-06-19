# ModelBench

A **provider-agnostic LLM benchmarking tool** with an IBM **Carbon Design System** UI.
Upload a results **snapshot** (Mode B), point any number of models at it, and an **LLM-as-judge**
scores every answer against the reference. Watch it run live, then read the results on a Carbon
dashboard (leaderboard + charts).

Built for benchmarking AI models on real tasks — including observability tasks (PromQL, SLOs,
alerting, tracing). The included sample snapshot is observability-themed.

---

## How it works

```
Snapshot (.json)  ──parse──▶  TestCase[]
                                  │
                For each case × each model under test:
                                  │
        model answers the prompt ─┴─▶ judge scores answer vs reference ─▶ CaseResult
                                                                              │
                          live progress  ◀──────────────────────────────────┤
                          Carbon dashboard (leaderboard + charts) ◀──────────┘
```

- **Mode B (snapshot)** is the default framework: a JSON array of cases, each with a `prompt` and a
  `reference` (the expected/gold answer from your snapshot).
- **Custom frameworks** can be uploaded as a JSON manifest (field remapping + a custom judge prompt) —
  no code execution, just data.
- **Provider-agnostic**: any OpenAI-compatible `/chat/completions` endpoint works for both the models
  under test and the judge (OpenAI, vLLM, OpenRouter, Groq, a watsonx gateway, etc.).

---

## Quick start

### Option 1: GitHub Pages (Hosted)

The easiest way to use ModelBench is via GitHub Pages:

1. **Fork this repository** on GitHub
2. **Enable GitHub Pages** in your fork's Settings → Pages → Source: GitHub Actions
3. **Push to main** to trigger automatic deployment
4. **Access your app** at `https://<your-username>.github.io/benchmark-lab/`

See [`DEPLOYMENT.md`](DEPLOYMENT.md) for detailed setup instructions.

### Option 2: Local Development

**Prerequisites:** Node.js 18+ and npm.

```bash
cd benchmark-lab
npm install
npm run dev
# open http://localhost:3000
```

1. **Configure** → keep "Snapshot (Mode B)", click **Add snapshot**, choose
   `sample-data/snapshot.example.json`.
2. Fill in one or more **models under test** (base URL, model id, API key) and the **judge** model.
3. **Start benchmark** → watch the **Run** page update live → open the **Dashboard**.

### Providing API keys (read this)

- Keys are entered in the UI and held **in memory only**. They are **never written to disk** and
  **never logged**. Other settings (names, base URLs, model ids) are remembered per-browser in
  `localStorage` **with the keys stripped out**.
- **In development** (`npm run dev`), model calls are routed through a tiny proxy in `vite.config.ts`
  (`POST /api/proxy?url=…`). This exists because browsers block direct cross-origin calls to LLM
  APIs (CORS). Your key is forwarded to the provider through the local Vite server and is not stored.
- **In production** (GitHub Pages), the app makes **direct API calls** from your browser to the LLM
  provider. Modern APIs like OpenAI support CORS and work fine. Your API keys never touch GitHub's
  servers — they go straight from your browser to the LLM provider.

---

## Snapshot format (Mode B)

A JSON array (or `{ "cases": [...] }`) where each item is:

```json
{
  "id": "promql-p95-latency",
  "prompt": "Write a PromQL query for the p95 request latency…",
  "reference": "histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{job=\"api\"}[5m])) by (le))",
  "rubric": "Optional per-case scoring guidance for the judge."
}
```

- `prompt` is required. `reference` and `rubric` are optional but strongly improve judge accuracy.
- See `sample-data/snapshot.example.json`.

## Custom frameworks

Upload a manifest to remap fields or change how the judge scores:

```json
{
  "id": "obs-qa-v1",
  "name": "Observability QA",
  "passThreshold": 70,
  "fields": { "id": "id", "prompt": "question", "reference": "expected", "rubric": "notes" },
  "judgeSystemPrompt": "You are a senior SRE grading observability answers… return STRICT JSON {score,pass,rationale}"
}
```

See `sample-data/framework.custom.example.json`. The manifest is pure data — it configures the
existing snapshot adapter, it does not run arbitrary code.

---

## Project structure

```
benchmark-lab/
├── vite.config.ts            # React + the dev LLM CORS proxy
├── src/
│   ├── main.tsx              # entry; imports Carbon + Carbon Charts styles
│   ├── index.scss            # @use '@carbon/react' + layout helpers
│   ├── types.ts
│   ├── lib/
│   │   ├── providers.ts      # OpenAI-compatible chat client (via proxy)
│   │   ├── judge.ts          # LLM-as-judge + verdict parsing
│   │   ├── runner.ts         # orchestration + progress events
│   │   ├── summary.ts        # per-model aggregation
│   │   └── frameworks/       # adapter interface, snapshot (Mode B), registry
│   ├── state/store.tsx       # React context store (config, keys-in-memory, run)
│   ├── components/           # AppHeader, StatusIndicator, ScoreChart, PassRateMeter, Leaderboard
│   └── pages/                # Configure, Run, Dashboard
└── sample-data/              # example snapshot + custom manifest
```

---

## How this was built

This MVP was **scaffolded with AI assistance** (IBM BOB) — architecture, the Carbon UI,
and the benchmarking engine. All Carbon component and chart code was generated against the live
**Carbon Design System MCP** so the UI uses real Carbon tokens, components, and IBM Plex rather than
look-alikes. It is intended to be **extended in Bob**: open the repo in Bob and have it wire your
specific provider(s), add a framework adapter, or polish the dashboard — that work is genuinely yours
and Bob's.

## ITBench SRE (built in)

A dedicated adapter for IBM Research's **ITBench** ([itbench-hub/ITBench](https://github.com/itbench-hub/ITBench))
SRE scenarios ships as the **"ITBench SRE (Mode B)"** framework. Select it on the Configure page and
upload an ITBench SRE **scenario-index** JSON (the files under
`scenarios/sre/library/indexes/scenarios/<N>.json`) — one object, an array, or `{ "scenarios": [...] }`.
See `sample-data/itbench.sre.example.json`.

For each scenario the adapter:

- builds an **incident-diagnosis prompt** from the scenario `description`, `alerts`, and `environment`
  (without leaking the fix);
- derives the **ground truth**: the root-cause entity from the injected
  `disruptions[].injections[].args.kubernetesObject` (as a `namespace/Kind/name` topology id), the
  remediation from `solutions`, plus any explicit `groundTruth: { entities, propagations }` the snapshot
  carries (scenario 3 in the sample shows a full fault graph);
- has each model answer in ITBench's diagnosis shape — `entities` (each `{id, root_cause}`) +
  `propagations` (`source → target`) + a remediation — and the **judge approximates ITBench's NTAM**
  (fault localization + propagation) plus a remediation check.

> **Why a judge, not the official scorer:** ITBench's NTAM and "% Resolved" need the live Kubernetes
> scenario and the published fault graph. Offline, this tool replays the captured snapshot and uses an
> LLM-as-judge stand-in. To use exact NTAM, export the official ground-truth fault graph into each
> case's `groundTruth` field; the judge will grade against it.

To target a *different* benchmark, either upload a **custom manifest** (field remap, no code) or add an
adapter in `src/lib/frameworks/` implementing `BenchmarkFramework` and register it in `registry.ts` —
`itbench.ts` is the worked example.

---

## Deployment

ModelBench can be deployed to:

- **GitHub Pages** (recommended for personal use) — see [`DEPLOYMENT.md`](DEPLOYMENT.md)
- **Vercel / Netlify** — automatic deployments with edge functions
- **Cloudflare Pages** — fast global CDN with Workers
- **Any static host** — just run `npm run build` and upload the `dist/` folder

The app works as a pure static site with direct API calls in production.

## Roadmap / known limits

- OpenAI-compatible APIs only (Anthropic/Azure native shapes need a small adapter or a gateway).
- Judge is single-pass; a multi-judge panel or self-consistency vote would harden scores.
- No persistence of run results yet (export to JSON/CSV is an easy add).
