// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { QuotaView } from './quota'

export {}

declare module 'orca' {
  interface PluginRequests {
    /** The quota the worker last read from the mirror folder. */
    'quota.get': { output: { view: QuotaView; now: number } }
  }
  interface PluginPanelEvents {
    /** Posted to every open panel after a snapshot file changes. */
    'quota.changed': { view: QuotaView; now: number }
  }
}
