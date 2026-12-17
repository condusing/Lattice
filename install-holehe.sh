#!/usr/bin/env sh
# Lattice: optional Holehe setup for macOS and Linux.
# Creates a private Python virtual environment in .lattice-holehe and installs the
# pinned Holehe packages from the bundled offline wheels (vendor/holehe). If the
# offline install fails, it falls back to `pip install holehe==1.61` from PyPI.
# Lattice starts without Holehe if this script fails; email checks then stay unknown.
cd "$(dirname "$0")" || exit 1
VENV=".lattice-holehe"
HPY="$VENV/bin/python"
CHECK="import importlib.metadata as m; from holehe.modules.programing.github import github; from holehe.modules.music.spotify import spotify; from holehe.modules.social_media.twitter import twitter; assert m.version('holehe') == '1.61'"

if [ -f "$VENV/installed.txt" ] && [ -x "$HPY" ] && "$HPY" -I -c "$CHECK" >/dev/null 2>&1; then
  echo "Holehe setup is ready."
  exit 0
fi

PY=""
for c in python3 python; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -c "import sys; sys.exit(0 if sys.version_info >= (3,11,5) else 1)" >/dev/null 2>&1; then PY="$c"; break; fi
done
if [ -z "$PY" ]; then
  echo "WARNING: Holehe needs Python 3.11.5 or newer (python3)."
  echo "macOS: install it from python.org or with 'brew install python'. Linux: use your package manager (python3, python3-venv)."
  echo "Lattice will start without Holehe."
  exit 1
fi

if [ ! -x "$HPY" ]; then
  echo "Creating Lattice's local Holehe environment ($VENV)..."
  if ! "$PY" -m venv "$VENV"; then
    echo "WARNING: could not create a virtual environment. On Debian/Ubuntu install python3-venv. Lattice will start without Holehe."
    exit 1
  fi
fi

echo "Installing pinned Holehe packages from the bundled offline files..."
if "$HPY" -I -m pip install --disable-pip-version-check --no-index --find-links vendor/holehe/wheels --require-hashes -r vendor/holehe/requirements.lock >/dev/null 2>&1; then
  SRC="offline-bundle"
else
  echo "Offline install failed; trying PyPI (pip install holehe==1.61)..."
  if "$HPY" -I -m pip install --disable-pip-version-check "holehe==1.61"; then SRC="pypi"; else
    echo "WARNING: Holehe installation failed. Lattice will start without it. Remove $VENV to retry."
    exit 1
  fi
fi
if ! "$HPY" -I -c "$CHECK" >/dev/null 2>&1; then
  echo "WARNING: Holehe was installed but does not import cleanly. Lattice will start without it. Remove $VENV to retry."
  exit 1
fi
echo "$SRC" > "$VENV/installed.txt"
echo "Holehe setup is ready ($SRC). Email checks remain opt-in."
exit 0
