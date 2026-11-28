// Runs the wrapper script text from src/wrapper.ts with bash against a temporary snapshot folder.
import { assert, test } from 'orca/testing'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installWrapper, WRAPPER_SCRIPT } from './wrapper'

// bash is not there on Windows: those tests are not registered.
const posixTest: typeof test = process.platform === 'win32' ? () => Promise.resolve() : test
const LEFT = '? for shortcuts'

function setup(): { dir: string; script: string } {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quota-wrapper-'))
  const script = join(dir, 'statusline-mirror.sh')
  writeFileSync(script, WRAPPER_SCRIPT, { mode: 0o755 })
  return { dir, script }
}

function run(script: string, dir: string, input: string, args: string[] = []) {
  const result = spawnSync('/bin/bash', [script, ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, AGY_QUOTA_MIRROR_DIR: join(dir, 'out') }
  })
  assert.equal(result.status, 0)
  return result.stdout
}

const quotaPayload = {
  email: 'user@example.com',
  plan_tier: 'Google AI Pro',
  cycle_mode: 'auto',
  model: { display_name: 'Gemini 4 Neon (High)', effort: 'high' },
  terminal_width: 60,
  quota: { 'gemini-5h': { remaining_fraction: 0.6, reset_time: '2026-11-28T02:39:17Z' } }
}

posixTest(
  'a quota payload is mirrored and the default footer row is printed',
  () => {
    const { dir, script } = setup()
    const stdout = run(script, dir, JSON.stringify(quotaPayload) + '\n')
    const file = join(dir, 'out', 'accounts', 'user@example.com.json')
    const snapshot = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(snapshot.schema, 1)
    assert.equal(snapshot.account, 'user@example.com')
    assert.equal(snapshot.plan, 'Google AI Pro')
    assert.equal(snapshot.model, 'Gemini 4 Neon (High)')
    assert.deepEqual(snapshot.quota, quotaPayload.quota)
    assert.ok(Number.isFinite(Date.parse(snapshot.written_at)))
    assert.equal(statSync(file).mode & 0o777, 0o600)
    assert.equal(statSync(join(dir, 'out', 'latest.json')).mode & 0o777, 0o600)
    const right = 'auto · Gemini 4 Neon · high'
    assert.equal(stdout, LEFT + ' '.repeat(60 - LEFT.length - right.length) + right + '\n')
    assert.equal(stdout.length, 61)
    // No temporary files are left behind.
    assert.deepEqual(readdirSync(join(dir, 'out', 'accounts')), ['user@example.com.json'])
  }
)

posixTest(
  'with a command it hands the input over byte for byte and still mirrors',
  () => {
    const { dir, script } = setup()
    const input = JSON.stringify(quotaPayload) + '\n'
    const stdout = run(script, dir, input, ['cat'])
    assert.equal(stdout, input)
    assert.ok(statSync(join(dir, 'out', 'accounts', 'user@example.com.json')).isFile())
  }
)

posixTest(
  'a payload without quota writes no snapshot but still prints the row',
  () => {
    const { dir, script } = setup()
    const stdout = run(script, dir, JSON.stringify({ ...quotaPayload, quota: {} }))
    assert.ok(stdout.startsWith(LEFT))
    assert.ok(stdout.endsWith('auto · Gemini 4 Neon · high\n'))
    assert.deepEqual(readdirSync(join(dir, 'out', 'accounts')), [])
  }
)

posixTest(
  'without a model or width it prints only the shortcuts hint',
  () => {
    const { dir, script } = setup()
    assert.equal(run(script, dir, JSON.stringify({ email: 'a@example.com' })), LEFT + '\n')
    assert.equal(run(script, dir, 'not json'), LEFT + '\n')
  }
)

posixTest('installWrapper writes an executable script once and then leaves it alone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quota-install-'))
  const path = await installWrapper(dir)
  assert.equal(path, join(dir, 'statusline-mirror.sh'))
  assert.equal(statSync(path).mode & 0o777, 0o755)
  assert.equal(readFileSync(path, 'utf8'), WRAPPER_SCRIPT)
  const before = statSync(path)
  assert.equal(await installWrapper(dir), path)
  const after = statSync(path)
  assert.equal(after.ino, before.ino)
  assert.equal(after.mtimeMs, before.mtimeMs)
  writeFileSync(path, '#!/bin/bash\necho old\n')
  await installWrapper(dir)
  assert.equal(readFileSync(path, 'utf8'), WRAPPER_SCRIPT)
  assert.deepEqual(readdirSync(dir), ['statusline-mirror.sh'])
})
