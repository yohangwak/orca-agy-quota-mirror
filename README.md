# agy Quota Mirror

An Orca plugin that shows Antigravity (`agy`) quota in Orca's status bar and a right-sidebar
panel, after Orca 1.4.280 removed its own Antigravity usage meter.

It never runs `agy` and makes no network request. `agy` already receives its quota while you use
it in a terminal and passes it to its status line script. A small wrapper around that script
copies the quota part to a local file, and the plugin reads that file.

```
agy (terminal) → status line JSON on stdin → agy/statusline-mirror.sh → quota-mirror/accounts/<email>.json
                                                  └→ your usual statusline.sh (output unchanged)
Orca plugin worker → watches the folder → status bar item "AG 5h 39% · 7d 54%" + panel
```

## What you see

- **Status bar:** `AG 5h <used>% · 7d <used>%` for the pool your current agy model draws from
  (Gemini, or Claude · GPT). Plain text like Orca's own usage meters, with a warning icon from 80% used. Hover for every
  account and pool; press it to show the same summary.
- **Panel** (gauge icon in the right sidebar): one card per Google account agy has been signed in
  with, each with both pools' 5-hour and weekly bars and reset times.

## Limits

- Values update when agy starts or is used in a terminal. An idle agy left open does not refresh
  its quota (observed 30 minutes, 2026-11-28), but quota only drops while you use it. Usage from the
  Antigravity app, other computers, or Orca's own Antigravity chat after that is not included,
  so every reading shows its age.
- A window whose reset time has passed shows as reset (0%), since quota only refills.
- agy keeps one login per machine; each account's card is its last reading.

## Install

1. Point agy's status line at the wrapper (back up the settings first):

   ```sh
   cp -p ~/.gemini/antigravity-cli/settings.json ~/.gemini/antigravity-cli/settings.json.bak
   # set statusLine.command to the absolute path of agy/statusline-mirror.sh
   ```

   The wrapper hands off to `~/.gemini/antigravity-cli/statusline.sh`; set
   `AGY_QUOTA_MIRROR_NEXT` to use another one. It writes to
   `~/.gemini/antigravity-cli/quota-mirror/` (`AGY_QUOTA_MIRROR_DIR`). It needs `jq`.
   New agy sessions pick up the change.

2. Load the plugin: `orca plugin dev load . --json`, then approve with the fingerprint it prints
   (it runs a Node worker with your user's access, as every `trusted-worker` plugin does).

## Uninstall

1. `orca plugin dev unload .`
2. Restore `statusLine.command` to `~/.gemini/antigravity-cli/statusline.sh` (or the backup).
3. Optionally delete `~/.gemini/antigravity-cli/quota-mirror/`.

## Develop

```sh
orca plugin test .       # src/quota.test.ts, src/worker.test.ts
orca plugin check .      # renders the panel
orca plugin shot local.agy-quota-mirror --panel quota --width 340 --json
orca plugin shot local.agy-quota-mirror --status-bar --json
```
