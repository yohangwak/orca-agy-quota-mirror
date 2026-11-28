// The right-sidebar panel: one card per Google account agy has been signed in with, each showing
// the Gemini and Claude · GPT pools. It asks the worker, which only reads local snapshot files.
import {
  atom,
  Badge,
  Callout,
  Card,
  Code,
  EmptyState,
  Heading,
  plugin,
  Progress,
  read,
  Row,
  set,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import { ago, clock, type AccountView, type PoolView, type QuotaView, type WindowView } from './quota'
import './protocol'

const state = atom<{ view: QuotaView; now: number } | null>(null)

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('quota.changed', (payload) => set(state, payload)))
  void plugin.request('quota.get').then((answer) => set(state, answer))
}

function WindowRow(props: { window: WindowView | null; now: number }) {
  const { window, now } = props
  if (!window) return null
  const note =
    window.state === 'unused'
      ? 'not started'
      : window.state === 'reset'
        ? 'reset'
        : `resets ${clock(window.resetAt as number, now)}`
  return (
    <Stack gap="xs">
      <Row justify="between">
        <Text size="sm">{window.label}</Text>
        <Row gap="xs">
          <Text size="xs" muted>
            {note}
          </Text>
          <Badge tone={window.tone}>{`${window.usedPercent}%`}</Badge>
        </Row>
      </Row>
      <Progress label={`${window.label} used`} labelHidden value={window.usedPercent} />
    </Stack>
  )
}

function Pool(props: { pool: PoolView; active: boolean; now: number }) {
  const { pool, active, now } = props
  return (
    <Stack gap="sm">
      <Row gap="xs">
        <Text weight="semibold">{pool.label}</Text>
        {active ? <Badge tone="accent">Current model</Badge> : null}
      </Row>
      <WindowRow window={pool.fiveHour} now={now} />
      <WindowRow window={pool.weekly} now={now} />
    </Stack>
  )
}

function Account(props: { account: AccountView; now: number }) {
  const { account, now } = props
  const description = [account.plan, account.model, `updated ${ago(account.writtenAt, now)}`].filter(Boolean).join(' · ')
  return (
    <Card title={account.account} description={description}>
      <Stack gap="md">
        {account.pools.map((pool) => (
          <Pool pool={pool} active={pool.id === account.activePool} now={now} />
        ))}
      </Stack>
    </Card>
  )
}

export default function Panel() {
  const current = read(state)
  if (current === null) return <Text muted>Loading…</Text>
  const { view, now } = current
  if (view.accounts.length === 0) {
    return (
      <EmptyState
        icon="gauge"
        title="No usage yet"
        description={
          view.problem ??
          "Set agy's status line command (statusLine.command in ~/.gemini/antigravity-cli/settings.json) to the path below, then open agy in a terminal once. This plugin never runs agy and makes no network request."
        }
      >
        {view.problem === null && view.wrapperPath !== null ? <Code block>{view.wrapperPath}</Code> : null}
      </EmptyState>
    )
  }
  return (
    <Stack gap="md">
      <Heading level={2}>Antigravity usage</Heading>
      {view.accounts.map((account) => (
        <Account account={account} now={now} />
      ))}
      <Callout tone="neutral" icon="info">
        These are the values agy's status line received while you used agy in a terminal. Usage in the Antigravity app or on other computers since then is not included, and a window whose reset time has passed shows 0%.
      </Callout>
    </Stack>
  )
}
