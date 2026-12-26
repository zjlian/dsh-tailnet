/**
 * Orchestrates inspection for the HTTP layer:
 * - `inspectTailnet`: one Tailscale inspection (CLI resolution, `status --json`
 *   and `serve status --json` in parallel, bounded) composing the original
 *   state pieces; never throws for CLI absence/failure.
 * - `inspectAll`: Tailscale + ZeroTier in parallel, merging hosts/notices and
 *   adding the `zerotier` state slice.
 */

import { normalizeConfig } from './config.js'
import { defaultHostname, sanitizeDetail } from './util.js'
import {
  CLI_TIMEOUT_MS,
  defaultExec,
  defaultExists,
  resolveTailscaleCli,
  runCli,
} from './cli.js'
import { MAX_HOSTS, buildHosts, parseStatusJson } from './discovery.js'
import { interpretServe } from './serve.js'
import {
  dedupeHostsByRemoteUrl,
  inspectZeroTier,
  inspectZeroTierRaw,
} from './zerotier.js'

export { inspectZeroTier }

const TRUNCATION_NOTICE = /^Showing the first \d+ hosts \(\d+ available\)\.$/

/**
 * Tailscale provider notices emitted by inspect.js/discovery.js when the
 * Tailscale side cannot provide peers. A working ZeroTier network makes these
 * misleading, so inspectAll drops them when `zerotier.running === true`.
 * Manual-host warnings, truncation and any other notices are kept.
 */
const TAILSCALE_PROVIDER_NOTICES = [
  /^Tailscale CLI was not found\./,
  /^Tailscale status could not be read\./,
  /^Tailscale is not logged in\./,
  /^Tailscale is not running \(/,
  /^Automatic discovery is off because this device is tagged\./,
  /^Automatic discovery is off because Tailscale did not report a user ID for this computer\./,
  /^Tailscale reported Running but did not include this computer;/,
]

function isTailscaleProviderNotice(notice) {
  if (notice === null || typeof notice !== 'object' || typeof notice.message !== 'string') return false
  return TAILSCALE_PROVIDER_NOTICES.some((pattern) => pattern.test(notice.message))
}

/** Build the backend slice for a failed status read. */
function cliErrorBackend(cliPath, error) {
  return {
    installed: true,
    state: 'CLIError',
    running: false,
    cliPath,
    error: sanitizeDetail(error || 'cli-error', 200) || 'cli-error',
  }
}

/**
 * Run one inspection. `options` may override platform/env/hostname/exists/exec/
 * timeoutMs (tests inject deterministic fakes; production uses Node defaults).
 * Resolves to `{ backend, account, self, serve, hosts, notices }`.
 */
export async function inspectTailnet(options = {}) {
  const config = normalizeConfig(options.config)
  const platform = typeof options.platform === 'string' ? options.platform : process.platform
  const env = options.env !== null && typeof options.env === 'object' ? options.env : process.env
  const hostname = typeof options.hostname === 'string' ? options.hostname : defaultHostname()
  const exists = typeof options.exists === 'function' ? options.exists : defaultExists
  const exec = typeof options.exec === 'function' ? options.exec : defaultExec
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : CLI_TIMEOUT_MS

  const cliPath = resolveTailscaleCli(config, { platform, env, exists })

  let backend
  let statusObj = null
  let serveRun = null

  if (cliPath === null) {
    backend = {
      installed: false,
      state: 'Unavailable',
      running: false,
      cliPath: '',
      error: 'cli-not-found',
    }
  } else {
    const [statusRun, serveResult] = await Promise.all([
      runCli(exec, cliPath, ['status', '--json'], { timeoutMs }),
      runCli(exec, cliPath, ['serve', 'status', '--json'], { timeoutMs }),
    ])
    serveRun = serveResult

    const stdout = statusRun.stdout.trim()
    let statusParseFailed = false
    if (stdout !== '') {
      try {
        statusObj = parseStatusJson(stdout)
      } catch {
        statusParseFailed = true
      }
    }
    if (statusObj !== null && typeof statusObj.BackendState !== 'string') {
      statusObj = null
      statusParseFailed = true
    }

    if (statusObj !== null) {
      const state = statusObj.BackendState
      backend = {
        installed: true,
        state,
        running: state === 'Running',
        cliPath,
        error: null,
      }
    } else if (statusRun.ok) {
      backend = cliErrorBackend(cliPath, statusParseFailed ? 'invalid-status-json' : 'empty-status')
    } else {
      backend = cliErrorBackend(cliPath, statusParseFailed ? (statusRun.detail || 'invalid-status-json') : (statusRun.detail || 'cli-error'))
    }
  }

  const notices = []
  if (backend.state === 'Unavailable') {
    notices.push({
      level: 'warn',
      message: 'Tailscale CLI was not found. Only this computer and manual hosts are shown.',
    })
  } else if (backend.state === 'CLIError') {
    notices.push({
      level: 'warn',
      message: 'Tailscale status could not be read. Only this computer and manual hosts are shown.',
    })
  } else if (backend.state === 'NeedsLogin') {
    notices.push({
      level: 'warn',
      message: 'Tailscale is not logged in. Sign in to see other devices.',
    })
  } else if (backend.running !== true) {
    notices.push({
      level: 'info',
      message: `Tailscale is not running (state: ${sanitizeDetail(backend.state, 60) || 'unknown'}). Only this computer and manual hosts are shown.`,
    })
  }

  const discovery = buildHosts({ status: statusObj, config, hostname, platform })
  const selfDnsName = discovery.self && discovery.self.source === 'tailscale' ? discovery.self.dnsName : null

  const serve = interpretServe({
    run: cliPath === null ? null : serveRun,
    backendRunning: backend.running === true,
    selfDnsName,
    servePort: config.servePort,
  })

  return {
    backend,
    account: discovery.account,
    self: discovery.self,
    serve,
    hosts: discovery.hosts,
    notices: [...notices, ...discovery.notices],
  }
}

/**
 * Combined inspection: Tailscale (unchanged `inspectTailnet`) plus ZeroTier in
 * parallel. Returns the same parts shape as `inspectTailnet` with an added
 * `zerotier` key.
 *
 * Merge rules:
 * - Tailscale's self/manual/auto hosts stay first, in their original order.
 * - ZeroTier hosts are appended online-first, then by name, then id; hosts
 *   whose remoteUrl already exists (manual/Tailscale/earlier ZT host) are
 *   skipped.
 * - The combined list is capped at MAX_HOSTS with one truncation notice; the
 *   "(N available)" count includes Tailscale hosts that its own truncation
 *   dropped.
 * - While ZeroTier is running, Tailscale provider warnings (CLI missing,
 *   status unreadable, NeedsLogin, not running, tagged/noUserId/noSelf) are
 *   suppressed. Manual-host warnings and truncation notices are kept. When
 *   ZeroTier is not running, Tailscale's notices are passed through verbatim.
 * - `zerotier.central.discovered` is the number of ZeroTier hosts visible in
 *   the final (deduped, capped) `hosts` list.
 * - `zerotier.scan.found` counts subnet-probed hits only; Central-only
 *   members do not inflate the scan count.
 */
export async function inspectAll(options = {}) {
  const opts = options !== null && typeof options === 'object' ? options : {}
  const [tailnet, zt] = await Promise.all([inspectTailnet(opts), inspectZeroTierRaw(opts)])
  const zerotier = zt.zerotier

  const tailnetNotices = zerotier.running === true
    ? tailnet.notices.filter((notice) => !isTailscaleProviderNotice(notice))
    : tailnet.notices

  const existingUrls = new Set()
  for (const host of tailnet.hosts) {
    if (host !== null && typeof host === 'object' && typeof host.remoteUrl === 'string' && host.remoteUrl !== '') {
      existingUrls.add(host.remoteUrl)
    }
  }
  const ztHosts = dedupeHostsByRemoteUrl(zt.hosts, existingUrls)

  let hosts = [...tailnet.hosts, ...ztHosts]
  const notices = [...tailnetNotices, ...zt.notices]

  // Tailscale may already have dropped hosts at its own cap; recover that
  // count from its notice so the merged "(N available)" total stays truthful.
  let tailnetAvailable = tailnet.hosts.length
  for (const notice of tailnet.notices) {
    if (notice === null || typeof notice !== 'object' || typeof notice.message !== 'string') continue
    if (!TRUNCATION_NOTICE.test(notice.message)) continue
    const match = /\((\d+) available\)/.exec(notice.message)
    if (match !== null) tailnetAvailable = Math.max(tailnetAvailable, Number(match[1]))
  }

  if (hosts.length > MAX_HOSTS) {
    const available = tailnetAvailable + ztHosts.length
    hosts = hosts.slice(0, MAX_HOSTS)
    const message = `Showing the first ${MAX_HOSTS} hosts (${available} available).`
    if (!notices.some((notice) => notice !== null && typeof notice === 'object' && notice.message === message)) {
      // Replace any older truncation notice (its count predates the merge).
      for (let index = notices.length - 1; index >= 0; index -= 1) {
        const notice = notices[index]
        if (notice !== null && typeof notice === 'object' && typeof notice.message === 'string' && TRUNCATION_NOTICE.test(notice.message)) {
          notices.splice(index, 1)
        }
      }
      notices.push({ level: 'info', message })
    }
  }

  const discovered = hosts.filter((host) => host !== null && typeof host === 'object' && host.source === 'zerotier').length
  return {
    ...tailnet,
    hosts,
    notices,
    zerotier: {
      ...zerotier,
      central: { ...zerotier.central, discovered },
      scan: { ...(zerotier.scan || { enabled: false, found: 0 }) },
    },
  }
}
