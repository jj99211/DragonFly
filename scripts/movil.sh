#!/bin/bash
# DragonFly móvil: hace el ZIP para subir al blog y comprueba lo publicado.
#   scripts/movil.sh          → ../DragonFly-movil-X.YZ.zip con la carpeta dragonfly/ (se extrae en /uploads/ del blog)
#   scripts/movil.sh comprobar → compara cada fichero publicado en https://www.vivirenbici.es/uploads/dragonfly/ con el ZIP
# X.YZ es la VERSION de dragonfly/config.py: va en sw.js (los móviles se actualizan solos cuando cambia) y al pie de la app.
set -euo pipefail
RAIZ="$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)"
V="$(grep -oP 'VERSION = "\K[^"]+' "$RAIZ/dragonfly/config.py")"
ZIP="$RAIZ/../DragonFly-movil-$V.zip"
URL="https://www.vivirenbici.es/uploads/dragonfly"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/dragonfly"
cp -a "$RAIZ/movil/." "$TMP/dragonfly/"
sed -i "s/__VERSION__/$V/g" "$TMP/dragonfly/sw.js" "$TMP/dragonfly/index.html"
if [ "${1:-}" = "comprobar" ]; then
    mal=0
    for f in "$TMP"/dragonfly/*; do
        n="$(basename "$f")"
        case "$n" in *.txt) echo "(sin comprobar: $n; el servidor no sirve .txt)"; continue;; esac
        r="$(curl -fsS "$URL/$n" | md5sum | cut -c1-32 || true)"
        l="$(md5sum < "$f" | cut -c1-32)"
        if [ "$r" = "$l" ]; then echo "igual   $n"; else echo "DISTINTO $n"; mal=1; fi
    done
    [ $mal = 0 ] && echo "Publicada la $V: todo igual." || { echo "Hay diferencias." >&2; exit 1; }
    exit 0
fi
rm -f "$ZIP"
(cd "$TMP" && zip -qr "$ZIP" dragonfly)
echo "$ZIP"
unzip -l "$ZIP" | tail -n +4 | head -n -2
