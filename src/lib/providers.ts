import type { ChatMessage, ModelConfig } from '../types'

/** Dev proxy added by vite.config.ts to sidestep browser CORS.
 * In production (GitHub Pages), this won't exist, so we make direct calls. */
const PROXY = '/api/proxy'

/** Check if we're in production mode (no dev proxy available) */
function isProduction(): boolean {
  // Vite sets import.meta.env.MODE to 'production' in builds
  return (import.meta as any).env?.MODE === 'production'
}

export interface ChatResult {
  text: string
  latencyMs: number
  raw: unknown
}

export interface ToolDef {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> } // JSON Schema
}

export interface RawAssistantMessage {
  role: 'assistant'
  content: string | null
  tool_calls?: Array<{
    id: string
    type: 'function'
    function: { name: string; arguments: string } // arguments is a JSON STRING
  }>
}

/** Wire-level message union (superset of ChatMessage). Defined HERE, not in types.ts —
 *  do not widen ChatMessage. */
export type RawMessage =
  | ChatMessage                                              // {role:'system'|'user'|'assistant', content:string}
  | RawAssistantMessage                                      // assistant turn that may carry tool_calls
  | { role: 'tool'; tool_call_id: string; content: string }  // observation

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

  // In production, call the API directly (no proxy). In dev, use the proxy.
  const url = isProduction() ? target : `${PROXY}?url=${encodeURIComponent(target)}`
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` }
  const baseBody: Record<string, unknown> = {
    model: cfg.model.trim(),
    messages,
    temperature: opts.temperature ?? 0,
    ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
  }

  async function post(body: Record<string, unknown>) {
    const r = await fetch(url, {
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

/**
 * Low-level OpenAI-compatible chat call that returns the full assistant message
 * (including tool_calls). Used by the agent loop.
 */
export async function chatRaw(
  cfg: ModelConfig,
  messages: RawMessage[],
  opts?: { tools?: ToolDef[]; toolChoice?: 'auto' | 'none' | 'required'; temperature?: number; maxTokens?: number; signal?: AbortSignal },
): Promise<{ message: RawAssistantMessage; latencyMs: number; raw: unknown }> {
  const label = cfg.label || cfg.model || 'model'
  const base = (cfg.baseUrl || '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) {
    throw new Error(`${label}: Base URL must start with http(s):// — got "${cfg.baseUrl}". Fill it in (e.g. https://api.openai.com/v1) or remove the row.`)
  }
  const target = `${base}/chat/completions`

  // In production, call the API directly (no proxy). In dev, use the proxy.
  const url = isProduction() ? target : `${PROXY}?url=${encodeURIComponent(target)}`
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` }
  const baseBody: Record<string, unknown> = {
    model: cfg.model.trim(),
    messages,
    temperature: opts?.temperature ?? 0,
    ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    ...(opts?.tools && opts.tools.length > 0 ? { tools: opts.tools, tool_choice: opts.toolChoice ?? 'auto' } : {}),
  }

  async function post(body: Record<string, unknown>) {
    const r = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: opts?.signal,
    })
    return { r, text: await r.text() }
  }

  const start = performance.now()
  let { r: res, text: bodyText } = await post(baseBody)

  // Retry logic for temperature rejection (reasoning models)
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

  // No-tool-support degrade: retry without tools if endpoint rejects them
  if (
    !res.ok &&
    res.status === 400 &&
    ('tools' in baseBody || 'tool_choice' in baseBody) &&
    (/tools|functions/i.test(bodyText))
  ) {
    const retryBody = { ...baseBody }
    delete retryBody.tools
    delete retryBody.tool_choice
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

  const message: RawAssistantMessage = data?.choices?.[0]?.message
  if (!message || message.role !== 'assistant') {
    throw new Error(`${label}: could not read assistant message from response`)
  }

  // Unlike chatComplete, we don't throw on null content — tool-call turns legitimately have content: null
  return { message, latencyMs, raw: data }
}
