#!/usr/bin/env sh
# Lattice launcher for macOS and Linux. Windows users run start.bat.
# Checks for Node.js 20+, optionally sets up Holehe, then runs `node launch.cjs`,
# which binds the server to 127.0.0.1 only and opens your browser when it can.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "ERROR: Node.js was not found. Lattice needs Node.js 20 or newer."
  echo "Install the LTS release from https://nodejs.org/ (macOS: or 'brew install node'; Linux: your package manager or nvm), then run ./start.sh again."
  exit 1
fi
if ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)"; then
  echo "ERROR: Node.js 20 or newer is required (found $(node -v)). Please update Node.js."
  exit 1
fi
if [ ! -f launch.cjs ]; then
  echo "ERROR: launch.cjs was not found. Extract the entire ZIP before starting."
  exit 1
fi
if [ "${LATTICE_SKIP_HOLEHE:-}" != "1" ]; then
  sh ./install-holehe.sh || echo "Continuing without Holehe."
  echo
fi
exec node launch.cjs "$@"
