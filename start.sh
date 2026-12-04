#!/bin/sh
# Starts Cubicle Chaos.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js fehlt. Bitte von https://nodejs.org installieren."; exit 1; }
[ -d node_modules ] || npm install || exit 1
exec npm start
