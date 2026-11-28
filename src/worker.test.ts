// Runs src/worker.ts's activate(orca) over a mock host and a temporary mirror folder.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { existsSync, mkdtempSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker'

function mirrorWith(snapshot: object): string {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quota-mirror-'))
  mkdirSync(join(dir, 'accounts'))
  writeFileSync(join(dir, 'accounts', 'a@example.com.json'), JSON.stringify(snapshot))
  return dir
}

test('updates the status bar item and answers the show command', async () => {
  const resetSoon = new Date(Date.now() + 2 * 3600_000).toISOString()
  process.env.AGY_QUOTA_MIRROR_DIR = mirrorWith({
    written_at: new Date().toISOString(),
    account: 'a@example.com',
    model: 'Gemini 4 Neon (High)',
    quota: { 'gemini-5h': { remaining_fraction: 0.25, reset_time: resetSoon } }
  })
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  const updates = host.callsOf('statusBar.update') as { text?: string; tone?: string; icon?: string }[]
  assert.equal(updates.at(-1)?.text, 'AG 5h 75%')
  // Orca's usage meters keep status bar text uncoloured, and 75% is below its 80% warning level.
  assert.equal(updates.at(-1)?.tone, 'neutral')
  assert.equal(updates.at(-1)?.icon, 'gauge')
  const summary = String(await worker.command('show'))
  assert.ok(summary.includes('a@example.com'))
  assert.ok(summary.includes('5h 75%'))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('with no mirror folder yet it says how to fill it', async () => {
  process.env.AGY_QUOTA_MIRROR_DIR = join(tmpdir(), `agy-quota-mirror-missing-${Date.now()}`)
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  const updates = host.callsOf('statusBar.update') as { text?: string }[]
  assert.equal(updates.at(-1)?.text, 'AG –')
  const summary = String(await worker.command('show'))
  assert.ok(summary.includes('open agy in a terminal'))
  // The empty state names the exact command to set: the wrapper the worker just installed.
  assert.ok(summary.includes(join(String(process.env.AGY_QUOTA_MIRROR_DIR), 'statusline-mirror.sh')))
  assert.ok(existsSync(join(String(process.env.AGY_QUOTA_MIRROR_DIR), 'statusline-mirror.sh')))
  await worker.deactivate()
})

test('without agy installed it creates nothing and says so', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agy-quota-mirror-home-'))
  const savedHome = process.env.HOME
  const savedDir = process.env.AGY_QUOTA_MIRROR_DIR
  delete process.env.AGY_QUOTA_MIRROR_DIR
  process.env.HOME = home
  try {
    const host = mockHost()
    const worker = await mountWorker(main, { host })
    const updates = host.callsOf('statusBar.update') as { text?: string; tooltip?: string }[]
    assert.equal(updates.at(-1)?.text, 'AG –')
    assert.equal(
      updates.at(-1)?.tooltip,
      "agy's folder ~/.gemini/antigravity-cli was not found. Install agy and run it once."
    )
    assert.equal(existsSync(join(home, '.gemini')), false)
    await worker.deactivate()
  } finally {
    process.env.HOME = savedHome
    if (savedDir !== undefined) process.env.AGY_QUOTA_MIRROR_DIR = savedDir
  }
})

test('with agy installed it writes the wrapper under quota-mirror', async () => {
  const home = mkdtempSync(join(tmpdir(), 'agy-quota-mirror-home-'))
  mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true })
  const savedHome = process.env.HOME
  const savedDir = process.env.AGY_QUOTA_MIRROR_DIR
  delete process.env.AGY_QUOTA_MIRROR_DIR
  process.env.HOME = home
  try {
    const host = mockHost()
    const worker = await mountWorker(main, { host })
    const wrapper = join(home, '.gemini', 'antigravity-cli', 'quota-mirror', 'statusline-mirror.sh')
    assert.equal(statSync(wrapper).mode & 0o777, 0o755)
    assert.ok(String(await worker.command('show')).includes(wrapper))
    await worker.deactivate()
  } finally {
    process.env.HOME = savedHome
    if (savedDir !== undefined) process.env.AGY_QUOTA_MIRROR_DIR = savedDir
  }
})

// Orca refuses the whole statusBar.update when the tooltip passes 256 characters, which froze the
// status bar in 0.1.0. A long address with both pools is the case that did it.
test('a long account address and both pools still update the status bar', async () => {
  const at = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString()
  process.env.AGY_QUOTA_MIRROR_DIR = mirrorWith({
    written_at: new Date().toISOString(),
    account: `${'long.name.'.repeat(6)}@example.com`,
    plan: 'Google AI Pro',
    model: 'Gemini 4 Neon (High)',
    quota: {
      'gemini-5h': { remaining_fraction: 0.61, reset_time: at(2) },
      'gemini-weekly': { remaining_fraction: 0.46, reset_time: at(72) },
      '3p-5h': { remaining_fraction: 0.9, reset_time: at(3) },
      '3p-weekly': { remaining_fraction: 0.98, reset_time: at(120) }
    }
  })
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  // Stop the worker before asserting: a failed assert must not leave its timer running.
  await worker.deactivate()
  const updates = host.callsOf('statusBar.update') as { text?: string; tooltip?: string }[]
  assert.deepEqual(worker.refusals, [])
  assert.equal(updates.at(-1)?.text, 'AG 5h 39% · 7d 54%')
  const tooltip = String(updates.at(-1)?.tooltip)
  assert.ok(tooltip.length <= 256, `tooltip is ${tooltip.length} characters`)
  assert.ok(!tooltip.includes('\n'))
})
