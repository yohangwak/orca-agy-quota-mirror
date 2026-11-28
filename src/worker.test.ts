// Runs src/worker.ts's activate(orca) over a mock host and a temporary mirror folder.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as main from './worker'

function mirrorWith(snapshot: object): string {
  const dir = mkdtempSync(join(tmpdir(), 'agy-quota-mirror-'))
  mkdirSync(join(dir, 'accounts'))
  writeFileSync(join(dir, 'accounts', 'a@example.com.json'), JSON.stringify(snapshot))
  return dir
}

test('updates the status bar item and answers the status bar command', async () => {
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
  assert.ok(summary.includes('5시간 75%'))
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('with no mirror folder yet it says how to fill it', async () => {
  process.env.AGY_QUOTA_MIRROR_DIR = join(tmpdir(), `agy-quota-mirror-missing-${Date.now()}`)
  const host = mockHost()
  const worker = await mountWorker(main, { host })
  const updates = host.callsOf('statusBar.update') as { text?: string }[]
  assert.equal(updates.at(-1)?.text, 'AG –')
  assert.ok(String(await worker.command('show')).includes('agy를 터미널에서'))
  await worker.deactivate()
})
