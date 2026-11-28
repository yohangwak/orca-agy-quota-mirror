#!/bin/bash
# agy statusLine wrapper for the Orca "agy Quota Mirror" plugin.
#
# agy passes its status JSON (model, account email, plan, and .quota) on stdin every time it
# draws its status line. This copies the quota part to a local file per account, then hands the
# same input to the real status line script. It never runs agy and never touches the network.
#
# Install: point agy's statusLine.command (~/.gemini/antigravity-cli/settings.json) at this file.
# AGY_QUOTA_MIRROR_NEXT is the status line it hands off to (default: the usual statusline.sh).
NEXT="${AGY_QUOTA_MIRROR_NEXT:-$HOME/.gemini/antigravity-cli/statusline.sh}"
OUT_DIR="${AGY_QUOTA_MIRROR_DIR:-$HOME/.gemini/antigravity-cli/quota-mirror}"
INPUT=$(cat)
{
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
    cp -f "$tmp" "$OUT_DIR/accounts/.$account.$$" && mv -f "$OUT_DIR/accounts/.$account.$$" "$OUT_DIR/accounts/$account.json"
    mv -f "$tmp" "$OUT_DIR/latest.json"
  fi
  rm -f "$tmp" "$OUT_DIR/accounts/.$account.$$"
} 2>/dev/null
if [ -x "$NEXT" ]; then
  printf '%s' "$INPUT" | "$NEXT"
fi
