#!/bin/bash
# Lanzador de DragonFly (usa el Python de VenB).
DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
PY="$HOME/.venb/python/venb/bin/python"
if [ ! -x "$PY" ]; then
    notify-send "DragonFly" "Falta el Python de VenB ($PY)" 2>/dev/null; exit 1
fi
cd "$DIR" && exec "$PY" lanzador.py
