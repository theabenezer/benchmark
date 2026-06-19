import type { ChatMessage, ModelConfig } from '../types'

/** Dev proxy added by vite.config.ts to sidestep browser CORS. */
const PROXY = '/api/proxy'

export interface ChatResult {
  text: string
  latencyMs: number
  raw: unknown
}

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s
}

/**
 * Call an OpenAI-compatible /chat/completions endpoint.
 * Provider-agnostic: only requires { baseUrl, model, apiKey }.
 * Anthropic/Azure native APIs use a different header/body shape — for those,
 * point baseUrl at an OpenAI-compatible gateway.
 */
export async function chatComplete(
  cfg: ModelConfig,
  messages: ChatMessage[],
  opts: { temperature?: number; maxTokens?: number; signal?: AbortSignal } = {},
): Promise<ChatResult> {
  const label = cfg.label || cfg.model || 'model'
  const base = (cfg.baseUrl || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) {
    throw new Error(`${label}: Base URL must start with http(s):// — got "${cfg.baseUrl}". Fill it in (e.g. https://api.openai.com/v1) or remove the row.`)
  }
  const target = `${base}/chat/completions`

  const proxyUrl = `${PROXY}?url=${encodeURIComponent(target)}`
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` }
  const baseBody: Record<string, unknown> = {
    model: cfg.model.trim(),
    messages,
    temperature: opts.temperature ?? 0,
    ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
  }

  async function post(body: Record<string, unknown>) {
    const r = await fetch(proxyUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: opts.signal,
    })
    return { r, text: await r.text() }
  }

  const start = performance.now()
  let { r: res, text: bodyText } = await post(baseBody)

  // Some models (e.g. OpenAI reasoning models) reject any temperature other than
  // the default (1). On that specific 400, retry once without the temperature.
  if (
    !res.ok &&
    res.status === 400 &&
    'temperature' in baseBody &&
    /temperature/i.test(bodyText) &&
    /(unsupported|does not support|only the default|default \(1\))/i.test(bodyText)
  ) {
    const retryBody = { ...baseBody }
    delete retryBody.temperature
    ;({ r: res, text: bodyText } = await post(retryBody))
  }

  const latencyMs = Math.round(performance.now() - start)
  if (!res.ok) {
    throw new Error(`${label}: HTTP ${res.status} — ${truncate(bodyText, 300)}`)
  }

  let data: any
  try {
    data = JSON.parse(bodyText)
  } catch {
    throw new Error(`${label}: non-JSON response — ${truncate(bodyText, 200)}`)
  }

  const text: unknown =
    data?.choices?.[0]?.message?.content ??
    data?.choices?.[0]?.text ??
    data?.output_text ??
    data?.content?.[0]?.text ??
    ''

  if (typeof text !== 'string' || text.length === 0) {
    throw new Error(`${label}: could not read message content from response`)
  }

  return { text, latencyMs, raw: data }
}
