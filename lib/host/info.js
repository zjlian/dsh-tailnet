/**
 * Product identity for /__dsh_tailnet/info and the state envelope.
 * `dshVersion` stays null: the plugin does not walk the install tree.
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PRODUCT } from './config.js'

const FALLBACK_VERSION = '0.6.10'

function readPackageVersion() {
  try {
    const raw = readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
    const pkg = JSON.parse(raw)
    if (typeof pkg?.version === 'string' && pkg.version.trim() !== '') return pkg.version.trim()
  } catch {
    // Installed without a readable package.json: keep the compile-time fallback.
  }
  return FALLBACK_VERSION
}

/** Plugin version (from the package manifest when readable). */
export const version = readPackageVersion()

/** Not probed: contract allows null. */
export const dshVersion = null

/**
 * Per-process opaque identifier; carries no hostname, path or credential.
 * Stored on a private global symbol so a plugin reload (config save / HMR)
 * keeps the same identity for the lifetime of the DSH process.
 */
function processInstanceId() {
  const key = Symbol.for('dsh-tailnet.instanceId')
  try {
    const existing = globalThis[key]
    if (typeof existing === 'string' && existing !== '') return existing
    const created = randomUUID()
    globalThis[key] = created
    return created
  } catch {
    return randomUUID()
  }
}

export const instanceId = processInstanceId()

/** Build the anonymous /info payload. */
export function buildInfo(overrides = {}) {
  return {
    product: PRODUCT,
    version: typeof overrides.version === 'string' ? overrides.version : version,
    dshVersion: overrides.dshVersion ?? dshVersion,
    instanceId: typeof overrides.instanceId === 'string' ? overrides.instanceId : instanceId,
  }
}
