import test from 'node:test'
import assert from 'node:assert/strict'

import {
  FIREWALL_LOG_FILE,
  FIREWALL_PORT,
  FIREWALL_RULE_NAME,
  buildFirewallElevatedScript,
  buildFirewallPromptScript,
  firewallRemoteCidrs,
  promptFirewallAccess,
} from '../../lib/host/firewall.js'
import { encodePowerShellCommand, MAX_PROMPT_CIDRS } from '../../lib/host/powershell-prompt.js'

test('firewall: remote CIDRs follow ZeroTier adapters and the /24–/30 scope', () => {
  const interfaces = {
    Ethernet: [{ family: 'IPv4', address: '192.168.1.5', netmask: '255.255.255.0' }],
    'ZeroTier One [aaaaaaaaaaaaaaaa]': [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
    'ZeroTier One [bbbbbbbbbbbbbbbb]': [{ family: 'IPv4', address: '10.88.0.5', netmask: '255.255.255.252' }],
    'ZeroTier One [cccccccccccccccc]': [{ family: 'IPv4', address: '10.71.2.5', netmask: '255.255.0.0' }],
  }
  assert.deepEqual(firewallRemoteCidrs({ interfaces }), ['10.70.1.0/24', '10.71.2.0/24', '10.88.0.4/30'])
  assert.deepEqual(firewallRemoteCidrs({ interfaces: () => interfaces }), ['10.70.1.0/24', '10.71.2.0/24', '10.88.0.4/30'])
  assert.deepEqual(firewallRemoteCidrs({ interfaces: { Ethernet: interfaces.Ethernet } }), [])
  assert.deepEqual(firewallRemoteCidrs({ interfaces: () => { throw new Error('no interfaces') } }), [])
})

test('firewall: prompt is fixed and the elevated rule payload is encoded separately', () => {
  const cidrs = ['10.70.1.0/24']
  const elevated = buildFirewallElevatedScript({ remoteCidrs: cidrs })
  const prompt = buildFirewallPromptScript({ remoteCidrs: cidrs, elevatedCommand: encodePowerShellCommand(elevated) })
  assert.equal(prompt.charCodeAt(0), 0xFEFF)
  for (const needle of [
    FIREWALL_RULE_NAME,
    '$port = ' + FIREWALL_PORT,
    "'" + FIREWALL_LOG_FILE + "'",
    'Get-NetFirewallRule',
    'MessageBoxButtons]::OKCancel',
    'function Show-ConsentPrompt',
    'Show-ConsentPrompt $message',
    'function Test-ElevatedPayload',
    'function Start-ElevatedProcess',
    '-EncodedCommand',
    'Start-ElevatedProcess $arguments',
    '-Verb RunAs',
    '$PSCommandPath',
  ]) {
    if (needle === '$PSCommandPath') assert.equal(prompt.includes(needle), false, 'prompt must not re-read a mutable script file')
    else assert.equal(prompt.includes(needle), true, needle)
  }
  assert.equal(prompt.includes('New-NetFirewallRule'), false, 'elevated work belongs to the encoded payload only')
  assert.equal(prompt.includes('-ScriptHash'), false)
  for (const needle of [
    'New-NetFirewallRule',
    '-Direction Inbound -Action Allow -Protocol TCP',
    '-RemoteAddress $remote',
    '-Profile Any',
    '-LocalPort $port',
    "'10.70.1.0/24'",
    'elevated: rule added',
  ]) assert.equal(elevated.includes(needle), true, needle)
  // Bad port inputs fall back to the fixed default instead of being interpolated.
  const fallback = buildFirewallPromptScript({ port: 'bad', elevatedCommand: 'payload' })
  assert.equal(fallback.includes('$port = ' + FIREWALL_PORT), true)
  assert.equal(fallback.includes('"$port"'), false)
  // Keep the encoded prompt well under the 32767-char Windows command line limit.
  assert.ok(encodePowerShellCommand(prompt).length < 30000)
})

test('firewall: promptFirewallAccess is a no-op off Windows or without running ZeroTier', async () => {
  assert.deepEqual(await promptFirewallAccess({ platform: 'linux' }), { started: false, reason: 'unsupported' })
  assert.deepEqual(await promptFirewallAccess({
    platform: 'win32',
    interfaces: () => ({}),
    env: {},
  }), { started: false, reason: 'zerotier-not-running' })
})

test('firewall: existing rule is reused only when port, profile and remote subnets match exactly', () => {
  const script = buildFirewallPromptScript()
  for (const needle of [
    'Get-NetFirewallPortFilter',
    'Get-NetFirewallAddressFilter',
    'Convert-MaskToPrefix',
    'ConvertTo-FirewallCidr',
    'Get-ExpectedRemote',
    '([string]$_.Profile) -eq "Any"',
    '([string]$portFilter.Protocol).ToUpperInvariant() -ne "TCP"',
    '($ports -join ",") -ne ([string]$port)',
    '($actual -join ",") -eq $want',
  ]) {
    assert.equal(script.includes(needle), true, 'script should check ' + needle)
  }
  // The old short-circuit treated any same-name enabled inbound allow rule as
  // sufficient, regardless of port, profile or remote scope.
  assert.equal(script.includes('Select-Object -First 1'), false)
  // Windows returns mask form (10.x/255.255.255.0) for rules created with CIDR;
  // both sides are normalized before comparing.
  assert.equal(script.includes('Convert-MaskToPrefix $mask'), true)
})

test('firewall: prompt launch encodes both payloads and never passes a temp file', async () => {
  const calls = []
  const fakeSpawn = (command, args, options) => {
    calls.push({ command, args, options })
    return { on() { return this }, unref() { return this } }
  }
  const interfaces = {
    'ZeroTier One [aaaaaaaaaaaaaaaa]': [{ family: 'IPv4', address: '10.70.1.5', netmask: '255.255.255.0' }],
  }
  const result = await promptFirewallAccess({
    platform: 'win32', interfaces, env: {}, spawnImpl: fakeSpawn, probePortImpl: async () => true,
  })
  assert.deepEqual(result, { started: true, cidrs: ['10.70.1.0/24'] })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].command, 'powershell.exe')
  const args = calls[0].args
  assert.equal(args.includes('-File'), false)
  assert.equal(args.includes('-EncodedCommand'), true)
  assert.equal(args.filter((arg) => arg === '-EncodedCommand').length, 1)
  const encodedPrompt = args[args.indexOf('-EncodedCommand') + 1]
  const decodedPrompt = Buffer.from(encodedPrompt, 'base64').toString('utf16le')
  const expectedElevated = buildFirewallElevatedScript({ remoteCidrs: ['10.70.1.0/24'] })
  const elevatedMatch = decodedPrompt.match(/\[string\]\$ElevatedCommand = '([A-Za-z0-9+/=]+)'/)
  assert.ok(elevatedMatch, 'prompt must carry the elevated payload')
  assert.equal(Buffer.from(elevatedMatch[1], 'base64').toString('utf16le'), expectedElevated)
  assert.equal(decodedPrompt, buildFirewallPromptScript({
    remoteCidrs: ['10.70.1.0/24'],
    elevatedCommand: encodePowerShellCommand(expectedElevated),
  }).replace(/^\uFEFF/, ''))
  assert.equal(decodedPrompt.includes('10.70.1.5'), false, 'local adapter address is not baked into the prompt')
  assert.equal(decodedPrompt.includes('New-NetFirewallRule'), false)
  assert.equal(args.includes('-ScriptHash'), false)
})

test('firewall: prompt CIDR list is capped to keep the outer EncodedCommand below the Windows limit', () => {
  const cidrs = Array.from({ length: 100 }, (_, i) => '10.0.' + i + '.0/24')
  const elevated = buildFirewallElevatedScript({ remoteCidrs: cidrs })
  const prompt = buildFirewallPromptScript({ remoteCidrs: cidrs, elevatedCommand: encodePowerShellCommand(elevated) })
  assert.equal(MAX_PROMPT_CIDRS, 48)
  assert.ok(encodePowerShellCommand(prompt).length < 30000, 'encoded prompt must stay well below 32767 chars')
  assert.ok(prompt.includes('10.0.47.0/24'))
  assert.equal(prompt.includes('10.0.48.0/24'), false)
  assert.ok(elevated.includes("'10.0.47.0/24'"))
  assert.equal(elevated.includes("'10.0.48.0/24'"), false)
})

test('firewall: promptFirewallAccess reports and launches only the capped CIDR list', async () => {
  const interfaces = {}
  for (let i = 0; i < 60; i++) {
    const id = i.toString(16).padStart(16, '0')
    interfaces['ZeroTier One [' + id + ']'] = [{ family: 'IPv4', address: '10.1.' + i + '.5', netmask: '255.255.255.0' }]
  }
  const all = firewallRemoteCidrs({ interfaces })
  assert.equal(all.length, 60)
  const calls = []
  const fakeSpawn = (command, args) => {
    calls.push({ command, args })
    return { on() { return this }, unref() { return this } }
  }
  const result = await promptFirewallAccess({
    platform: 'win32', interfaces, env: {}, spawnImpl: fakeSpawn, probePortImpl: async () => true,
  })
  assert.equal(result.started, true)
  assert.deepEqual(result.cidrs, all.slice(0, MAX_PROMPT_CIDRS))
  const encodedPrompt = calls[0].args[calls[0].args.indexOf('-EncodedCommand') + 1]
  assert.ok(encodedPrompt.length < 30000)
  const prompt = Buffer.from(encodedPrompt, 'base64').toString('utf16le')
  assert.ok(prompt.includes(all[47]))
  assert.equal(prompt.includes(all[48]), false)
})
