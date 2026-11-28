// The plugin's worker. Orca keeps it running while the plugin is enabled (it has a status bar
// item). It installs the status line wrapper next to the snapshots, then only reads the files the
// wrapper writes on this computer: it never runs agy and makes no network request.
import type { OrcaWorkerApi } from 'orca/worker'
import { existsSync, watch, type FSWatcher } from 'node:fs'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { quotaView, statusBarView, summaryText, type QuotaView, type Snapshot } from './quota'
import { installWrapper } from './wrapper'
import './protocol'

const STATUS_ITEM = 'agy-quota'
const TICK_MS = 60_000
const AGY_DIR_MISSING = "agy's folder ~/.gemini/antigravity-cli was not found. Install agy and run it once."

export function mirrorDir(): string {
  return process.env.AGY_QUOTA_MIRROR_DIR || join(homedir(), '.gemini', 'antigravity-cli', 'quota-mirror')
}

export async function readSnapshots(dir: string): Promise<{ snapshots: Snapshot[]; problem: string | null }> {
  const accountsDir = join(dir, 'accounts')
  let names: string[]
  try {
    names = (await readdir(accountsDir)).filter((name: string) => name.endsWith('.json') && !name.startsWith('.'))
  } catch {
    return { snapshots: [], problem: null }
  }
  const snapshots: Snapshot[] = []
  for (const name of names) {
    try {
      snapshots.push(JSON.parse(await readFile(join(accountsDir, name), 'utf8')) as Snapshot)
    } catch {
      // A file mid-write or hand-edited: skip it, the next write replaces it.
    }
  }
  return { snapshots, problem: null }
}

let timer: ReturnType<typeof setInterval> | null = null
let watcher: FSWatcher | null = null

export default async function activate(orca: OrcaWorkerApi): Promise<void> {
  const dir = mirrorDir()
  let view: QuotaView = { accounts: [], problem: null, wrapperPath: null }
  let wrapperPath: string | null = null
  let setupProblem: string | null = null
  let ready = false

  // Creates the snapshot folder and writes the wrapper. Retried on each tick until it works, so
  // installing agy after Orca needs no restart. Without the env override, a missing agy folder
  // means agy is not installed: create nothing.
  // Concurrent callers (the first refresh, a panel request, the tick) share one attempt.
  let setupRun: Promise<void> | null = null
  function setup(): Promise<void> {
    if (ready) return Promise.resolve()
    setupRun ??= trySetup().finally(() => {
      setupRun = null
    })
    return setupRun
  }

  async function trySetup(): Promise<void> {
    if (!process.env.AGY_QUOTA_MIRROR_DIR && !existsSync(join(homedir(), '.gemini', 'antigravity-cli'))) {
      setupProblem = AGY_DIR_MISSING
      return
    }
    try {
      await mkdir(join(dir, 'accounts'), { recursive: true, mode: 0o700 })
      wrapperPath = await installWrapper(dir)
      setupProblem = null
      ready = true
    } catch (error) {
      orca.log(`setting up ${dir} failed: ${String(error)}`)
      setupProblem = `Could not set up ${dir}: ${String(error)}`
      return
    }
    // Snapshots change while agy draws its status line; the minute tick moves ages and resets.
    try {
      let pending: ReturnType<typeof setTimeout> | null = null
      watcher = watch(join(dir, 'accounts'), () => {
        if (pending) clearTimeout(pending)
        pending = setTimeout(() => void refresh(), 500)
      })
    } catch (error) {
      orca.log(`watching ${dir} failed, using the minute tick only: ${String(error)}`)
    }
  }

  async function refresh(): Promise<void> {
    await setup()
    const { snapshots, problem } = await readSnapshots(dir)
    const now = Date.now()
    view = quotaView(snapshots, now, setupProblem ?? problem, wrapperPath)
    const bar = statusBarView(view, now)
    try {
      await orca.host.call('statusBar.update', {
        id: STATUS_ITEM,
        text: bar.text,
        tone: bar.tone,
        icon: bar.icon,
        tooltip: bar.tooltip
      })
    } catch (error) {
      orca.log(`statusBar.update failed: ${String(error)}`)
    }
    orca.panels.post('quota.changed', { view, now })
  }

  orca.panels.handle('quota.get', async () => {
    await refresh()
    return { view, now: Date.now() }
  })

  // Pressing the status bar item runs this; Orca shows a string result as-is.
  orca.commands.register('show', async () => {
    await refresh()
    return summaryText(view, Date.now())
  })

  await refresh()
  timer = setInterval(() => void refresh(), TICK_MS)
}

export function deactivate(): void {
  if (timer) clearInterval(timer)
  timer = null
  watcher?.close()
  watcher = null
}
