/**
 * Tailscale CLI discovery, execution and diagnostic sanitization.
 *
 * Security notes:
 * - Custom `tailscalePath` is treated as one executable path/command name, never
 *   as a shell fragment. All invocations use execFile without a shell.
 * - Every call is bounded by an 8 s timeout and an 8 MiB output cap.
 * - Nothing here logs; diagnostics are sanitized before leaving this module.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { sanitizeDetail } from './util.js'

export const CLI_TIMEOUT_MS = 8000
export const CLI_MAX_BUFFER = 8 * 1024 * 1024

/** Default executability check for candidate paths (never throws). */
export function defaultExists(candidate) {
  try {
    if (typeof candidate !== 'string' || candidate === '') return false
    const mode = process.platform === 'win32' ? fs.constants.F_OK : fs.constants.X_OK
    fs.accessSync(candidate, mode)
    return true
  } catch {
    return false
  }
}

function isPathLike(command, platform) {
  if (command.includes('/') || command.includes('\\')) return true
  if (platform === 'win32' && /^[A-Za-z]:/.test(command)) return true
  if (command.startsWith('~') && (command === '~' || command.startsWith('~/'))) return true
  return false
}

function expandHome(command, env) {
  if (command === '~' || command.startsWith('~/')) {
    const home = env?.HOME || env?.USERPROFILE || ''
    if (home) return path.join(home, command.slice(command === '~' ? 1 : 2))
  }
  return command
}

/** Absolute candidate paths tried after a configured tailscalePath. */
export function standardCandidates(platform, env = {}) {
  const list = []
  const add = (value) => {
    if (typeof value === 'string' && value !== '' && !list.includes(value)) list.push(value)
  }
  if (platform === 'win32') {
    for (const base of [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)']]) {
      if (typeof base === 'string' && base !== '') add(path.win32.join(base, 'Tailscale', 'tailscale.exe'))
    }
    if (typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA !== '') {
      add(path.win32.join(env.LOCALAPPDATA, 'Tailscale', 'tailscale.exe'))
    }
    add('C:\\Program Files\\Tailscale\\tailscale.exe')
    add('C:\\Program Files (x86)\\Tailscale\\tailscale.exe')
  } else if (platform === 'darwin') {
    add('/Applications/Tailscale.app/Contents/MacOS/Tailscale')
    add('/Applications/Tailscale.app/Contents/MacOS/tailscale')
    add('/opt/homebrew/bin/tailscale')
    add('/usr/local/bin/tailscale')
    add('/usr/bin/tailscale')
  } else {
    add('/usr/bin/tailscale')
    add('/usr/local/bin/tailscale')
    add('/bin/tailscale')
    add('/usr/sbin/tailscale')
    add('/snap/bin/tailscale')
  }
  return list
}

function pathValue(env) {
  if (!env || typeof env !== 'object') return ''
  for (const key of ['PATH', 'Path', 'path']) {
    if (typeof env[key] === 'string' && env[key] !== '') return env[key]
  }
  return ''
}

/** Resolve a bare command name against PATH using the injected exists check. */
export function findInPath(command, { platform = process.platform, env = process.env, exists = defaultExists } = {}) {
  if (typeof command !== 'string' || command === '' || isPathLike(command, platform)) return null
  const dirs = pathValue(env).split(platform === 'win32' ? ';' : ':')
  const names = platform === 'win32' && !/\.(?:exe|cmd|bat|com)$/i.test(command)
    ? [command, `${command}.exe`, `${command}.cmd`, `${command}.bat`]
    : [command]
  for (const rawDir of dirs) {
    const dir = stripQuotes(rawDir.trim())
    if (dir === '') continue
    for (const name of names) {
      const candidate = platform === 'win32' ? path.win32.join(dir, name) : path.posix.join(dir, name)
      if (exists(candidate)) return candidate
    }
  }
  return null
}

function stripQuotes(value) {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1)
  return value
}

/**
 * Resolve the Tailscale CLI in contract order:
 *   1. config.tailscalePath,
 *   2. platform standard install locations,
 *   3. `tailscale` on PATH.
 * Returns an absolute path (or the resolved custom path) or null.
 */
export function resolveTailscaleCli(config, { platform = process.platform, env = process.env, exists = defaultExists } = {}) {
  const customRaw = typeof config?.tailscalePath === 'string' ? config.tailscalePath.trim() : ''

  if (customRaw !== '') {
    const custom = expandHome(customRaw, env)
    if (isPathLike(custom, platform)) {
      const variants = platform === 'win32' && !/\.exe$/i.test(custom) ? [custom, `${custom}.exe`] : [custom]
      for (const candidate of variants) {
        if (exists(candidate)) return candidate
      }
      // A configured path that no longer exists falls through to auto-detection.
    } else {
      const found = findInPath(custom, { platform, env, exists })
      if (found) return found
    }
  }

  for (const candidate of standardCandidates(platform, env)) {
    if (exists(candidate)) return candidate
  }

  for (const name of platform === 'win32' ? ['tailscale.exe', 'tailscale'] : ['tailscale']) {
    const found = findInPath(name, { platform, env, exists })
    if (found) return found
  }

  return null
}

function textOf(value) {
  if (typeof value === 'string') return value
  if (Buffer.isBuffer(value)) return value.toString('utf8')
  if (value === undefined || value === null) return ''
  return String(value)
}

function describeExecFailure(error, stdout, stderr) {
  const rawCode = error?.code
  let code
  let detail
  if (rawCode === 'ENOENT') {
    code = 'not-found'
    detail = 'not found'
  } else if (rawCode === 'EACCES' || rawCode === 'EPERM') {
    code = 'permission-denied'
    detail = 'permission denied'
  } else if (error?.killed === true || error?.signal || rawCode === 'ETIMEDOUT' || rawCode === 'ABORT_ERR') {
    code = 'timeout'
    detail = 'timed out'
  } else if (rawCode === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    code = 'output-too-large'
    detail = 'output too large'
  } else if (typeof rawCode === 'number' && Number.isFinite(rawCode)) {
    code = `exit-${rawCode}`
    detail = sanitizeDetail(stderr) || sanitizeDetail(stdout) || `exit code ${rawCode}`
  } else if (typeof rawCode === 'string' && /^\d+$/.test(rawCode)) {
    code = `exit-${rawCode}`
    detail = sanitizeDetail(stderr) || sanitizeDetail(stdout) || `exit code ${rawCode}`
  } else {
    code = 'cli-error'
    detail = sanitizeDetail(stderr) || sanitizeDetail(stdout) || sanitizeDetail(error?.message) || 'cli error'
  }
  return { code, detail: sanitizeDetail(detail, 200) }
}

/**
 * Run the CLI once. `exec` defaults to child_process.execFile wrapped in a
 * promise; tests inject a stub with the same `(file, args, options)` contract.
 * Resolves (never rejects) with `{ ok, stdout, stderr, code, detail }`.
 */
export async function runCli(exec, file, args, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : CLI_TIMEOUT_MS
  const maxBuffer = Number.isFinite(options.maxBuffer) && options.maxBuffer > 0 ? options.maxBuffer : CLI_MAX_BUFFER
  const execOptions = { timeout: timeoutMs, maxBuffer, windowsHide: true, encoding: 'utf8', shell: false }
  try {
    const result = await exec(file, args, execOptions)
    return {
      ok: true,
      stdout: textOf(result?.stdout),
      stderr: textOf(result?.stderr),
      code: null,
      detail: '',
    }
  } catch (error) {
    const stdout = textOf(error?.stdout)
    const stderr = textOf(error?.stderr)
    const { code, detail } = describeExecFailure(error, stdout, stderr)
    return { ok: false, stdout, stderr, code, detail }
  }
}

/** Promise wrapper around child_process.execFile (no shell, hidden window). */
export function defaultExec(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        try {
          error.stdout = stdout
          error.stderr = stderr
        } catch {
          // An error object that refuses extra properties still carries its code.
        }
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}
