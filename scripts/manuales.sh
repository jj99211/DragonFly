#!/bin/bash
# Genera los PDF de los manuales (dragonfly/manual/*.pdf) con Google Chrome sin ventana, a partir de las mismas
# páginas que la opción «Manuales» de la aplicación. Ejecutarlo en cada versión antes de publicarla.
set -euo pipefail
RAIZ="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
PY="$HOME/.venb/python/venb/bin/python"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
NAV="$(command -v google-chrome || command -v chromium || command -v chromium-browser || true)"
[ -n "$NAV" ] || { echo "Hace falta Google Chrome o Chromium" >&2; exit 1; }
cd "$RAIZ/dragonfly"
DRAGONFLY_DATOS="$TMP/datos" "$PY" - "$TMP" <<'PY'
import re, sys
from app import app
c = app.test_client()
css = c.get("/static/estilo.css").get_data(as_text=True)
for doc in ("usuario", "instalacion"):
    h = c.get(f"/manual/{doc}?pdf=1").get_data(as_text=True)
    h = re.sub(r'<link rel="stylesheet"[^>]*>', f"<style>{css}\n@page {{ size: A4; margin: 18mm 16mm; }}</style>", h)
    h = h.replace('src="/static/', f'src="file://{app.static_folder}/')
    open(f"{sys.argv[1]}/{doc}.html", "w").write(h)
PY
for par in "usuario:Manual_DragonFly.pdf" "instalacion:Instalacion_DragonFly.pdf"; do
    pdf="$RAIZ/dragonfly/manual/${par#*:}"
    "$NAV" --headless=new --disable-gpu --no-sandbox --user-data-dir="$TMP/perfil" --allow-file-access-from-files \
        --no-pdf-header-footer --print-to-pdf="$pdf" "file://$TMP/${par%%:*}.html" 2>/dev/null
    echo "Generado: $pdf"
done
