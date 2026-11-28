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
  /** Set when the mirror folder could not be read. */
  problem: string | null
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
    fiveHour: windowView(quota[`${id}-5h`], '5시간', now),
    weekly: windowView(quota[`${id}-weekly`], '주간', now)
  })).filter((pool) => pool.fiveHour !== null || pool.weekly !== null)
  if (pools.length === 0) return null
  const model = typeof snapshot.model === 'string' ? snapshot.model : null
  const preferred = poolFor(model)
  const activePool = pools.some((pool) => pool.id === preferred) ? preferred : pools[0].id
  return {
    account: typeof snapshot.account === 'string' && snapshot.account ? snapshot.account : '알 수 없는 계정',
    plan: typeof snapshot.plan === 'string' ? snapshot.plan : null,
    model,
    writtenAt,
    activePool,
    pools
  }
}

export function quotaView(snapshots: readonly Snapshot[], now: number, problem: string | null = null): QuotaView {
  const byAccount = new Map<string, AccountView>()
  for (const snapshot of snapshots) {
    const view = accountView(snapshot, now)
    if (!view) continue
    const previous = byAccount.get(view.account)
    if (!previous || previous.writtenAt < view.writtenAt) byAccount.set(view.account, view)
  }
  const accounts = [...byAccount.values()].sort((a, b) => b.writtenAt - a.writtenAt)
  return { accounts, problem }
}

export function ago(from: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - from) / 60_000))
  if (minutes < 1) return '방금'
  if (minutes < 60) return `${minutes}분 전`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}시간 전`
  return `${Math.floor(hours / 24)}일 전`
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
  if (window.state === 'unused') return `${window.label} 미사용`
  if (window.state === 'reset') return `${window.label} 재설정됨`
  return `${window.label} ${window.usedPercent}% (${clock(window.resetAt as number, now)} 재설정)`
}

export function summaryText(view: QuotaView, now: number): string {
  if (view.accounts.length === 0) {
    return view.problem ?? '아직 받은 한도가 없습니다. agy를 터미널에서 한 번 열면 채워집니다.'
  }
  const lines: string[] = []
  for (const account of view.accounts) {
    lines.push(`${account.account}${account.plan ? ` · ${account.plan}` : ''} — ${ago(account.writtenAt, now)} 값`)
    for (const pool of account.pools) {
      const parts = [windowLine(pool.fiveHour, now), windowLine(pool.weekly, now)].filter(Boolean)
      lines.push(`  ${pool.label}: ${parts.join(' · ')}`)
    }
  }
  lines.push('출처: agy 터미널 상태줄. 그 뒤에 다른 곳에서 쓴 양은 빠져 있습니다.')
  return lines.join('\n')
}

function shortWindow(prefix: string, window: WindowView | null): string | null {
  if (!window) return null
  return `${prefix} ${window.usedPercent}%`
}

export function statusBarView(view: QuotaView, now: number): StatusBarView {
  const current = view.accounts[0]
  if (!current) {
    return { text: 'AG –', tone: 'neutral', icon: 'gauge', tooltip: summaryText(view, now) }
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
    tooltip: summaryText(view, now)
  }
}
