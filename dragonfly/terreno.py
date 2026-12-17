"""Altitud del terreno: MDT05 del IGN por WCS (como VenB), con caché en DragonFly-datos/cache/mdt05.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import json
import math
import urllib.request

import numpy as np

from config import CACHE, UA

WCS = ("https://servicios.idee.es/wcs-inspire/mdt?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=Elevacion4258_5"
       "&SUBSET=Lat({0:.5f},{1:.5f})&SUBSET=Long({2:.5f},{3:.5f})&FORMAT=image/tiff")
TESELA, MARGEN, MAX_TESELAS = 0.05, 0.001, 150
_mem = {}


def _tesela(i, j):
    if (i, j) in _mem:
        return _mem[(i, j)]
    from PIL import Image
    d = CACHE / "mdt05"
    d.mkdir(exist_ok=True)
    ruta = d / f"{i}_{j}.tif"
    if not ruta.exists():
        caja = (i * TESELA - MARGEN, (i + 1) * TESELA + MARGEN, j * TESELA - MARGEN, (j + 1) * TESELA + MARGEN)
        datos = urllib.request.urlopen(urllib.request.Request(WCS.format(*caja), headers=UA), timeout=180).read()
        if not datos.startswith((b"II", b"MM")):
            raise RuntimeError("el IGN no ha devuelto el modelo del terreno")
        tmp = ruta.with_suffix(".tmp")
        tmp.write_bytes(datos)
        tmp.replace(ruta)
    im = Image.open(ruta)
    a = np.array(im, dtype=float)
    a[a < -100] = np.nan
    _, _, _, x0, y0, _ = im.tag_v2[33922]
    dx, dy = im.tag_v2[33550][:2]
    _mem[(i, j)] = (a, x0, y0, dx, dy)
    return _mem[(i, j)]


def _mdt05(lat, lon, aviso):
    fi, fj = np.floor(lat / TESELA).astype(int), np.floor(lon / TESELA).astype(int)
    tes = sorted(set(zip(fi.tolist(), fj.tolist())))
    if len(tes) > MAX_TESELAS:
        raise RuntimeError(f"la ruta necesita {len(tes)} teselas del MDT05")
    sal = np.full(len(lat), np.nan)
    for n, (i, j) in enumerate(tes, 1):
        if n == 1 or n % 10 == 0:
            aviso(f"  terreno: tesela {n} de {len(tes)}")
        sel = (fi == i) & (fj == j)
        a, x0, y0, dx, dy = _tesela(i, j)
        fx, fy = (lon[sel] - x0) / dx - 0.5, (y0 - lat[sel]) / dy - 0.5
        r = np.clip(np.floor(fy).astype(int), 0, a.shape[0] - 2)
        c = np.clip(np.floor(fx).astype(int), 0, a.shape[1] - 2)
        ty, tx = np.clip(fy - r, 0, 1), np.clip(fx - c, 0, 1)
        sal[sel] = (a[r, c] * (1 - tx) * (1 - ty) + a[r, c + 1] * tx * (1 - ty) + a[r + 1, c] * (1 - tx) * ty
                    + a[r + 1, c + 1] * tx * ty)
    return sal


def punto(lat, lon):
    """Altitud del MDT05 en un punto (m), o None."""
    try:
        v = float(_mdt05(np.array([lat]), np.array([lon]), lambda *a: None)[0])
        return None if math.isnan(v) else v
    except Exception:
        return None


def _open_meteo(lat, lon):
    sal = []
    for k in range(0, len(lat), 100):
        q = "latitude=" + ",".join(f"{v:.5f}" for v in lat[k:k + 100]) + "&longitude=" + ",".join(f"{v:.5f}" for v in lon[k:k + 100])
        r = urllib.request.urlopen(urllib.request.Request("https://api.open-meteo.com/v1/elevation?" + q, headers=UA), timeout=60)
        sal += json.load(r)["elevation"]
    return np.array(sal, float)


def altitudes(lat, lon, ele_gpx, aviso=print):
    """(altitud del terreno, texto de la fuente)."""
    try:
        t = _mdt05(lat, lon, aviso)
        if np.isnan(t).any():
            t = np.where(np.isnan(t), ele_gpx, t)
        if not np.isnan(t).any():
            return t, "MDT05 del IGN (5 m)"
    except Exception as ex:
        aviso(f"  aviso: sin MDT05 ({ex})")
    if np.isfinite(ele_gpx).all():
        return ele_gpx, "altitud del GPX (sin MDT05; menos precisa)"
    idx = np.arange(0, len(lat), 8)
    e = _open_meteo(lat[idx], lon[idx])
    return np.interp(np.arange(len(lat)), idx, e), "Open-Meteo (modelo de 90 m; poco preciso)"
