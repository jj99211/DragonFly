"""Arranca DragonFly (si no está ya en marcha) y abre el navegador.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import socket
import subprocess
import sys
import threading
import urllib.request
import webbrowser

from config import APP, DATOS, PUERTO

URL = f"http://127.0.0.1:{PUERTO}/"


def en_marcha():
    try:
        return urllib.request.urlopen(URL + "ping", timeout=2).read() == b"DragonFly"
    except Exception:
        return False


def puerto_ocupado():
    """True si otro programa (no DragonFly) tiene el puerto."""
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)   # como el servidor: no cuenta lo que se está cerrando
        try:
            s.bind(("127.0.0.1", PUERTO))
            return False
        except OSError:
            return True


def avisar(texto):
    """Notificación en el escritorio (y en el registro)."""
    print(texto, file=sys.stderr)
    try:
        subprocess.run(["notify-send", "-a", "DragonFly", "-u", "critical", "-i", str(APP / "static" / "dragonfly.svg"),
                        "DragonFly no puede arrancar", texto], timeout=5)
    except Exception:
        pass


if __name__ == "__main__":
    if en_marcha():
        webbrowser.open(URL)
        sys.exit(0)
    if puerto_ocupado():
        avisar(f"El puerto {PUERTO} lo está usando otro programa. Ciérralo o cambia PUERTO en config.py.")
        sys.exit(1)
    sys.stdout = sys.stderr = open(DATOS / "dragonfly.log", "a", buffering=1)
    import os
    from app import app
    import actualizaciones
    actualizaciones.en_segundo_plano()
    if not os.environ.pop("DRAGONFLY_SIN_NAVEGADOR", ""):   # tras «Actualizar», la pestaña abierta se recarga sola
        threading.Timer(1.2, lambda: webbrowser.open(URL)).start()
    try:
        app.run(host="127.0.0.1", port=PUERTO, debug=False, use_reloader=False)
    except OSError as ex:                 # el puerto se ocupó justo entre la comprobación y el arranque
        avisar(f"No se puede usar el puerto {PUERTO}: {ex}")
        sys.exit(1)
