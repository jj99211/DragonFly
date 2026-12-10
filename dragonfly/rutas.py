"""Rutas de VenB (solo lectura) y lectura de GPX.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import json
import math
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path

import numpy as np

from config import PASO_M


def base_venb():
    try:
        return Path(json.loads((Path.home() / ".venb" / "instalacion.json").read_text())["base"])
    except Exception:
        return Path("/ARCHIVOS/14_APLICACIONES/VenB")


def rutas_venb():
    """[{id, nombre, salida (datetime|None), gpx}] de VenB-datos/planificador, la más reciente primero."""
    sal = []
    for d in (base_venb() / "VenB-datos" / "planificador").glob("*/"):
        gpx = sorted((d / "entrada").glob("*.gpx"))
        if not gpx:
            continue
        try:
            p = json.loads((d / "parametros.json").read_text())
        except Exception:
            p = {}
        try:
            f = datetime.fromisoformat(p["salida"]) if p.get("salida") else None
        except ValueError:
            f = None
        sal.append({"id": d.name, "nombre": p.get("nombre") or gpx[0].stem, "salida": f, "gpx": str(gpx[0])})
    return sorted(sal, key=lambda r: (r["salida"] or datetime.min, r["id"]), reverse=True)


def ruta_venb(rid):
    return next((r for r in rutas_venb() if r["id"] == rid), None)


def _dist(la1, lo1, la2, lo2):
    R = 6371000.0
    p1, p2 = np.radians(la1), np.radians(la2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lo2 - lo1) / 2) ** 2
    return 2 * R * np.arcsin(np.sqrt(a))


def leer_gpx(ruta):
    """lat, lon, ele (NaN si falta) del track; si no hay track, de la ruta."""
    raiz = ET.parse(ruta).getroot()
    pts = [e for e in raiz.iter() if e.tag.split("}")[-1] == "trkpt"] or \
          [e for e in raiz.iter() if e.tag.split("}")[-1] == "rtept"]
    if len(pts) < 2:
        raise ValueError("el GPX no tiene track")
    lat = np.array([float(e.get("lat")) for e in pts])
    lon = np.array([float(e.get("lon")) for e in pts])
    ele = []
    for e in pts:
        v = next((c.text for c in e if c.tag.split("}")[-1] == "ele"), None)
        try:
            ele.append(float(v))
        except (TypeError, ValueError):
            ele.append(math.nan)
    return lat, lon, np.array(ele)


def remuestrear(lat, lon, ele):
    """Puntos cada PASO_M metros: lat, lon, km, ele_gpx."""
    d = np.concatenate([[0], np.cumsum(_dist(lat[:-1], lon[:-1], lat[1:], lon[1:]))])
    total = d[-1]
    s = np.append(np.arange(0, total, PASO_M), total)
    e = np.interp(s, d, ele) if np.isfinite(ele).any() else np.full(len(s), np.nan)
    return np.interp(s, d, lat), np.interp(s, d, lon), s / 1000.0, e
