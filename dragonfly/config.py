"""Rutas y constantes de DragonFly.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import os
from pathlib import Path

VERSION = "1.09"
PUERTO = 8868
APP = Path(__file__).resolve().parent
DATOS = Path(os.environ.get("DRAGONFLY_DATOS", "/ARCHIVOS/14_APLICACIONES/DragonFly/DragonFly-datos"))
INFORMES, ENTRADA, CACHE = DATOS / "informes", DATOS / "entrada", DATOS / "cache"
for d in (INFORMES, ENTRADA, CACHE):
    d.mkdir(parents=True, exist_ok=True)
UA = {"User-Agent": f"DragonFly/{VERSION} (app local personal; zonas de dron)"}
TECHO_ABIERTA = 120.0      # m sobre el suelo, categoría abierta
PASO_M = 25.0              # remuestreo del track
