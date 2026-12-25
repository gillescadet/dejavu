#!/bin/zsh
# Opens a page of the game in a window of its own. Starts the game first if it is not running.
# Usage: open-page.sh <path>, for example /tv
cd "${0:A:h}/.." || exit 1
# An app started from an icon gets almost no PATH, and the game needs node, claude and codex.
export PATH="$HOME/.local/bin:$HOME/.local/opt/node-v26.15.1-darwin-arm64/bin:/usr/bin:/bin:/usr/sbin:/sbin"
base="http://localhost:${PORT:-3000}"
running() { curl -fs -o /dev/null --max-time 2 "$base/tv"; }

if ! running; then
  mkdir -p data
  nohup node server/index.js >> data/game.log 2>&1 < /dev/null &
  nohup caffeinate -dims -t 43200 -w $! > /dev/null 2>&1 < /dev/null & # awake for 12 hours at most
  for i in {1..40}; do running && break; sleep 0.25; done
fi
if ! running; then
  osascript -e 'display alert "Déjà Vu did not start" message "The reason is at the end of data/game.log in the game folder."'
  exit 1
fi
[[ -n "$NO_WINDOW" ]] || open -na "Google Chrome" --args --app="$base$1"
