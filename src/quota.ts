// Pure logic: turns the snapshots the agy status line wrapper writes into what the status bar
// item and the panel show. No I/O here, so tests can feed it plain objects and a fixed clock.

export type Bucket = {
  remaining_fraction?: number
  reset_time?: string
  reset_in_seconds?: number
  disabled?: boolean
}

export type Snapshot = {
  schema?: number
  written_at?: string
  account?: string | null
  plan?: string | null
  model?: string | null
  quota?: Record<string, Bucket | undefined>
}

export type Tone = 'neutral' | 'success' | 'warning' | 'danger'

/** `live`: a window with a reset ahead. `reset`: its reset time has passed since the snapshot.
 *  `unused`: agy reports a full window that has not started (reset time 1970). */
export type WindowState = 'live' | 'reset' | 'unused'

export type WindowView = {
  label: string
  usedPercent: number
  resetAt: number | null
  state: WindowState
  tone: Tone
}

export type PoolId = 'gemini' | '3p'

export type PoolView = {
  id: PoolId
  label: string
  fiveHour: WindowView | null
  weekly: WindowView | null
}

export type AccountView = {
  account: string
  plan: string | null
  model: string | null
  writtenAt: number
  /** The pool the account's current model draws from. */
  activePool: PoolId
  pools: PoolView[]
}

export type QuotaView = {
  /** Most recently written first. */
  accounts: AccountView[]
  /** Set when the mirror folder could not be read or set up. */
  problem: string | null
  /** Absolute path of the wrapper script agy's statusLine.command must point at; null when the
   *  worker could not install it. */
  wrapperPath: string | null
}

export type StatusBarView = {
  text: string
  /** Always neutral: Orca's own usage meters leave status bar text uncoloured. */
  tone: Tone
  /** `warning` from Orca's warning level (80% used), otherwise `gauge`. */
  icon: 'gauge' | 'warning'
  tooltip: string
}

/** Orca's usage levels (usage-health-tone.ts): yellow from 80% used, red from 90%. */
export const WARNING_PERCENT = 80
export const URGENT_PERCENT = 90

/** Orca refuses a whole statusBar.update whose tooltip is longer, and shows it on one line. */
export const TOOLTIP_MAX_LENGTH = 256

const POOLS: readonly { id: PoolId; label: string }[] = [
  { id: 'gemini', label: 'Gemini' },
  { id: '3p', label: 'Claude · GPT' }
]

export function toneFor(usedPercent: number): Tone {
  if (usedPercent >= URGENT_PERCENT) return 'danger'
  if (usedPercent >= WARNING_PERCENT) return 'warning'
  return 'success'
}

export function windowView(bucket: Bucket | undefined, label: string, now: number): WindowView | null {
  if (!bucket || bucket.disabled === true) return null
  const remaining = bucket.remaining_fraction
  if (typeof remaining !== 'number' || !Number.isFinite(remaining)) return null
  const parsed = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN
  const resetAt = Number.isFinite(parsed) && parsed > 0 ? parsed : null
  if (resetAt === null) {
    // agy sends reset_time 1970 for a window that has not started; it is untouched.
    if (remaining >= 1) return { label, usedPercent: 0, resetAt: null, state: 'unused', tone: 'success' }
    return null
  }
  if (resetAt <= now) return { label, usedPercent: 0, resetAt, state: 'reset', tone: 'success' }
  const usedPercent = Math.min(100, Math.max(0, Math.round((1 - remaining) * 100)))
  return { label, usedPercent, resetAt, state: 'live', tone: toneFor(usedPercent) }
}

function poolFor(model: string | null): PoolId {
  return model === null || model.toLowerCase().includes('gemini') ? 'gemini' : '3p'
}

export function accountView(snapshot: Snapshot, now: number): AccountView | null {
  const writtenAt = typeof snapshot.written_at === 'string' ? Date.parse(snapshot.written_at) : NaN
  const quota = snapshot.quota
  if (!Number.isFinite(writtenAt) || !quota || typeof quota !== 'object') return null
  const pools = POOLS.map(({ id, label }) => ({
    id,
    label,
    fiveHour: windowView(quota[`${id}-5h`], '5h', now),
    weekly: windowView(quota[`${id}-weekly`], 'weekly', now)
  })).filter((pool) => pool.fiveHour !== null || pool.weekly !== null)
  if (pools.length === 0) return null
  const model = typeof snapshot.model === 'string' ? snapshot.model : null
  const preferred = poolFor(model)
  const activePool = pools.some((pool) => pool.id === preferred) ? preferred : pools[0].id
  return {
    account: typeof snapshot.account === 'string' && snapshot.account ? snapshot.account : 'Unknown account',
    plan: typeof snapshot.plan === 'string' ? snapshot.plan : null,
    model,
    writtenAt,
    activePool,
    pools
  }
}

export function quotaView(
  snapshots: readonly Snapshot[],
  now: number,
  problem: string | null = null,
  wrapperPath: string | null = null
): QuotaView {
  const byAccount = new Map<string, AccountView>()
  for (const snapshot of snapshots) {
    const view = accountView(snapshot, now)
    if (!view) continue
    const previous = byAccount.get(view.account)
    if (!previous || previous.writtenAt < view.writtenAt) byAccount.set(view.account, view)
  }
  const accounts = [...byAccount.values()].sort((a, b) => b.writtenAt - a.writtenAt)
  return { accounts, problem, wrapperPath }
}

export function ago(from: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - from) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.floor(hours / 24)} d ago`
}

export function clock(at: number, now: number): string {
  const date = new Date(at)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const sameDay = new Date(now).toDateString() === date.toDateString()
  return sameDay ? `${hh}:${mm}` : `${date.getMonth() + 1}/${date.getDate()} ${hh}:${mm}`
}

function windowLine(window: WindowView | null, now: number): string {
  if (!window) return ''
  if (window.state === 'unused') return `${window.label} not started`
  if (window.state === 'reset') return `${window.label} reset`
  return `${window.label} ${window.usedPercent}% (resets ${clock(window.resetAt as number, now)})`
}

/** What to do when nothing has been mirrored yet. */
export function emptyText(wrapperPath: string | null): string {
  const target = wrapperPath ? `to ${wrapperPath}` : 'to the wrapper script'
  return `No usage yet. Set agy's status line command (statusLine.command in ~/.gemini/antigravity-cli/settings.json) ${target}, then open agy in a terminal once.`
}

export function summaryText(view: QuotaView, now: number): string {
  if (view.accounts.length === 0) {
    return view.problem ?? emptyText(view.wrapperPath)
  }
  const lines: string[] = []
  for (const account of view.accounts) {
    lines.push(`${account.account}${account.plan ? ` · ${account.plan}` : ''} — updated ${ago(account.writtenAt, now)}`)
    for (const pool of account.pools) {
      const parts = [windowLine(pool.fiveHour, now), windowLine(pool.weekly, now)].filter(Boolean)
      lines.push(`  ${pool.label}: ${parts.join(' · ')}`)
    }
  }
  lines.push("Source: agy's terminal status line. Usage elsewhere since then is not included.")
  return lines.join('\n')
}

function shortWindow(prefix: string, window: WindowView | null): string | null {
  if (!window) return null
  return `${prefix} ${window.usedPercent}%`
}

function tooltipPool(pool: PoolView, withResets: boolean, now: number): string {
  const parts = [pool.fiveHour, pool.weekly]
    .filter((window): window is WindowView => window !== null)
    .map((window) => {
      if (window.state === 'unused') return `${window.label} not started`
      if (window.state === 'reset') return `${window.label} reset`
      const reset = withResets ? ` (resets ${clock(window.resetAt as number, now)})` : ''
      return `${window.label} ${window.usedPercent}%${reset}`
    })
  return `${pool.label} ${parts.join(' · ')}`
}

/** One short line for the hover text: reset times for the pool in use only. The full per-account
 *  summary stays in the panel and the command. */
export function tooltipText(view: QuotaView, now: number): string {
  const current = view.accounts[0]
  let text: string
  if (!current) {
    text = view.problem ?? 'No usage yet. Open the Antigravity usage panel for setup.'
  } else {
    const active = current.pools.find((pool) => pool.id === current.activePool) ?? current.pools[0]
    const others = view.accounts.length - 1
    text = [
      tooltipPool(active, true, now),
      ...current.pools.filter((pool) => pool !== active).map((pool) => tooltipPool(pool, false, now)),
      `updated ${ago(current.writtenAt, now)}`,
      ...(others > 0 ? [`${current.account} (+${others} more in the panel)`] : [])
    ].join(' | ')
  }
  return text.length <= TOOLTIP_MAX_LENGTH ? text : `${text.slice(0, TOOLTIP_MAX_LENGTH - 1)}…`
}

export function statusBarView(view: QuotaView, now: number): StatusBarView {
  const current = view.accounts[0]
  if (!current) {
    return { text: 'AG –', tone: 'neutral', icon: 'gauge', tooltip: tooltipText(view, now) }
  }
  const pool = current.pools.find((candidate) => candidate.id === current.activePool) ?? current.pools[0]
  const parts = [shortWindow('5h', pool.fiveHour), shortWindow('7d', pool.weekly)].filter(Boolean)
  const worst = [pool.fiveHour, pool.weekly]
    .filter((window): window is WindowView => window !== null)
    .reduce((max, window) => Math.max(max, window.usedPercent), 0)
  return {
    text: `AG ${parts.join(' · ')}`,
    tone: 'neutral',
    icon: worst >= WARNING_PERCENT ? 'warning' : 'gauge',
    tooltip: tooltipText(view, now)
  }
}
