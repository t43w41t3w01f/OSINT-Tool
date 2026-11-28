#!/usr/bin/env sh
# OSINT//GLOBUS lokal starten (Linux/macOS)
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js fehlt: https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install --no-audit --no-fund
npm run update
( sleep 2; (xdg-open http://localhost:8080 || open http://localhost:8080) >/dev/null 2>&1 ) &
npm start
