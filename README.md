# Usage Meter for Antigravity (agy)

An Orca plugin that shows Antigravity (`agy`) CLI usage in Orca's status bar and in a
right-sidebar panel.

Orca 1.4.280 removed its built-in Antigravity usage meter. Upstream pull request
[stablyai/orca#51483](https://github.com/stablyai/orca/pull/51483) proposes bringing it back the
same way this plugin works. If it is merged, uninstall this plugin and use the built-in meter.

It never runs `agy` and makes no network request. `agy` already receives its usage limits while you use
it in a terminal and pipes it to its status line command. This plugin installs a small wrapper for
that command, which copies the `quota` part to a local file; the plugin reads that file.

```
agy (terminal) -> status line JSON on stdin -> statusline-mirror.sh -> quota-mirror/accounts/<email>.json
                                                    '-> your own status line command (output unchanged)
Orca plugin worker -> watches the folder -> status bar item "AG 5h 39% · 7d 54%" + panel
```

![Orca status bar showing agy usage](images/cover.png)

## Can this get my Google account flagged?

We found no statement from Google on whether it allows this kind of use, so the risk may not be
zero. Here is what the plugin does, what Google says, and what is still unknown (checked on
2026-11-29).

### What the plugin does and doesn't do

- It never starts `agy`, including `agy -p /usage`, which Orca's removed meter ran.
- It never reads or uses your Google login or tokens.
- It makes no network requests and sends no prompts.
- It only copies the usage data, account email and plan that `agy` passes to its
  [documented status line command](https://antigravity.google/docs/cli/statusline) while you use it.
  The copy stays on your computer.

### What Google's documents say

- **[Terms](https://antigravity.google/terms):** "Using third party software, tools, or services to
  access the Service (e.g. using OpenClaw with Antigravity OAuth) is a breach of this Agreement."
  It may be grounds for suspension or termination. The terms also list "using the Service in
  connection with products not provided by us" as something you must not do. That wording is broad.
- **[FAQ](https://antigravity.google/docs/faq):** "Wrapping agy inside third-party coding agents or
  applications, or automating account rotation, is not supported under consumer plans."
- **[Status line docs](https://antigravity.google/docs/cli/statusline):** the CLI "runs your
  command" and "pipes the session state as JSON to its stdin". The documented fields include
  `quota`, `email` and `plan_tier`.

Our reading is that copying what `agy` hands to your own status line command doesn't access the
service or wrap `agy`. Google hasn't confirmed that reading.

### How this compares with other ways to show usage

The replies below are from Google's developer forum. They come from accounts that answer there
regularly; we could not confirm that they work for Google.

| Way to get usage | Forum reply | This plugin |
| --- | --- | --- |
| Running `agy -p /usage` from an app | [Not supported on consumer plans](https://discuss.ai.google.dev/t/203283), even for read-only commands | Doesn't do it |
| Reading your OAuth token to call the quota endpoint | [Not permitted, can result in suspension](https://discuss.ai.google.dev/t/203779) | Doesn't do it |
| Letting Codex or Claude Code delegate work to `agy` | [Not supported on consumer plans](https://discuss.ai.google.dev/t/200697), even if you approve each step | Doesn't do it |
| Reading the status line data | [Asked on 2026-08-18, no reply](https://discuss.ai.google.dev/t/178823) | This is what it does |

A [reply about suspensions](https://discuss.ai.google.dev/t/201416) names these triggers: connecting
third-party software or OAuth bridges, wrapping `agy -p` or `agy acp` inside external agent
harnesses, and automating account rotation. The suspended user in that thread also had a status
line configured and thought it an unlikely cause; the actual cause isn't stated.

### What we don't know

- Whether Google approves of status line data being shown in another app.
- How Google detects violations, so we can't rule out a mistaken flag.

Other tools you use with `agy` are not covered by any of this. If your account matters more to you
than a usage meter, check usage in the Antigravity app instead.

## What you see

- **Status bar:** `AG 5h <used>% · 7d <used>%` for the pool your current agy model draws from
  (Gemini, or Claude · GPT). Plain text like Orca's own usage meters, with a warning icon from 80%
  used. Hover for both pools and when the current one resets.
- **Panel** (gauge icon in the right sidebar): one card per Google account agy has been signed in
  with, each with both pools' 5-hour and weekly bars and reset times.

## Install

1. Install the plugin from Orca (Settings → Plugins) or from a terminal:

   ```sh
   orca plugin install yohangwak/orca-agy-quota-mirror
   ```

   Orca lists the access it asks for. It runs a Node worker with your user's access, as every
   `trusted-worker` plugin does: review the list and approve it.

2. On start the plugin writes the wrapper script to
   `~/.gemini/antigravity-cli/quota-mirror/statusline-mirror.sh` (it needs agy's folder
   `~/.gemini/antigravity-cli` to exist, so install agy and run it once). The panel shows the exact
   path.

3. Back up agy's settings, then set `statusLine.command` in
   `~/.gemini/antigravity-cli/settings.json` to the wrapper path:

   ```sh
   cp -p ~/.gemini/antigravity-cli/settings.json ~/.gemini/antigravity-cli/settings.json.bak
   ```

   **a) You have no status line command yet:**

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "/Users/you/.gemini/antigravity-cli/quota-mirror/statusline-mirror.sh"
     }
   }
   ```

   With no command to hand off to, the wrapper draws agy's own default footer row
   (`? for shortcuts` on the left, `mode · model · effort` on the right).

   **b) You already have one:** keep it, and put the wrapper path in front of it. Everything after
   the wrapper path (the old command and its arguments) receives agy's input unchanged and its
   output is shown as before:

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "/Users/you/.gemini/antigravity-cli/quota-mirror/statusline-mirror.sh /Users/you/.gemini/antigravity-cli/statusline.sh"
     }
   }
   ```

   Keep any other keys your `statusLine` object already has. New agy sessions pick up the change,
   then open agy in a terminal once and the panel fills in.

## Requirements

macOS or Linux, and [`jq`](https://jqlang.org/) on your `PATH` (the wrapper uses it; without it
nothing is mirrored and the default footer falls back to `? for shortcuts`).

## Privacy

- The wrapper reads only what agy already pipes to its status line command.
- Snapshots include the account email and plan. They are written only under
  `~/.gemini/antigravity-cli/quota-mirror/` with owner-only permissions (`0600`).
- No network requests, and agy is never started by the plugin.

## Limits

- Values update when agy starts or is used in a terminal. An idle agy left open does not refresh
  its usage figures (observed 30 minutes, 2026-11-28), but usage only grows while you use it. Usage from the
  Antigravity app, other computers, or Orca's own Antigravity chat after that is not included,
  so every reading shows its age.
- A window whose reset time has passed shows as reset (0%), since a limit only refills.
- agy keeps one login per machine; each account's card is its last reading.

## Uninstall

1. Restore `statusLine.command` in `~/.gemini/antigravity-cli/settings.json` to your previous
   command (or the `.bak` backup), or remove the wrapper path from the front of it.
2. Uninstall the plugin in Orca (Settings → Plugins), or `orca plugin uninstall
   yohangwak.agy-quota-mirror`. For a copy loaded from a folder: `orca plugin dev unload .`.
3. Optionally delete `~/.gemini/antigravity-cli/quota-mirror/`.

## Develop

The plugin key while dev-loaded from a folder is `local.agy-quota-mirror`.

```sh
orca plugin dev load . --json      # approve with the fingerprint it prints
npx tsc -p .                       # type check (needs typescript and @types/node)
orca plugin test .                 # src/*.test.ts; the wrapper tests need bash and jq
orca plugin check .                # renders the panel scenarios in src/panel.check.ts
orca plugin validate .
orca plugin shot local.agy-quota-mirror --panel quota --width 340 --json
orca plugin shot local.agy-quota-mirror --status-bar --json
```

The wrapper script is the string `WRAPPER_SCRIPT` in `src/wrapper.ts`; the worker writes it to disk,
so edit it there. `AGY_QUOTA_MIRROR_DIR` moves the snapshot folder for the wrapper and the tests only.

## License

MIT

This project is not affiliated with or endorsed by Google. Antigravity is a Google product.
