import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'

import {
  AUTO_LOGIN_RULE_NAME,
  buildAutoLoginElevatedScript,
  buildAutoLoginPromptScript,
  ensureAutoLogin,
  isAllowedAutoLoginPeer,
  parseAutoLoginAllowlist,
  promptAutoLoginConsent,
  readLatestLoginToken,
  startAutoLoginServer,
  stopAutoLoginServer,
  writeAutoLoginConsent,
} from '../../lib/host/autologin.js'
import { AUTO_LOGIN_PORT, fetchAutoLoginToken, isValidLoginToken } from '../../lib/host/autologin-protocol.js'
import { encodePowerShellCommand, MAX_PROMPT_CIDRS } from '../../lib/host/powershell-prompt.js'

const TOKEN = 'A'.repeat(43)

function rawGet(pathname, hostHeader) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: AUTO_LOGIN_PORT,
      path: pathname,
      method: 'GET',
      headers: { host: hostHeader },
    }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) })
    req.on('error', reject)
    req.end()
  })
}

test('autologin: token parsing picks the newest matching host and validates tokens', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-test-'))
  try {
    const log = path.join(dir, 'web.log')
    fs.writeFileSync(log, [
      'dsh web: http://10.70.1.9:3080/?token=' + 'B'.repeat(43),
      'dsh web: http://10.70.1.10:3080/?token=' + 'C'.repeat(43),
      'dsh web: http://10.70.1.9:3080/?token=' + TOKEN,
      '',
    ].join('\n'))
    assert.equal(readLatestLoginToken({ ip: '10.70.1.9', logPath: log }), TOKEN)
    assert.equal(readLatestLoginToken({ ip: '10.70.1.99', logPath: log }), '')
    assert.equal(readLatestLoginToken({ logPath: path.join(dir, 'missing.log') }), '')
    assert.equal(isValidLoginToken(TOKEN), true)
    assert.equal(isValidLoginToken('short'), false)
    assert.equal(isValidLoginToken('bad token with spaces'), false)
    assert.equal(isAllowedAutoLoginPeer('127.0.0.1', ['10.70.1.0/24']), true)
    assert.equal(isAllowedAutoLoginPeer('::ffff:10.70.1.22', ['10.70.1.0/24']), true)
    assert.equal(isAllowedAutoLoginPeer('10.70.2.22', ['10.70.1.0/24']), false)
    assert.equal(isAllowedAutoLoginPeer('192.168.1.2', []), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: consent prompt is fixed, owner-risk explicit, and the elevated payload is separate', () => {
  const cidrs = ['10.70.1.0/24']
  const elevated = buildAutoLoginElevatedScript({ remoteCidrs: cidrs })
  const script = buildAutoLoginPromptScript({ remoteCidrs: cidrs, elevatedCommand: encodePowerShellCommand(elevated) })
  assert.equal(script.charCodeAt(0), 0xFEFF)
  for (const text of [
    AUTO_LOGIN_RULE_NAME,
    '$port = ' + AUTO_LOGIN_PORT,
    '自动登录本机 DSH',
    'owner 权限',
    'MessageBoxButtons]::OKCancel',
    '-Verb RunAs',
    'Show-ConsentPrompt $message',
    'Test-ElevatedPayload',
    'Start-ElevatedProcess $arguments',
    '-EncodedCommand',
    'DSH_TAILNET_CONSENT_FILE',
    'Set-Content -LiteralPath $consent',
    '{"version":1,"enabled":true}',
  ]) assert.equal(script.includes(text), true, text)
  assert.equal(script.includes('New-NetFirewallRule'), false, 'elevated work belongs to the encoded payload only')
  assert.equal(script.includes('$PSCommandPath'), false)
  assert.equal(script.includes('ScriptHash'), false)
  for (const text of [
    AUTO_LOGIN_RULE_NAME,
    'New-NetFirewallRule',
    '-Direction Inbound -Action Allow -Protocol TCP',
    '-LocalPort $port',
    '-RemoteAddress $remote',
    "'10.70.1.0/24'",
    'auto-login rule added',
  ]) assert.equal(elevated.includes(text), true, text)
})

test('autologin: token endpoint requires consent and serves only a bare token on loopback/subnet', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-server-'))
  const log = path.join(dir, 'web.log')
  const home = path.join(dir, 'home')
  const audit = path.join(dir, 'autologin.log')
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(log, `dsh web: http://127.0.0.1:3080/?token=${TOKEN}\n`)
  let server = null
  try {
    server = await startAutoLoginServer({
      ip: '127.0.0.1', cidrs: ['10.70.1.0/24'], dshHome: home, logPath: log, env: {}, auditLogPath: audit,
    })
    assert.ok(server)
    const denied = await fetch(`http://127.0.0.1:${AUTO_LOGIN_PORT}/__dsh_tailnet/login-token`)
    assert.equal(denied.status, 403)
    assert.equal(await fetchAutoLoginToken('127.0.0.1', { timeoutMs: 1000 }), null)

    writeAutoLoginConsent(home)
    assert.equal(await fetchAutoLoginToken('127.0.0.1', { timeoutMs: 1000 }), TOKEN)
    const auditText = fs.readFileSync(audit, 'utf8')
    assert.match(auditText, /token served to 127\.0\.0\.1/)
    assert.equal(auditText.includes(TOKEN), false)
    const notFound = await fetch(`http://127.0.0.1:${AUTO_LOGIN_PORT}/other`)
    assert.equal(notFound.status, 404)
  } finally {
    stopAutoLoginServer()
    try { if (server) server.close() } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: token endpoint serves the live Host launch token provider, not a log file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-provider-'))
  const home = path.join(dir, 'home')
  fs.mkdirSync(home, { recursive: true })
  const providerToken = 'P'.repeat(43)
  let token = providerToken
  let server = null
  try {
    server = await startAutoLoginServer({
      ip: '127.0.0.1', cidrs: ['10.70.1.0/24'], dshHome: home, env: {},
      auditLogPath: path.join(dir, 'autologin.log'), logPath: path.join(dir, 'missing.log'),
      getToken: () => token,
    })
    assert.ok(server)
    writeAutoLoginConsent(home)
    const rawJson = (path) => new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port: AUTO_LOGIN_PORT, path, method: 'GET', agent: false,
        headers: { host: `127.0.0.1:${AUTO_LOGIN_PORT}`, connection: 'close' },
      }, (res) => {
        let body = ''
        res.on('data', (chunk) => { body += String(chunk) })
        res.on('end', () => resolve({ status: res.statusCode, body }))
      })
      req.on('error', reject)
      req.end()
    })
    const served = await rawJson('/__dsh_tailnet/login-token')
    assert.equal(served.status, 200)
    assert.deepEqual(JSON.parse(served.body), { v: 1, token: providerToken })
    token = ''
    assert.equal((await rawJson('/__dsh_tailnet/login-token')).status, 503)
    token = 'too-short'
    assert.equal((await rawJson('/__dsh_tailnet/login-token')).status, 503)
  } finally {
    stopAutoLoginServer()
    if (server) try { server.close() } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
  }
})


test('autologin: token endpoint rejects a foreign Host header (DNS rebinding)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-host-'))
  const log = path.join(dir, 'web.log')
  const audit = path.join(dir, 'autologin.log')
  const home = path.join(dir, 'home')
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(log, `dsh web: http://127.0.0.1:3080/?token=${TOKEN}\n`)
  let server = null
  try {
    server = await startAutoLoginServer({
      ip: '127.0.0.1', cidrs: ['10.70.1.0/24'], dshHome: home, logPath: log, env: {}, auditLogPath: audit,
    })
    assert.ok(server)
    writeAutoLoginConsent(home)
    assert.equal(await rawGet('/__dsh_tailnet/login-token', '127.0.0.1:3081'), 200)
    assert.equal(await rawGet('/__dsh_tailnet/login-token', 'attacker.example:3081'), 403)
    assert.equal(await rawGet('/__dsh_tailnet/login-token', '127.0.0.1'), 403)
    const auditText = fs.readFileSync(audit, 'utf8')
    assert.equal((auditText.match(/token served to /g) || []).length, 1)
    assert.match(auditText, /token served to 127\.0\.0\.1/)
  } finally {
    stopAutoLoginServer()
    try { if (server) server.close() } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: optional DSH_TAILNET_AUTO_LOGIN_ALLOW narrows allowed peers', () => {
  assert.equal(parseAutoLoginAllowlist(''), null)
  assert.equal(parseAutoLoginAllowlist('   '), null)
  const rules = parseAutoLoginAllowlist('10.70.1.22, 10.70.2.0/24, bogus, 10.70.3.0/33')
  assert.equal(rules.length, 2)
  assert.equal(isAllowedAutoLoginPeer('10.70.1.22', ['10.70.1.0/24'], rules), true)
  assert.equal(isAllowedAutoLoginPeer('10.70.1.23', ['10.70.1.0/24'], rules), false)
  assert.equal(isAllowedAutoLoginPeer('10.70.2.55', ['10.70.1.0/24'], rules), true)
  assert.equal(isAllowedAutoLoginPeer('::ffff:10.70.2.55', ['10.70.1.0/24'], rules), true)
  assert.equal(isAllowedAutoLoginPeer('127.0.0.1', ['10.70.1.0/24'], rules), true)
  assert.equal(isAllowedAutoLoginPeer('10.70.9.9', ['10.70.9.0/24'], parseAutoLoginAllowlist('bogus')), false)
  assert.deepEqual(parseAutoLoginAllowlist('10.70.1.22/'), [])
  assert.deepEqual(parseAutoLoginAllowlist('10.70.2.0//24'), [])
  const invalid = parseAutoLoginAllowlist('10.70.1.22/, 10.70.2.0//24, 10.70.3.0/24/1, 10.70.4.0/24.0, 10.70.5.0/0x18, 10.70.6.0/+24, 10.70.7.0/00, 10.70.8.0/ 24')
  assert.deepEqual(invalid, [])
  assert.equal(isAllowedAutoLoginPeer('10.70.1.23', ['10.70.0.0/16'], invalid), false)
  assert.deepEqual(parseAutoLoginAllowlist('10.70.1.22/0').map((rule) => rule.prefix), [0])
  assert.deepEqual(parseAutoLoginAllowlist('10.70.1.22/32').map((rule) => rule.prefix), [32])
  assert.deepEqual(parseAutoLoginAllowlist('10.70.1.22/24').map((rule) => rule.prefix), [24])
})

test('autologin: DSH_TAILNET_AUTO_LOGIN_ALLOW is parsed for the running server', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-allow-env-'))
  const log = path.join(dir, 'web.log')
  const audit = path.join(dir, 'autologin.log')
  const home = path.join(dir, 'home')
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(log, `dsh web: http://127.0.0.1:3080/?token=${TOKEN}\n`)
  let server = null
  try {
    server = await startAutoLoginServer({
      ip: '127.0.0.1', cidrs: ['10.70.1.0/24'], dshHome: home, logPath: log, auditLogPath: audit,
      env: { DSH_TAILNET_AUTO_LOGIN_ALLOW: '10.70.1.22/, 10.70.2.0/24' },
    })
    assert.ok(server)
    const auditText = fs.readFileSync(audit, 'utf8')
    assert.match(auditText, /auto-login allowlist active: 1 rule\(s\)/)
  } finally {
    stopAutoLoginServer()
    try { if (server) server.close() } catch {}
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: disposal or abort during in-flight listen closes the endpoint', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-cancel-'))
  const home = path.join(dir, 'home')
  fs.mkdirSync(home, { recursive: true })
  writeAutoLoginConsent(home)
  const interfaces = { 'ZeroTier One [aaaaaaaaaaaaaaaa]': [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.255.255.0' }] }
  const common = {
    env: { DSH_HOME: home }, platform: 'win32', interfaces, dshHome: home,
    getLoginToken: () => TOKEN, auditLogPath: path.join(dir, 'audit.log'),
  }
  const endpoint = `http://127.0.0.1:${AUTO_LOGIN_PORT}/__dsh_tailnet/login-token`
  try {
    const byDispose = ensureAutoLogin(common)
    stopAutoLoginServer()
    assert.deepEqual(await byDispose, { enabled: false, reason: 'cancelled' })
    await assert.rejects(fetch(endpoint))

    const controller = new AbortController()
    const byAbort = ensureAutoLogin({ ...common, signal: controller.signal })
    controller.abort()
    assert.deepEqual(await byAbort, { enabled: false, reason: 'cancelled' })
    await assert.rejects(fetch(endpoint))
  } finally {
    stopAutoLoginServer()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: consent launch encodes prompt and elevated payload without temp files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-autologin-launch-'))
  try {
    let captured = null
    const spawnImpl = (command, args, options) => {
      captured = { command, args, options }
      const child = new EventEmitter()
      child.unref = () => {}
      queueMicrotask(() => child.emit('exit', 0))
      return child
    }
    const granted = await promptAutoLoginConsent({
      env: {}, dshHome: dir, cidrs: ['10.70.1.0/24'], spawnImpl, platform: 'win32',
    })
    assert.equal(granted, false)
    assert.ok(captured)
    assert.equal(captured.command, 'powershell.exe')
    assert.equal(captured.args.includes('-File'), false)
    assert.equal(captured.args.includes('-EncodedCommand'), true)
    assert.equal(captured.args.filter((arg) => arg === '-EncodedCommand').length, 1)
    assert.equal(captured.options.env.DSH_TAILNET_CONSENT_FILE, path.join(dir, 'dsh-tailnet-auto-login.json'))
    const decodedPrompt = Buffer.from(captured.args[captured.args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le')
    const expectedElevated = buildAutoLoginElevatedScript({ remoteCidrs: ['10.70.1.0/24'] })
    const elevatedMatch = decodedPrompt.match(/\[string\]\$ElevatedCommand = '([A-Za-z0-9+/=]+)'/)
    assert.ok(elevatedMatch, 'prompt must carry the elevated payload')
    assert.equal(Buffer.from(elevatedMatch[1], 'base64').toString('utf16le'), expectedElevated)
    assert.equal(decodedPrompt, buildAutoLoginPromptScript({
      remoteCidrs: ['10.70.1.0/24'],
      elevatedCommand: encodePowerShellCommand(expectedElevated),
    }).replace(/^\uFEFF/, ''))
    assert.equal(decodedPrompt.includes('New-NetFirewallRule'), false)
    assert.equal(decodedPrompt.includes('-ScriptHash'), false)
    assert.equal(decodedPrompt.includes('10.70.1.5'), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('autologin: consent prompt CIDR list is capped to keep the outer EncodedCommand below the Windows limit', () => {
  const cidrs = Array.from({ length: 100 }, (_, i) => '10.0.' + i + '.0/24')
  const elevated = buildAutoLoginElevatedScript({ remoteCidrs: cidrs })
  const prompt = buildAutoLoginPromptScript({ remoteCidrs: cidrs, elevatedCommand: encodePowerShellCommand(elevated) })
  assert.equal(MAX_PROMPT_CIDRS, 48)
  assert.ok(encodePowerShellCommand(prompt).length < 30000, 'encoded prompt must stay well below 32767 chars')
  assert.ok(prompt.includes('10.0.47.0/24'))
  assert.equal(prompt.includes('10.0.48.0/24'), false)
  assert.ok(elevated.includes("'10.0.47.0/24'"))
  assert.equal(elevated.includes("'10.0.48.0/24'"), false)
})
