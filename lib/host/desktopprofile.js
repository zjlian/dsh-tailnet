/**
 * Mirror the Desktop profile's plugin stack into a Web-bootable profile.
 *
 * DSH keeps plugins per profile. The bundled CLI cannot boot the `desktop`
 * profile itself (Electron owns it), and the shipped `web` profile has only
 * built-in bundles. To make the automatically started remote DSH behave like
 * the user's Desktop (same slash commands and third-party plugins), create a
 * private profile under DSH_HOME that is a copy of the Desktop profile minus
 * the Electron-only desktop-host bundle. Its node_modules is a junction to
 * the Desktop profile's installed packages, so nothing is downloaded and the
 * source profiles are never modified.
 */

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const MIRRORED_PROFILE = 'dsh-tailnet-web'
// desktop-host is Electron-only. dsh-tailnet itself is excluded because the
// outer Desktop instance already provides the remote-control host UI; loading
// a second copy inside the remote view would duplicate "我的 DSH" and try to
// run a second auto-serve/token server on the same machine.
export const MIRROR_EXCLUDED_BUNDLES = ['@deepseek-ai/dsh-desktop-host', 'dsh-tailnet']

function readText(file) {
  try { return fs.readFileSync(file, 'utf8') } catch { return null }
}

function readJson(file) {
  const text = readText(file)
  if (text === null) return null
  try { return JSON.parse(text) } catch { return null }
}

function writeIfChanged(file, content) {
  const old = readText(file)
  if (old === content) return false
  fs.writeFileSync(file, content, 'utf8')
  return true
}

function extractWelcomeNotice(patchText) {
  if (typeof patchText !== 'string') return ''
  const match = patchText.match(/^[ \t]*welcomeNoticeVersion:[ \t]*([^\s#]+)/m)
  return match ? match[1] : ''
}

/**
 * The preview/welcome notice is acknowledged by writing a volatile
 * `welcomeNoticeVersion` into the profile's patch. Desktop and Web profiles
 * acknowledge independently. If we copy Desktop's stale value, the remote view
 * shows the notice again even though the user already dismissed it in Web;
 * and clicking it in the remote view would be overwritten on the next sync.
 * Preserve the mirrored profile's own acknowledgement, else the Web profile's,
 * else Desktop's.
 */
function mergeWelcomeNotice(desktopPatch, webPatch, existingTargetPatch) {
  if (typeof desktopPatch !== 'string') return desktopPatch
  const desktopValue = extractWelcomeNotice(desktopPatch)
  const targetValue = extractWelcomeNotice(existingTargetPatch)
  // A target value equal to Desktop's is just the stale value we copied on an
  // earlier sync; only a different target value proves the user acknowledged
  // the notice in the mirrored profile itself.
  const chosen = (targetValue && targetValue !== desktopValue ? targetValue : '') || extractWelcomeNotice(webPatch) || desktopValue
  if (!chosen) return desktopPatch
  if (desktopValue) {
    return desktopPatch.replace(/^([ \t]*welcomeNoticeVersion:[ \t]*)([^\s#]+)/m, `$1${chosen}`)
  }
  return `${desktopPatch.replace(/\s*$/, '')}\n\n# dsh-tailnet: inherit the Web profile's welcome-notice acknowledgement\n- id: ui-settings-general\n  config:\n    welcomeNoticeVersion: ${chosen}\n`
}

function sameLinkTarget(target, source) {
  try {
    const current = path.resolve(path.dirname(target), fs.readlinkSync(target))
    const wanted = path.resolve(source)
    const matches = process.platform === 'win32'
      ? current.toLowerCase() === wanted.toLowerCase()
      : current === wanted
    // Windows file-type symlinks can match the readlink string yet not be
    // usable as a directory. Only reuse a link that actually resolves to one.
    return matches && fs.statSync(target).isDirectory()
  } catch {
    return false
  }
}

function ensureNodeModulesJunction(target, source) {
  let existing = null
  try { existing = fs.lstatSync(target) } catch {}
  if (existing) {
    if (existing.isSymbolicLink()) {
      // Reuse a junction that already points at this Desktop node_modules;
      // deleting and recreating it on every sync is needless churn.
      if (sameLinkTarget(target, source)) return
      try { fs.unlinkSync(target) } catch { fs.rmdirSync(target) }
    } else if (existing.isDirectory()) {
      fs.rmSync(target, { recursive: true, force: true })
    } else {
      fs.unlinkSync(target)
    }
  }
  fs.symlinkSync(source, target, 'junction')
}

/**
 * Prepare the mirrored profile. Returns null (caller falls back to `web`) when
 * there is no usable Desktop profile. Never throws for a missing/invalid
 * Desktop profile; callers may still catch filesystem errors.
 *
 * @returns {{profile: string, changed: boolean, bundles: number, fingerprint: string} | null}
 */
export function prepareDesktopWebProfile(dshHome) {
  if (typeof dshHome !== 'string' || dshHome.trim() === '') return null
  const profiles = path.join(dshHome, 'profiles')
  const desktop = path.join(profiles, 'desktop')
  const target = path.join(profiles, MIRRORED_PROFILE)
  const desktopPkg = readJson(path.join(desktop, 'package.json'))
  if (!desktopPkg || !desktopPkg.dsh || !desktopPkg.dsh.profile || !Array.isArray(desktopPkg.dsh.profile.bundles)) return null
  const desktopModules = path.join(desktop, 'node_modules')
  let modulesStat = null
  try { modulesStat = fs.statSync(desktopModules) } catch {}
  if (!modulesStat || !modulesStat.isDirectory()) return null

  const bundles = []
  for (const bundle of desktopPkg.dsh.profile.bundles) {
    if (typeof bundle !== 'string' || bundle === '' || MIRROR_EXCLUDED_BUNDLES.includes(bundle) || bundles.includes(bundle)) continue
    bundles.push(bundle)
  }
  // A plugin dependency may declare a DSH bundle even if the desktop profile's
  // bundle list was written by an older plugin-manager version; include it.
  const dependencies = desktopPkg.dependencies !== null && typeof desktopPkg.dependencies === 'object'
    ? Object.fromEntries(Object.entries(desktopPkg.dependencies).filter(([name]) => !MIRROR_EXCLUDED_BUNDLES.includes(name)))
    : {}
  for (const name of Object.keys(dependencies)) {
    if (bundles.includes(name)) continue
    const meta = readJson(path.join(desktopModules, ...name.split('/'), 'package.json'))
    if (meta && meta.dsh && meta.dsh.bundle) bundles.push(name)
  }
  if (!bundles.includes('@deepseek-ai/dsh-base') || !bundles.includes('@deepseek-ai/dsh-web-app')) return null

  const pkg = {
    ...desktopPkg,
    name: `dsh-profile-${MIRRORED_PROFILE}`,
    dsh: {
      ...desktopPkg.dsh,
      profile: { ...desktopPkg.dsh.profile, bundles },
    },
    dependencies,
  }
  const pkgText = `${JSON.stringify(pkg, null, 2)}\n`
  const desktopPatchText = readText(path.join(desktop, 'cordis.patch.yml'))
  const existingTargetPatch = readText(path.join(target, 'cordis.patch.yml'))
  const webPatchText = readText(path.join(profiles, 'web', 'cordis.patch.yml'))
  const patchText = mergeWelcomeNotice(desktopPatchText, webPatchText, existingTargetPatch)
  const cordisText = readText(path.join(desktop, 'cordis.yml'))
  const fingerprint = crypto.createHash('sha256')
    .update(pkgText).update('\0')
    .update(patchText === null ? '' : patchText).update('\0')
    .update(cordisText === null ? '' : cordisText)
    .digest('hex')

  fs.mkdirSync(target, { recursive: true })
  writeIfChanged(path.join(target, 'package.json'), pkgText)
  if (patchText !== null) writeIfChanged(path.join(target, 'cordis.patch.yml'), patchText)
  if (cordisText !== null) writeIfChanged(path.join(target, 'cordis.yml'), cordisText)
  ensureNodeModulesJunction(path.join(target, 'node_modules'), desktopModules)
  const markerFile = path.join(target, '.dsh-tailnet-sync')
  const changed = readText(markerFile) !== fingerprint
  writeIfChanged(markerFile, fingerprint)
  return { profile: MIRRORED_PROFILE, changed, bundles: bundles.length, fingerprint }
}
