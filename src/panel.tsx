// The right-sidebar panel: one card per Google account agy has been signed in with, each showing
// the Gemini and Claude · GPT pools. It asks the worker, which only reads local snapshot files.
import {
  atom,
  Badge,
  Callout,
  Card,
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
      ? '아직 시작 안 함'
      : window.state === 'reset'
        ? '재설정됨'
        : `${clock(window.resetAt as number, now)} 재설정`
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
      <Progress label={`${window.label} 사용률`} labelHidden value={window.usedPercent} />
    </Stack>
  )
}

function Pool(props: { pool: PoolView; active: boolean; now: number }) {
  const { pool, active, now } = props
  return (
    <Stack gap="sm">
      <Row gap="xs">
        <Text weight="semibold">{pool.label}</Text>
        {active ? <Badge tone="accent">현재 모델</Badge> : null}
      </Row>
      <WindowRow window={pool.fiveHour} now={now} />
      <WindowRow window={pool.weekly} now={now} />
    </Stack>
  )
}

function Account(props: { account: AccountView; now: number }) {
  const { account, now } = props
  const description = [account.plan, account.model, `${ago(account.writtenAt, now)} 값`].filter(Boolean).join(' · ')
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
  if (current === null) return <Text muted>불러오는 중…</Text>
  const { view, now } = current
  if (view.accounts.length === 0) {
    return (
      <EmptyState
        icon="gauge"
        title="아직 받은 한도가 없습니다"
        description="agy를 터미널에서 한 번 열면 agy 상태줄이 한도를 넘겨 주고, 여기에 채워집니다. 이 플러그인은 agy를 대신 실행하지 않습니다."
      />
    )
  }
  return (
    <Stack gap="md">
      <Heading level={2}>Antigravity 한도</Heading>
      {view.accounts.map((account) => (
        <Account account={account} now={now} />
      ))}
      <Callout tone="neutral" icon="info">
        agy를 터미널에서 쓰는 동안 그 상태줄이 받은 값입니다. 그 뒤에 Antigravity 앱이나 다른 맥에서 쓴 양은 빠져 있고, 재설정 시각이 지난 칸은 0%로 보입니다.
      </Callout>
    </Stack>
  )
}
