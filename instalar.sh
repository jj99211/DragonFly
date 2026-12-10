#!/bin/bash
# Instala o actualiza DragonFly: copia el programa en /ARCHIVOS/14_APLICACIONES/DragonFly/DragonFly y crea los
# lanzadores (menú de aplicaciones y Escritorio). Los datos (DragonFly-datos) no se tocan.
#   ./instalar.sh               instalación normal
#   ./instalar.sh --actualizar  lo usa la propia aplicación: espera a que se cierre, instala y la vuelve a abrir
set -e
ORIGEN="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)/dragonfly"
BASE="${DRAGONFLY_BASE:-/ARCHIVOS/14_APLICACIONES/DragonFly}"
PROG="$BASE/DragonFly"
PUERTO=8868
ACTUALIZAR=""
[ "$1" = "--actualizar" ] && ACTUALIZAR=1

if [ -n "$ACTUALIZAR" ]; then      # espera hasta 30 s a que la versión anterior libere el puerto
    for _ in $(seq 60); do
        curl -s -m 1 "http://127.0.0.1:$PUERTO/ping" >/dev/null 2>&1 || break
        sleep 0.5
    done
fi

mkdir -p "$PROG" "$BASE/DragonFly-datos"
rsync -a --delete --exclude '__pycache__' "$ORIGEN/" "$PROG/"
touch "$PROG/.instalada"
chmod +x "$PROG/dragonfly.sh"
[ -x "$HOME/.venb/python/venb/bin/python" ] || echo "AVISO: falta el Python de VenB (~/.venb/python/venb)."
ESCRITORIO="$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")"
for D in "$HOME/.local/share/applications" "$ESCRITORIO"; do
    mkdir -p "$D"
    cat > "$D/DragonFly.desktop" <<FIN
[Desktop Entry]
Type=Application
Name=DragonFly
Comment=Zonas restringidas para el dron a lo largo de una ruta
Exec=/bin/bash "$PROG/dragonfly.sh"
Icon=$PROG/static/dragonfly.svg
Terminal=false
Categories=Utility;
FIN
    chmod +x "$D/DragonFly.desktop"
done
gio set "$ESCRITORIO/DragonFly.desktop" metadata::trusted true 2>/dev/null || true
command -v update-desktop-database >/dev/null && update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "DragonFly $(grep -oP 'VERSION = "\K[^"]+' "$PROG/config.py") instalada en $PROG"

if [ -n "$ACTUALIZAR" ]; then
    DRAGONFLY_SIN_NAVEGADOR=1 setsid nohup /bin/bash "$PROG/dragonfly.sh" >/dev/null 2>&1 &
    rm -rf "$BASE/DragonFly-datos/actualizar" 2>/dev/null || true
fi
