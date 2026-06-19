import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * Dev-only LLM proxy.
 *
 * Browser fetch() to third-party LLM APIs (OpenAI, watsonx gateways, etc.) is
 * normally blocked by CORS. This middleware forwards POST /api/proxy?url=<target>
 * to the target URL from the Vite dev server (Node), so calls work without CORS.
 *
 * The Authorization header (your API key) is passed straight through to the
 * upstream provider and is NEVER logged or persisted by this proxy.
 */
function llmProxy(): Plugin {
  const PATH = '/api/proxy'
  return {
    name: 'llm-proxy',
    configureServer(server) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        if (!req.url || !req.url.startsWith(PATH)) return next()
        if (req.method !== 'POST') {
          res.statusCode = 405
          return res.end('llm-proxy: POST only')
        }
        const target = new URL(req.url, 'http://localhost').searchParams.get('url')
        if (!target || !/^https?:\/\//.test(target)) {
          res.statusCode = 400
          return res.end('llm-proxy: missing or invalid ?url=')
        }
        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const body = Buffer.concat(chunks)

          const headers: Record<string, string> = { 'content-type': 'application/json' }
          // Forward auth headers verbatim; support the common header styles.
          for (const h of ['authorization', 'api-key', 'x-api-key']) {
            const v = req.headers[h]
            if (typeof v === 'string') headers[h] = v
          }

          const upstream = await fetch(target, { method: 'POST', headers, body })
          const text = await upstream.text()
          res.statusCode = upstream.status
          res.setHeader('content-type', upstream.headers.get('content-type') || 'application/json')
          res.end(text)
        } catch (err) {
          res.statusCode = 502
          res.end(JSON.stringify({ error: `llm-proxy upstream error: ${String(err)}` }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), llmProxy()],
  server: { port: 3000 },
  base: process.env.NODE_ENV === 'production' ? '/benchmark-lab/' : '/',
})
