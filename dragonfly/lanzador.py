"""Arranca DragonFly (si no está ya en marcha) y abre el navegador.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import sys
import threading
import urllib.request
import webbrowser

from config import DATOS, PUERTO

URL = f"http://127.0.0.1:{PUERTO}/"


def en_marcha():
    try:
        return urllib.request.urlopen(URL + "ping", timeout=2).read() == b"DragonFly"
    except Exception:
        return False


if __name__ == "__main__":
    if en_marcha():
        webbrowser.open(URL)
        sys.exit(0)
    sys.stdout = sys.stderr = open(DATOS / "dragonfly.log", "a", buffering=1)
    import os
    from app import app
    import actualizaciones
    actualizaciones.en_segundo_plano()
    if not os.environ.pop("DRAGONFLY_SIN_NAVEGADOR", ""):   # tras «Actualizar», la pestaña abierta se recarga sola
        threading.Timer(1.2, lambda: webbrowser.open(URL)).start()
    app.run(host="127.0.0.1", port=PUERTO, debug=False, use_reloader=False)
