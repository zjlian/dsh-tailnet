import test from 'node:test'
import assert from 'node:assert/strict'

import {
  FIREWALL_LOG_FILE,
  FIREWALL_PORT,
  FIREWALL_RULE_NAME,
  buildFirewallPromptScript,
  firewallRemoteCidrs,
  promptFirewallAccess,
} from '../../lib/host/firewall.js'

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

test('firewall: prompt script carries BOM, fixed rule, OK/Cancel prompt and UAC elevation', () => {
  const script = buildFirewallPromptScript()
  assert.equal(script.charCodeAt(0), 0xFEFF)
  assert.equal(script.includes(FIREWALL_RULE_NAME), true)
  assert.equal(script.includes(`$port = ${FIREWALL_PORT}`), true)
  assert.equal(script.includes(`'${FIREWALL_LOG_FILE}'`), true)
  assert.equal(script.includes('New-NetFirewallRule'), true)
  assert.equal(script.includes('-Direction Inbound -Action Allow -Protocol TCP'), true)
  assert.equal(script.includes('-RemoteAddress $remote'), true)
  assert.equal(script.includes('-Verb RunAs'), true)
  assert.equal(script.includes('MessageBoxButtons]::OKCancel'), true)
  assert.equal(script.includes('Get-NetFirewallRule'), true)
  assert.equal(script.includes('function Test-ScriptHash'), true)
  assert.equal(script.includes('SHA256]::Create()'), true)
  assert.equal(script.includes('BitConverter]::ToString'), true)
  assert.equal(script.includes('if (-not (Test-ScriptHash $PSCommandPath))'), true)
  assert.equal(script.includes('[string]$ScriptHash'), true)
  // Bad port inputs fall back to the fixed default instead of being interpolated.
  const fallback = buildFirewallPromptScript({ port: 'bad' })
  assert.equal(fallback.includes(`$port = ${FIREWALL_PORT}`), true)
  assert.equal(fallback.includes('"$port"'), false)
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
