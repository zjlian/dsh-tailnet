import test from 'node:test'
import assert from 'node:assert/strict'

import { fetchAutoLoginToken } from '../../lib/host/autologin-protocol.js'

const TOKEN = 'B'.repeat(43)

function streamResponse(chunks, onCancel) {
  const encoder = new TextEncoder()
  return {
    ok: true,
    status: 200,
    body: {
      getReader() {
        let index = 0
        return {
          async read() {
            if (index >= chunks.length) return { done: true, value: undefined }
            const value = typeof chunks[index] === 'string' ? encoder.encode(chunks[index]) : chunks[index]
            index += 1
            return { done: false, value }
          },
          async cancel() { if (onCancel) onCancel() },
          releaseLock() {},
        }
      },
    },
  }
}

test('autologin protocol: reads a streamed token response', async () => {
  const body = JSON.stringify({ v: 1, token: TOKEN })
  const half = Math.floor(body.length / 2)
  const token = await fetchAutoLoginToken('10.0.0.2', {
    timeoutMs: 500,
    fetchImpl: async () => streamResponse([body.slice(0, half), body.slice(half)]),
  })
  assert.equal(token, TOKEN)
})

test('autologin protocol: rejects token responses above the 4 KiB cap and cancels the stream', async () => {
  let cancelled = false
  const oversize = JSON.stringify({ v: 1, token: TOKEN, pad: 'x'.repeat(5000) })
  const token = await fetchAutoLoginToken('10.0.0.2', {
    timeoutMs: 500,
    fetchImpl: async () => streamResponse([oversize], () => { cancelled = true }),
  })
  assert.equal(token, null)
  assert.equal(cancelled, true)
})

test('autologin protocol: keeps supporting json()-only test doubles and rejects invalid JSON', async () => {
  const fromJson = await fetchAutoLoginToken('10.0.0.2', {
    timeoutMs: 500,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ v: 1, token: TOKEN }) }),
  })
  assert.equal(fromJson, TOKEN)
  const invalid = await fetchAutoLoginToken('10.0.0.2', {
    timeoutMs: 500,
    fetchImpl: async () => streamResponse(['not json']),
  })
  assert.equal(invalid, null)
})

test('autologin protocol: times out a stalled stream and rejects malformed tokens', async () => {
  const stalled = await fetchAutoLoginToken('10.0.0.2', {
    timeoutMs: 30,
    fetchImpl: async () => ({
      ok: true, status: 200,
      body: { getReader() { return { read() { return new Promise(() => {}) }, cancel: async () => {}, releaseLock() {} } } },
    }),
  })
  assert.equal(stalled, null)
  const malformed = await fetchAutoLoginToken('10.0.0.2', {
    timeoutMs: 500,
    fetchImpl: async () => streamResponse([JSON.stringify({ v: 1, token: 'not valid!' })]),
  })
  assert.equal(malformed, null)
})
