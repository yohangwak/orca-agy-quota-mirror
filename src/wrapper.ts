// The agy status line wrapper, kept in code so there is one source: the worker writes it next to
// the snapshots (src/worker.ts) and the tests run exactly this text (src/wrapper.test.ts).
import { chmod, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

export const WRAPPER_NAME = 'statusline-mirror.sh'

export const WRAPPER_SCRIPT = `#!/bin/bash
# agy statusLine wrapper installed by the Orca "Usage Meter for Antigravity (agy)" plugin (needs jq).
#
# agy pipes its status JSON (model, account email, plan, quota) to its statusLine command each
# time it draws the status line. This copies the quota part to a local file per account, then
# prints the status line. It never runs agy and never touches the network.
#
# Use it as agy's statusLine.command, either alone:
#   /path/to/statusline-mirror.sh
# or in front of the status line command you already use (its arguments follow):
#   /path/to/statusline-mirror.sh /path/to/your-statusline.sh --your-flag
OUT_DIR="\${AGY_QUOTA_MIRROR_DIR:-$(cd "$(dirname "\${BASH_SOURCE[0]}")" 2>/dev/null && pwd)}"
# Byte-exact stdin, trailing newline included.
INPUT=$(cat; printf x)
INPUT=\${INPUT%x}
# Snapshots hold the account email: owner-only files. The subshell keeps umask and output away
# from the status line below.
(
  umask 077
  mkdir -p "$OUT_DIR/accounts"
  tmp="$OUT_DIR/.snap.$$"
  if printf '%s' "$INPUT" | jq -c --arg now "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '
      select((.quota // {}) | length > 0)
      | {schema: 1, written_at: $now,
         account: (.email // null),
         plan: (.plan_tier // null),
         model: (.model.display_name // .model.id // null),
         quota: .quota}' > "$tmp" && [ -s "$tmp" ]; then
    account=$(jq -j '.account // "unknown"' "$tmp" | tr -c 'A-Za-z0-9@._+-' '_')
    [ -n "$account" ] || account=unknown
    cp -f "$tmp" "$OUT_DIR/accounts/.$account.$$" && mv -f "$OUT_DIR/accounts/.$account.$$" "$OUT_DIR/accounts/$account.json"
    mv -f "$tmp" "$OUT_DIR/latest.json"
  fi
  rm -f "$tmp" "$OUT_DIR/accounts/.$account.$$"
) >/dev/null 2>&1
if [ $# -gt 0 ]; then
  printf '%s' "$INPUT" | "$@"
  exit $?
fi
# No command to hand off to: agy erases its footer when the command prints nothing, so draw its
# own default footer row (shortcuts hint on the left, mode · model · effort on the right).
LEFT='? for shortcuts'
ROW=$(printf '%s' "$INPUT" | jq -r --arg left "$LEFT" '
  ([.cycle_mode, (.model.display_name | if type == "string" then sub(" \\\\([^(]*$"; "") else null end), .model.effort]
    | map(select(type == "string" and length > 0))
    | join(" · ")) as $right
  | .terminal_width as $w
  | if ($right | length) == 0 or ($w | type) != "number" or $w < 1 or ($w | floor) != $w
    then $left
    else $left + (" " * ([1, $w - ($left | length) - ($right | length)] | max)) + $right
    end' 2>/dev/null) || ROW=
printf '%s\\n' "\${ROW:-$LEFT}"
exit 0
`

/** Writes the wrapper to <dir>/statusline-mirror.sh unless it is already there with this exact
 *  content (then the file is left alone, only made executable if it lost that). Returns its path. */
export async function installWrapper(dir: string): Promise<string> {
  const target = resolve(join(dir, WRAPPER_NAME))
  let current: string | null = null
  try {
    current = await readFile(target, 'utf8')
  } catch {
    current = null
  }
  if (current === WRAPPER_SCRIPT) {
    await chmod(target, 0o755)
    return target
  }
  const temp = join(dirname(target), `.${WRAPPER_NAME}.${process.pid}.${Date.now()}`)
  try {
    await writeFile(temp, WRAPPER_SCRIPT, { mode: 0o755 })
    await chmod(temp, 0o755)
    await rename(temp, target)
  } catch (error) {
    await unlink(temp).catch(() => undefined)
    throw error
  }
  return target
}
