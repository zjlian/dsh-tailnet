/**
 * HTTP routes for the dsh-tailnet Host half.
 *
 *   GET  /__dsh_tailnet/state   auth required, owner only   -> State shape
 *   POST /__dsh_tailnet/config  auth required, owner only   -> { ok: true }
 *   GET  /__dsh_tailnet/info    auth anonymous              -> product identity
 *
 * Security:
 * - Every route checks the owner principal explicitly (owner ≈ RCE on this
 *   Host), including the one that only reads state.
 * - Bodies are capped at 64 KiB and drained past the cap; JSON only.
 * - Errors use `{ error: { code, message } }` and never echo submitted URLs or
 *   tokens; short CLI diagnostics are sanitized by the inspection layer.
 * - Every handler catches its own failures: no rejected handler escapes, and
 *   state always answers with a JSON state even when the CLI failed.
 */

import { LIMITS, PRODUCT, formatIssues, normalizeConfig, validateConfigPatch } from './config.js'
import { isRecord, sanitizeDetail } from './util.js'
import { buildInfo } from './info.js'

export const ROUTES = Object.freeze({
  state: '/__dsh_tailnet/state',
  config: '/__dsh_tailnet/config',
  info: '/__dsh_tailnet/info',
})

export { LIMITS as ROUTE_LIMITS }

function sendJson(res, status, payload, extraHeaders) {
  try {
    if (!res.headersSent) {
      res.statusCode = status
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.setHeader('x-content-type-options', 'nosniff')
      if (extraHeaders && typeof extraHeaders === 'object') {
        for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value)
      }
    }
    res.end(JSON.stringify(payload))
  } catch {
    try {
      if (!res.writableEnded) res.end()
    } catch {
      // The socket is already gone; nothing left to answer.
    }
  }
}

function sendError(res, status, code, message, extraHeaders) {
  return sendJson(res, status, { error: { code, message } }, extraHeaders)
}

function sendMethodNotAllowed(res, allow) {
  return sendError(res, 405, 'method-not-allowed', `Only ${allow} is allowed for this route.`, { allow })
}

function isOwner(peer) {
  return peer?.principal?.kind === 'owner'
}

/**
 * Read a request body up to `maxBytes`. Returns the UTF-8 text, or null when
 * the body exceeded the cap. Past the cap the remainder is drained (not kept)
 * so the client receives a readable 413 instead of a socket reset.
 */
export async function readBoundedBody(req, maxBytes = LIMITS.maxBodyBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : LIMITS.maxBodyBytes
  const chunks = []
  let size = 0
  let tooLarge = false
  for await (const chunk of req) {
    if (tooLarge) continue
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.byteLength
    if (size > limit) {
      tooLarge = true
      chunks.length = 0
      continue
    }
    chunks.push(buffer)
  }
  if (tooLarge) return null
  return Buffer.concat(chunks, size).toString('utf8')
}

/** GET /state handler (exported for focused tests). */
export function createStateHandler({ service }) {
  return async function handleState(req, res, peer) {
    try {
      if (!isOwner(peer)) {
        sendError(res, 403, 'forbidden', 'Owner access required.')
        return
      }
      if (req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      let state = null
      try {
        state = await service.getState()
      } catch {
        try {
          state = typeof service.getFallbackState === 'function' ? service.getFallbackState() : null
        } catch {
          state = null
        }
      }
      if (!isRecord(state)) {
        sendError(res, 500, 'internal-error', 'Tailnet state is unavailable.')
        return
      }
      sendJson(res, 200, state)
    } catch {
      sendError(res, 500, 'internal-error', 'Tailnet state is unavailable.')
    }
  }
}

/** GET /info handler. */
export function createInfoHandler(info = {}) {
  const payload = { ...buildInfo(info), product: PRODUCT }
  return function handleInfo(req, res) {
    try {
      if (req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      sendJson(res, 200, payload)
    } catch {
      sendError(res, 500, 'internal-error', 'Info is unavailable.')
    }
  }
}

/**
 * POST /config handler. `getEditor` and `getEntry` are read at request time so
 * the optional configEditor service is never required to mount the plugin.
 * Saves are serialized; a rejected edit becomes a 503 with a sanitized message.
 */
export function createConfigHandler({ getEditor, getEntry, onSaved, normalize = normalizeConfig } = {}) {
  let chain = Promise.resolve()

  return async function handleConfig(req, res, peer) {
    try {
      if (!isOwner(peer)) {
        sendError(res, 403, 'forbidden', 'Owner access required.')
        return
      }
      if (req.method !== 'POST') {
        sendMethodNotAllowed(res, 'POST')
        return
      }

      let text
      try {
        text = await readBoundedBody(req, LIMITS.maxBodyBytes)
      } catch {
        sendError(res, 400, 'unreadable-body', 'The request body could not be read.')
        return
      }
      if (text === null) {
        sendError(res, 413, 'payload-too-large', `The request body exceeds ${LIMITS.maxBodyBytes} bytes.`)
        return
      }

      let body
      try {
        body = JSON.parse(text.replace(/^\uFEFF/, ''))
      } catch {
        sendError(res, 400, 'invalid-json', 'The request body must be valid JSON.')
        return
      }
      if (!isRecord(body)) {
        sendError(res, 400, 'invalid-config', 'The request body must be a JSON object of config fields.')
        return
      }

      const validation = validateConfigPatch(body)
      if (!validation.ok) {
        sendError(res, 400, 'invalid-config', formatIssues(validation.issues))
        return
      }
      const patch = validation.value

      let editor
      let entry
      try {
        editor = typeof getEditor === 'function' ? getEditor() : undefined
        entry = typeof getEntry === 'function' ? getEntry() : undefined
      } catch {
        editor = undefined
        entry = undefined
      }
      if (editor === undefined || editor === null || typeof editor.edit !== 'function' || entry === undefined || entry === null) {
        sendError(res, 503, 'config-unavailable', 'Saving configuration is not available in this profile.')
        return
      }

      const run = chain.then(async () => {
        await editor.edit(entry, (current) => ({ ...normalize(current), ...patch }))
      })
      chain = run.then(
        () => undefined,
        () => undefined,
      )

      try {
        await run
      } catch (error) {
        const detail = sanitizeDetail(error instanceof Error ? error.message : String(error ?? ''), 200)
        sendError(res, 503, 'config-save-failed', detail || 'The configuration could not be saved.')
        return
      }

      try {
        if (typeof onSaved === 'function') onSaved()
      } catch {
        // Cache invalidation is best effort; the save itself already succeeded.
      }
      sendJson(res, 200, { ok: true })
    } catch {
      sendError(res, 500, 'internal-error', 'The configuration request failed.')
    }
  }
}

/**
 * Register the three routes with `ctx.effect`, returning a synchronous
 * disposer (also idempotent) for tests and callers that manage cleanup.
 */
export function registerRoutes(ctx, { service, version, dshVersion, instanceId, getEditor, getEntry, onSaved } = {}) {
  const stateHandler = createStateHandler({ service })
  const configHandler = createConfigHandler({ getEditor, getEntry, onSaved })
  const infoHandler = createInfoHandler({ version, dshVersion, instanceId })

  const routes = [
    {
      label: `dsh-tailnet: GET ${ROUTES.state}`,
      route: { kind: 'exact', path: ROUTES.state, auth: 'required', handler: stateHandler },
    },
    {
      label: `dsh-tailnet: POST ${ROUTES.config}`,
      route: { kind: 'exact', path: ROUTES.config, auth: 'required', handler: configHandler },
    },
    {
      label: `dsh-tailnet: GET ${ROUTES.info}`,
      route: { kind: 'exact', path: ROUTES.info, auth: 'anonymous', handler: infoHandler },
    },
  ]

  const disposers = []
  // Production Cordis always provides ctx.effect; the fallback keeps minimal
  // test doubles usable without weakening lifecycle management.
  const effect = typeof ctx.effect === 'function' ? ctx.effect.bind(ctx) : (fn) => fn()
  for (const { label, route } of routes) {
    const dispose = effect(() => ctx.webServer.register(route), label)
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  let disposed = false
  return function disposeRoutes() {
    if (disposed) return
    disposed = true
    for (const dispose of disposers.reverse()) {
      try {
        const result = dispose()
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } catch {
        // Cleanup must not throw during plugin unload.
      }
    }
  }
}
