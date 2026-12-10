"""Versiones nuevas desde GitHub (como VenB): aviso en la cabecera y botón «Actualizar».
- Comprobar: al arrancar y como mucho cada CADA_H horas (o con «Buscar ahora» en Manuales), pide a la API pública
  de GitHub la última versión publicada (Releases de REPO) y busca en ella DragonFly-X.YZ.zip. Sin clave ni cuenta.
  El resultado se guarda en DragonFly-datos/actualizacion.json.
- Actualizar: descarga el ZIP a DragonFly-datos/actualizar/, comprueba tamaño y huella SHA-256 (la que publica
  GitHub), lo descomprime y lanza su instalar.sh --actualizar en una sesión aparte. DragonFly se cierra; el instalador
  espera a que quede libre el puerto, copia la versión nueva, rehace los lanzadores y vuelve a arrancar DragonFly sin
  abrir otra pestaña: la página de espera se recarga sola."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.request
import zipfile

from config import APP, DATOS, VERSION

REPO = "jj99211/DragonFly"
API = os.environ.get("DRAGONFLY_GITHUB_API", "https://api.github.com")
ESTADO = DATOS / "actualizacion.json"
TRABAJO = DATOS / "actualizar"
CADA_H = 4
AGENTE = {"User-Agent": "DragonFly", "Accept": "application/vnd.github+json"}
_hilo = None
_descarga = {"fase": "", "error": "", "hecho": 0, "total": 0}


def _num(v):
    """'1.02', 'v1.02' -> (1, 2); None si no es una versión."""
    m = re.match(r"v?(\d+)\.(\d+)", str(v or ""))
    return (int(m.group(1)), int(m.group(2))) if m else None


def pagina():
    return f"https://github.com/{REPO}/releases/latest"


def ultima_publicada(timeout=15):
    pet = urllib.request.Request(f"{API}/repos/{REPO}/releases/latest", headers=AGENTE)
    with urllib.request.urlopen(pet, timeout=timeout) as r:
        rel = json.load(r)
    n = _num(rel.get("tag_name"))
    if not n:
        return None
    version = f"{n[0]}.{n[1]:02d}"
    for a in rel.get("assets", []):
        if a.get("name") == f"DragonFly-{version}.zip":
            dig = a.get("digest") or ""
            return {"version": version, "fichero": a["name"], "url": a["browser_download_url"],
                    "tamano": a.get("size", 0), "sha256": dig.split(":", 1)[1] if dig.startswith("sha256:") else "",
                    "pagina": rel.get("html_url", "")}
    return None


def _leer():
    try:
        return json.loads(ESTADO.read_text())
    except (OSError, ValueError):
        return {}


def _guardar(e):
    tmp = ESTADO.with_suffix(".tmp")
    tmp.write_text(json.dumps(e, ensure_ascii=False))
    os.replace(tmp, ESTADO)


def comprobar():
    e = _leer()
    try:
        e = {"comprobado": time.time(), "error": "", **(ultima_publicada() or {"version": ""})}
    except Exception as x:            # sin red o GitHub no responde: se reintenta más tarde
        e.update(comprobado=time.time(), error=type(x).__name__)
    _guardar(e)
    return e


def en_segundo_plano(forzar=False):
    global _hilo
    if _hilo and _hilo.is_alive():
        return
    if not forzar and time.time() - _leer().get("comprobado", 0) < CADA_H * 3600:
        return
    _hilo = threading.Thread(target=comprobar, daemon=True)
    _hilo.start()


def estado():
    e = _leer()
    return {"comprobado": e.get("comprobado"), "error": e.get("error", ""), "ultima": e.get("version", ""),
            "buscando": bool(_hilo and _hilo.is_alive())}


def nueva():
    """{'version', 'url', ...} si en GitHub hay una versión superior a la instalada; None si no."""
    e = _leer()
    actual, otra = _num(VERSION), _num(e.get("version"))
    if not actual or not otra or otra <= actual or not e.get("url"):
        return None
    return e


def se_puede_actualizar():
    """'' si esta copia puede actualizarse sola; si no, el motivo."""
    if not (APP / ".instalada").exists():
        return "esta copia es la de desarrollo, no la instalada"
    if not shutil.which("rsync"):
        return "falta rsync"
    return ""


def progreso():
    return dict(_descarga)


def _descargar(n, destino):
    pet = urllib.request.Request(n["url"], headers={"User-Agent": "DragonFly"})
    h = hashlib.sha256()
    with urllib.request.urlopen(pet, timeout=60) as r, open(destino, "wb") as f:
        _descarga["total"] = int(r.headers.get("Content-Length") or n.get("tamano") or 0)
        while trozo := r.read(256 * 1024):
            f.write(trozo)
            h.update(trozo)
            _descarga["hecho"] += len(trozo)
    if n.get("tamano") and destino.stat().st_size != n["tamano"]:
        raise ValueError("la descarga está incompleta")
    if n.get("sha256") and h.hexdigest() != n["sha256"]:
        raise ValueError("la huella del fichero descargado no coincide con la publicada")


def _descomprimir(zip_, version):
    raiz = f"DragonFly-{version}/"
    destino = TRABAJO / "nueva"
    shutil.rmtree(destino, ignore_errors=True)
    with zipfile.ZipFile(zip_) as z:
        for i in z.infolist():
            if not i.filename.startswith(raiz) or ".." in i.filename.split("/"):
                raise ValueError(f"el ZIP tiene un fichero inesperado: {i.filename}")
        z.extractall(destino)
    carpeta = destino / raiz.rstrip("/")
    if not (carpeta / "dragonfly" / "app.py").exists() or not (carpeta / "instalar.sh").exists():
        raise ValueError("el ZIP no contiene DragonFly")
    return carpeta


def actualizar():
    """En segundo plano: descarga, comprueba, lanza el instalador y cierra DragonFly."""
    n = nueva()
    if not n or se_puede_actualizar() or _descarga["fase"] in ("descargando", "instalando"):
        return False

    def tarea():
        try:
            _descarga.update(fase="descargando", error="", hecho=0, total=n.get("tamano", 0))
            shutil.rmtree(TRABAJO, ignore_errors=True)
            TRABAJO.mkdir(parents=True)
            zip_ = TRABAJO / n["fichero"]
            _descargar(n, zip_)
            carpeta = _descomprimir(zip_, n["version"])
            _descarga["fase"] = "instalando"
            log = open(DATOS / "dragonfly.log", "a")
            subprocess.Popen(["bash", str(carpeta / "instalar.sh"), "--actualizar"], cwd=carpeta,
                             stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True, close_fds=True)
            time.sleep(2)              # la página de espera ve la fase «instalando» antes del cierre
            os._exit(0)
        except Exception as x:
            _descarga.update(fase="error", error=str(x) or type(x).__name__)
    threading.Thread(target=tarea, daemon=True).start()
    return True
