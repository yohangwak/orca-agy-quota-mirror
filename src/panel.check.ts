// Scenarios for `orca plugin check` and `orca plugin shot --scenario`. The panel asks the worker
// for the quota, so each scenario stands in for that answer. Example data only.
import { defineCheck } from 'orca/testing'
import { quotaView, type Snapshot } from './quota'

const now = Date.parse('2026-11-28T10:00:00Z')

const example: Snapshot = {
  schema: 1,
  written_at: '2026-11-28T09:50:00Z',
  account: 'user@example.com',
  plan: 'Google AI Pro',
  model: 'Gemini 4 Neon (High)',
  quota: {
    'gemini-5h': { remaining_fraction: 0.61, reset_time: '2026-11-28T12:40:00Z' },
    'gemini-weekly': { remaining_fraction: 0.46, reset_time: '2026-12-03T07:20:00Z' },
    '3p-5h': { remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
    '3p-weekly': { remaining_fraction: 0.82, reset_time: '2026-12-03T07:20:00Z' }
  }
}

export default defineCheck({
  quota: {
    requests: {
      'quota.get': { view: quotaView([example], now, null, '/Users/you/.gemini/antigravity-cli/quota-mirror/statusline-mirror.sh'), now }
    }
  },
  empty: {
    requests: {
      'quota.get': {
        view: quotaView([], now, null, '/Users/you/.gemini/antigravity-cli/quota-mirror/statusline-mirror.sh'),
        now
      }
    }
  }
})
