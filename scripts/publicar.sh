#!/bin/bash
# Publica la versión de dragonfly/config.py en GitHub: genera los manuales en PDF, hace el ZIP
# DragonFly-X.YZ.zip (lo que descarga la actualización automática), etiqueta vX.YZ y crea la Release con el ZIP
# y los manuales. Antes: subir VERSION en config.py, anotar CAMBIOS.md y hacer commit de todo.
set -euo pipefail
RAIZ="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
cd "$RAIZ"
V="$(grep -oP 'VERSION = "\K[^"]+' dragonfly/config.py)"
[ -z "$(git status --porcelain)" ] || { echo "Hay cambios sin commit" >&2; exit 1; }
scripts/manuales.sh
if [ -n "$(git status --porcelain)" ]; then git add dragonfly/manual/*.pdf; git commit -m "$V: manuales en PDF"; fi
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
git archive --format=zip --prefix="DragonFly-$V/" -o "$TMP/DragonFly-$V.zip" HEAD instalar.sh dragonfly
cp dragonfly/manual/Manual_DragonFly.pdf "$TMP/Manual_DragonFly-$V.pdf"
cp dragonfly/manual/Instalacion_DragonFly.pdf "$TMP/Instalacion_DragonFly-$V.pdf"
git tag -a "v$V" -m "DragonFly $V"
git push origin HEAD "v$V"
NOTAS="$(awk -v v="## $V" '$0 ~ "^## " {p = index($0, v) == 1} p' CAMBIOS.md)"
gh release create "v$V" --title "DragonFly $V" --notes "$NOTAS" \
    "$TMP/DragonFly-$V.zip" "$TMP/Manual_DragonFly-$V.pdf" "$TMP/Instalacion_DragonFly-$V.pdf"
echo "Publicada DragonFly $V"
