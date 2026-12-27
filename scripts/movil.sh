#!/bin/bash
# DragonFly móvil: hace el ZIP para subir al blog y comprueba lo publicado.
#   scripts/movil.sh          → ../DragonFly-movil-X.YZ.zip con la carpeta dragonfly/ (se extrae en /uploads/ del blog)
#   scripts/movil.sh comprobar → compara cada fichero publicado en https://www.vivirenbici.es/uploads/dragonfly/ con el ZIP
#   scripts/movil.sh local     → sirve la app en http://localhost:8870/dragonfly/ para probarla en Chrome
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
if [ "${1:-}" = "local" ]; then
    echo "http://localhost:8870/dragonfly/  (Ctrl+C para parar)"
    cd "$TMP" && exec python3 -m http.server 8870 --bind 127.0.0.1
fi
if [ "${1:-}" = "comprobar" ]; then
    mal=0
    for f in "$TMP"/dragonfly/*; do
        n="$(basename "$f")"
        if [ "$n" = contador ]; then      # 1.16: el PHP se ejecuta en el servidor; se comprueba que responde
            if curl -fsS "$URL/contador/contador.php?ver=1" | python3 -c "import sys,json;d=json.load(sys.stdin);assert 'apertura' in d" 2>/dev/null
            then echo "responde contador/contador.php"; else echo "DISTINTO contador/contador.php (no responde)"; mal=1; fi
            continue
        fi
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
