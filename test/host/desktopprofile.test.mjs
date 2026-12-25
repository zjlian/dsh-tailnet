import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { prepareDesktopWebProfile, MIRRORED_PROFILE } from '../../lib/host/desktopprofile.js'

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-profile-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const desktop = path.join(home, 'profiles', 'desktop')
  fs.mkdirSync(path.join(desktop, 'node_modules', 'dsh-tailnet'), { recursive: true })
  fs.mkdirSync(path.join(desktop, 'node_modules', 'dsh-better-ptc'), { recursive: true })
  fs.writeFileSync(path.join(desktop, 'node_modules', 'dsh-tailnet', 'package.json'), JSON.stringify({ name: 'dsh-tailnet', dsh: { bundle: { patch: './cordis.patch.yml' } } }))
  fs.writeFileSync(path.join(desktop, 'node_modules', 'dsh-better-ptc', 'package.json'), JSON.stringify({ name: 'dsh-better-ptc', dsh: { bundle: { patch: './cordis.patch.yml' } } }))
  fs.writeFileSync(path.join(desktop, 'package.json'), JSON.stringify({
    name: 'dsh-profile-desktop',
    private: true,
    dsh: { profile: { bundles: [
      '@deepseek-ai/dsh-base',
      '@deepseek-ai/dsh-web-app',
      '@deepseek-ai/dsh-desktop-host',
      '@deepseek-ai/dsh-experimental-auto-review',
      'dsh-tailnet',
      'dsh-better-ptc',
    ] } },
    dependencies: { 'dsh-tailnet': 'link:D:/plugins/dsh-tailnet', 'dsh-better-ptc': 'link:D:/plugins/dsh-better-ptc' },
  }))
  fs.writeFileSync(path.join(desktop, 'cordis.patch.yml'), '- id: agent-default-model\n  config:\n    provider: magpie\n')
  fs.writeFileSync(path.join(desktop, 'cordis.yml'), 'plugins: {}\n')
  return { home, desktop }
}

test('desktopprofile: mirrors Desktop bundles, config and node_modules into a private Web profile', (t) => {
  const { home, desktop } = fixture(t)
  const result = prepareDesktopWebProfile(home)
  assert.equal(result.profile, MIRRORED_PROFILE)
  assert.equal(result.changed, true)
  assert.equal(result.bundles, 4)
  const target = path.join(home, 'profiles', MIRRORED_PROFILE)
  const pkg = JSON.parse(fs.readFileSync(path.join(target, 'package.json'), 'utf8'))
  assert.deepEqual(pkg.dsh.profile.bundles, [
    '@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-experimental-auto-review', 'dsh-better-ptc',
  ])
  assert.equal('dsh-tailnet' in pkg.dependencies, false)
  assert.equal(pkg.dependencies['dsh-better-ptc'], 'link:D:/plugins/dsh-better-ptc')
  assert.equal(fs.readFileSync(path.join(target, 'cordis.patch.yml'), 'utf8'), fs.readFileSync(path.join(desktop, 'cordis.patch.yml'), 'utf8'))
  assert.equal(fs.readlinkSync(path.join(target, 'node_modules')), desktop + path.sep + 'node_modules')
  // Second sync is stable.
  assert.equal(prepareDesktopWebProfile(home).changed, false)
})

test('desktopprofile: includes a dependency bundle not yet listed and detects later changes', (t) => {
  const { home, desktop } = fixture(t)
  const pkgPath = path.join(desktop, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((name) => name !== 'dsh-better-ptc')
  pkg.dependencies['dsh-tailnet'] = 'link:D:/plugins/dsh-tailnet-v2'
  fs.writeFileSync(pkgPath, JSON.stringify(pkg))
  const first = prepareDesktopWebProfile(home)
  const targetPkg = JSON.parse(fs.readFileSync(path.join(home, 'profiles', MIRRORED_PROFILE, 'package.json'), 'utf8'))
  assert.ok(targetPkg.dsh.profile.bundles.includes('dsh-better-ptc'))
  assert.equal(first.changed, true)
  pkg.dsh.profile.bundles.push('dsh-new-plugin')
  fs.writeFileSync(pkgPath, JSON.stringify(pkg))
  assert.equal(prepareDesktopWebProfile(home).changed, true)
})

test('desktopprofile: returns null without a usable Desktop profile', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tailnet-profile-empty-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  assert.equal(prepareDesktopWebProfile(home), null)
  assert.equal(prepareDesktopWebProfile(''), null)
})

test('desktopprofile: inherits Web welcome acknowledgement and preserves the mirror own acknowledgement', (t) => {
  const { home, desktop } = fixture(t)
  fs.writeFileSync(path.join(desktop, 'cordis.patch.yml'), '- id: ui-settings-general\n  config:\n    welcomeNoticeVersion: 2026-08-13.1\n- id: other\n')
  const web = path.join(home, 'profiles', 'web')
  fs.mkdirSync(web, { recursive: true })
  fs.writeFileSync(path.join(web, 'cordis.patch.yml'), '- id: ui-settings-general\n  config:\n    welcomeNoticeVersion: 2026-09-28.1\n')
  prepareDesktopWebProfile(home)
  const targetPatch = path.join(home, 'profiles', MIRRORED_PROFILE, 'cordis.patch.yml')
  assert.match(fs.readFileSync(targetPatch, 'utf8'), /welcomeNoticeVersion: 2026-09-28\.1/)
  assert.equal(prepareDesktopWebProfile(home).changed, false)

  // The user acknowledges the notice in the remote view: that local value must
  // survive the next mirror sync instead of reverting to Desktop's stale one.
  fs.writeFileSync(targetPatch, fs.readFileSync(targetPatch, 'utf8').replace('2026-09-28.1', '2026-10-01.1'))
  const result = prepareDesktopWebProfile(home)
  assert.equal(result.changed, true)
  assert.match(fs.readFileSync(targetPatch, 'utf8'), /welcomeNoticeVersion: 2026-10-01\.1/)
  assert.equal(prepareDesktopWebProfile(home).changed, false)
})

test('desktopprofile: reuses an existing node_modules junction that already points at the desktop profile', (t) => {
  const { home } = fixture(t)
  prepareDesktopWebProfile(home)
  const junction = path.join(home, 'profiles', MIRRORED_PROFILE, 'node_modules')
  const before = fs.readlinkSync(junction)
  const original = fs.symlinkSync
  let calls = 0
  fs.symlinkSync = function (...args) { calls += 1; return original.apply(this, args) }
  try {
    assert.equal(prepareDesktopWebProfile(home).changed, false)
  } finally {
    fs.symlinkSync = original
  }
  assert.equal(calls, 0)
  assert.equal(fs.readlinkSync(junction), before)
  assert.equal(fs.statSync(path.join(junction, 'dsh-better-ptc')).isDirectory(), true)
})
test('desktopprofile: rebuilds a matching node_modules symlink that is not a usable directory (file-type symlink)', (t) => {
  const { home } = fixture(t)
  prepareDesktopWebProfile(home)
  const junction = path.join(home, 'profiles', MIRRORED_PROFILE, 'node_modules')
  const before = fs.readlinkSync(junction)
  const originalStat = fs.statSync
  const originalSymlink = fs.symlinkSync
  let calls = 0
  fs.statSync = function (p, ...rest) {
    if (p === junction) { const error = new Error('EACCES: not a directory'); error.code = 'EACCES'; throw error }
    return originalStat.call(this, p, ...rest)
  }
  fs.symlinkSync = function (...args) { calls += 1; return originalSymlink.apply(this, args) }
  try {
    prepareDesktopWebProfile(home)
  } finally {
    fs.statSync = originalStat
    fs.symlinkSync = originalSymlink
  }
  assert.equal(calls, 1)
  assert.equal(fs.readlinkSync(junction), before)
  assert.equal(fs.statSync(path.join(junction, 'dsh-better-ptc')).isDirectory(), true)
})
