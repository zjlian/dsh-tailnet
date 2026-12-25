import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

test('build-client: CRLF source checkout produces the same LF bundle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-build-client-'))
  try {
    fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true })
    fs.mkdirSync(path.join(dir, 'src', 'client'), { recursive: true })
    fs.copyFileSync(path.join(root, 'package.json'), path.join(dir, 'package.json'))
    fs.copyFileSync(path.join(root, 'scripts', 'build-client.mjs'), path.join(dir, 'scripts', 'build-client.mjs'))
    const fragments = []
    for (const file of fs.readdirSync(path.join(root, 'src', 'client'))) {
      if (!file.endsWith('.js')) continue
      const source = fs.readFileSync(path.join(root, 'src', 'client', file), 'utf8').replace(/\r\n?/g, '\n')
      fragments.push(file)
      fs.writeFileSync(path.join(dir, 'src', 'client', file), source, 'utf8')
    }
    assert.ok(fragments.length > 0)
    const build = () => {
      execFileSync(process.execPath, ['scripts/build-client.mjs'], { cwd: dir, stdio: 'ignore' })
      return fs.readFileSync(path.join(dir, 'client.js'), 'utf8')
    }
    const lfBundle = build()
    for (const file of fragments) {
      const source = fs.readFileSync(path.join(dir, 'src', 'client', file), 'utf8')
      fs.writeFileSync(path.join(dir, 'src', 'client', file), source.replace(/\n/g, '\r\n'), 'utf8')
    }
    const crlfBundle = build()
    assert.equal(crlfBundle, lfBundle)
    assert.equal(crlfBundle.includes('\r'), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
