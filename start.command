#!/bin/zsh
# Double-click on a Mac to start Siteless and open it in the browser.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then echo "Install Node.js 20 or newer from https://nodejs.org first."; read -r; exit 1; fi
[ -d node_modules ] || npm install || { read -r; exit 1; }
OPEN_BROWSER=1 node server.js
