import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const clientDir = path.join(root, 'src', 'client')

function readClient(file) {
  return fs.readFileSync(path.join(clientDir, file), 'utf8').replace(/\r\n?/g, '\n')
}

// Client fragments are concatenated into one browser bundle, not imported as
// modules, so parse their single dictionary object literals directly.
function dictionary(source, name) {
  const start = source.indexOf(`const ${name} = `)
  assert.ok(start >= 0, `missing dictionary ${name}`)
  const open = source.indexOf('{', start)
  const close = source.indexOf('\n};', open)
  assert.ok(close > open, `unterminated dictionary ${name}`)
  const literal = source.slice(open, close + 2)
  // Count `'key':` at line start or after a comma so same-line duplicates are caught too.
  const declaredKeys = [...literal.matchAll(/(?:^|,)\s*(['"])([^'"]+)\1\s*:/gm)].map((match) => match[2])
  // eslint-disable-next-line no-new-func -- evaluate a plain object literal from a client fragment
  const value = new Function(`return (${literal})`)()
  // Object literals silently keep the last duplicate key; compare with the source count.
  assert.equal(Object.keys(value).length, declaredKeys.length, `${name}: duplicate dictionary keys`)
  return value
}

function placeholderNames(text) {
  return [...String(text).matchAll(/\{[^}]+\}/g)].map((match) => match[0]).sort()
}

test('i18n: EN/ZH dictionaries match keys and placeholders; literal t() keys exist', () => {
  const i18nSource = readClient('i18n.js')
  const settingsSource = readClient('settings.js')
  const dictionaries = [
    ['shared', dictionary(i18nSource, 'TAILNET_EN'), dictionary(i18nSource, 'TAILNET_ZH')],
    ['settings', dictionary(settingsSource, 'TAILNET_SETTINGS_EN'), dictionary(settingsSource, 'TAILNET_SETTINGS_ZH')],
  ]
  for (const [label, en, zh] of dictionaries) {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), `${label}: EN/ZH keys differ`)
    for (const key of Object.keys(en)) {
      assert.equal(typeof en[key], 'string', `${label} ${key}: EN not a string`)
      assert.equal(typeof zh[key], 'string', `${label} ${key}: ZH not a string`)
      assert.ok(en[key].length > 0 && zh[key].length > 0, `${label} ${key}: empty copy`)
      assert.deepEqual(placeholderNames(zh[key]), placeholderNames(en[key]), `${label} ${key}: placeholder mismatch`)
    }
  }

  const known = new Set([...Object.keys(dictionaries[0][1]), ...Object.keys(dictionaries[1][1])])
  for (const file of ['sidebar.js', 'hostview.js', 'controller.js', 'settings.js']) {
    for (const match of readClient(file).matchAll(/\bt\(['"]([^'"]+)['"]/g)) {
      assert.ok(known.has(match[1]), `${file}: literal t('${match[1]}') is missing from dictionaries`)
    }
  }
})
