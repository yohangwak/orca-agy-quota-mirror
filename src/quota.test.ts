// `orca plugin test .` runs this in Node.
import { assert, test } from 'orca/testing'
import { quotaView, statusBarView, summaryText, toneFor, windowView, type Snapshot } from './quota'

const NOW = Date.parse('2026-11-28T01:00:00Z')

// Shape copied from a real snapshot the wrapper wrote on 2026-11-28 (account replaced).
const real: Snapshot = {
  schema: 1,
  written_at: '2026-11-28T00:50:24Z',
  account: 'a@example.com',
  plan: null,
  model: 'Gemini 4 Neon (High)',
  quota: {
    '3p-5h': { remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z', reset_in_seconds: 0 },
    '3p-weekly': { remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z', reset_in_seconds: 0 },
    'gemini-5h': { remaining_fraction: 0.6083804, reset_time: '2026-11-28T02:39:17Z', reset_in_seconds: 6532 },
    'gemini-weekly': { remaining_fraction: 0.46499604, reset_time: '2026-12-03T07:18:57Z', reset_in_seconds: 455312 }
  }
}

test('reads used percent from remaining_fraction', () => {
  const window = windowView(real.quota?.['gemini-5h'], '5h', NOW)
  assert.equal(window?.usedPercent, 39)
  assert.equal(window?.state, 'live')
})

test('a 1970 reset with a full window is unused, not an error', () => {
  const window = windowView(real.quota?.['3p-5h'], '5h', NOW)
  assert.equal(window?.state, 'unused')
  assert.equal(window?.usedPercent, 0)
})

test('a reset time that has passed shows the window as reset', () => {
  const later = Date.parse('2026-11-28T03:00:00Z')
  const window = windowView(real.quota?.['gemini-5h'], '5h', later)
  assert.equal(window?.state, 'reset')
  assert.equal(window?.usedPercent, 0)
})

test('status bar shows the pool of the current model', () => {
  const bar = statusBarView(quotaView([real], NOW), NOW)
  assert.equal(bar.text, 'AG 5h 39% · 7d 54%')
  assert.equal(bar.tone, 'neutral')
  assert.equal(bar.icon, 'gauge')
})

test('keeps the newest snapshot per account and lists accounts newest first', () => {
  const older = { ...real, written_at: '2026-11-28T00:10:00Z' }
  const other: Snapshot = { ...real, account: 'b@example.com', written_at: '2026-11-28T00:55:00Z' }
  const view = quotaView([older, real, other], NOW)
  assert.deepEqual(
    view.accounts.map((account) => [account.account, account.writtenAt]),
    [
      ['b@example.com', Date.parse('2026-11-28T00:55:00Z')],
      ['a@example.com', Date.parse('2026-11-28T00:50:24Z')]
    ]
  )
})

test('with nothing mirrored yet the summary says how to fill it', () => {
  const view = quotaView([], NOW)
  assert.equal(statusBarView(view, NOW).text, 'AG –')
  assert.ok(summaryText(view, NOW).includes('open agy in a terminal'))
})

test('ignores a malformed snapshot', () => {
  const view = quotaView([{ written_at: 'nope' }, { written_at: real.written_at, quota: {} }], NOW)
  assert.equal(view.accounts.length, 0)
})

test('from 80% used the status bar keeps its colour and shows a warning icon', () => {
  const heavy: Snapshot = {
    ...real,
    quota: { ...real.quota, 'gemini-weekly': { remaining_fraction: 0.15, reset_time: '2026-12-03T07:18:00Z', reset_in_seconds: 1 } }
  }
  const bar = statusBarView(quotaView([heavy], NOW), NOW)
  assert.equal(bar.text, 'AG 5h 39% · 7d 85%')
  assert.equal(bar.tone, 'neutral')
  assert.equal(bar.icon, 'warning')
  assert.equal(toneFor(79), 'success')
  assert.equal(toneFor(80), 'warning')
  assert.equal(toneFor(90), 'danger')
})

test('the hover text is one line within Orca\'s 256 characters, however long the input', () => {
  const view = quotaView([real, { ...real, account: `${'x'.repeat(300)}@example.com`, written_at: '2026-11-28T00:55:00Z' }], NOW)
  const tooltip = statusBarView(view, NOW).tooltip
  assert.ok(tooltip.length <= 256 && !tooltip.includes('\n'))
  const broken = statusBarView(quotaView([], NOW, 'p'.repeat(1000)), NOW).tooltip
  assert.equal(broken.length, 256)
})

