"""Zonas urbanas junto al track, de OpenStreetMap (Overpass): núcleos, polígonos y parques.
Desde la 1.03 se pide solo lo que está a menos de RADIO_Q m de la línea del track (filtro «around» con la línea, en
trozos de unos 30 km), no todo lo que cabe en una caja alrededor: en zonas muy urbanizadas la caja traía miles de
polígonos y Overpass se saturaba (504). Un polígono que contiene parte del track también sale, porque el track cruza su
borde al entrar o al salir; solo faltaría uno que contuviera la ruta entera. Con reintentos y caché en
DragonFly-datos/cache/overpass.
Overpass puede responder con código 200 y un error (veto de la IP, tiempo agotado): no se guarda, se prueba otro
servidor y, si ninguno contesta bien, el informe dice en qué km no se han podido comprobar las zonas urbanas.
Cortesía con los servidores: tras un 429 no se les vuelve a preguntar en 60 s como mínimo, y tras otro error la espera
crece en cada intento.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request

from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

import rutas
from config import CACHE, UA

SERVIDORES = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
              "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
RADIO = 60
RADIO_Q = 80         # m: margen de la consulta (la línea va simplificada a un punto cada 100 m)
CADA = 4             # puntos de 25 m: uno cada 100 m
TRAMO = 300          # puntos simplificados por consulta: unos 30 km
FILTRO = ('nwr["landuse"~"^(residential|commercial|industrial|retail|recreation_ground)$"]({c});'
          'nwr["leisure"~"^(park|sports_centre|pitch|playground)$"]({c});')


ESPERA_429 = 60       # s sin preguntar a un servidor tras un 429 (piden 30 como mínimo)
ESPERA_ERROR = 15     # s tras otro error; se dobla en cada fallo seguido de ese servidor
ESPERA_MAX = 180      # s: si hay que esperar más, se deja y el informe avisa
_vetados = set()      # servidores que han vetado esta conexión («permanently banned»)
_libre = {}           # servidor → momento (time.monotonic) desde el que se le puede volver a preguntar
_fallos = {}          # servidor → fallos seguidos


class SinDatos(RuntimeError):
    """Ningún servidor ha dado una respuesta válida."""


def _propio():
    """Servidor de Overpass puesto en los ajustes de VenB («Servidor de OpenStreetMap»), o "" (solo se lee)."""
    try:
        f = rutas.base_venb() / "VenB-datos" / "config" / "ajustes.json"
        return (json.loads(f.read_text()).get("overpass_servidor") or "").strip()
    except Exception:
        return ""


def _error(r):
    """Texto del error si la respuesta no es válida, o None (como VenB: generador/osm.py, _error_overpass)."""
    if not isinstance(r, dict):
        return "respuesta no válida"
    if r.get("error"):
        return str(r["error"]).strip()[:160]
    nota = str(r.get("remark", ""))
    if "error" in nota.lower() or "timed out" in nota.lower():
        return f"respuesta incompleta ({nota.strip()[:80]})"
    if not isinstance(r.get("elements"), list):
        return "respuesta sin datos"
    return None


def _penalizar(s, minimo=0):
    _fallos[s] = _fallos.get(s, 0) + 1
    _libre[s] = time.monotonic() + max(minimo, ESPERA_ERROR * 2 ** (_fallos[s] - 1))


def _pedir(s, q):
    """Una consulta a un servidor. Devuelve la respuesta válida o lanza RuntimeError (y anota cuánto hay que esperar)."""
    casa = s.split("/")[2] if "//" in s else s
    try:
        req = urllib.request.Request(s, data=urllib.parse.urlencode({"data": q}).encode(), headers=UA)
        r = json.loads(urllib.request.urlopen(req, timeout=120).read())
    except urllib.error.HTTPError as ex:
        pide = ex.headers.get("Retry-After", "") if ex.headers else ""
        _penalizar(s, max(ESPERA_429, int(pide) if pide.isdigit() else 0) if ex.code == 429 else 0)
        raise RuntimeError(f"{casa}: HTTP {ex.code}")
    except Exception as ex:
        _penalizar(s)
        raise RuntimeError(f"{casa}: {ex}")
    err = _error(r)
    if err:
        if "banned" in err.lower():
            _vetados.add(s)
            raise RuntimeError(f"{casa} ha vetado esta conexión")
        _penalizar(s)
        raise RuntimeError(f"{casa}: {err}")
    _fallos.pop(s, None)
    return r


def _hay_datos(s, la, lo):
    """True si el servidor propio tiene carreteras junto a ese punto: puede contener solo una parte del mundo (p. ej.
    España), y entonces una respuesta vacía no querría decir que no haya zonas urbanas."""
    q = f'[out:json][timeout:25];way["highway"](around:500,{la:.5f},{lo:.5f});out ids 1;'
    return bool(_pedir(s, q)["elements"])


def _overpass(q, aviso=print, intentos=6, centro=None):
    f = CACHE / "overpass" / (hashlib.sha1(q.encode()).hexdigest() + ".json")
    if f.exists() and time.time() - f.stat().st_mtime < 30 * 86400:
        try:
            r = json.loads(f.read_text())
        except ValueError:
            r = None
        if _error(r) is None and r["elements"]:
            return r
        f.unlink()                      # un error guardado por una versión anterior a la 1.12
    propio = _propio()                  # con servidor propio, solo ese: los públicos no se consultan
    todos = [propio] if propio else SERVIDORES
    ult, vacios = "sin servidores disponibles", set()
    for _ in range(intentos):
        hay = [s for s in todos if s not in _vetados and s not in vacios]
        if not hay:
            break
        s = min(hay, key=lambda x: max(_libre.get(x, 0), time.monotonic()))      # a igualdad, por orden de la lista
        espera = _libre.get(s, 0) - time.monotonic()
        if espera > ESPERA_MAX:
            break
        if espera > 0:
            aviso(f"  OpenStreetMap: servidores ocupados, espera de {espera:.0f} s")
            time.sleep(espera)
        try:
            r = _pedir(s, q)
        except RuntimeError as ex:
            ult = str(ex)
            continue
        if not r["elements"]:           # nada urbano en 30 km: algún servidor lo da por error; se confirma
            if s == propio:
                try:
                    if centro is None or _hay_datos(s, *centro):
                        return r
                    ult = "tu servidor no tiene datos de esa zona"
                    break
                except RuntimeError as ex:
                    ult = str(ex)
                    continue
            vacios.add(s)
            if len(vacios) == 2:
                return r
            ult = "respuesta vacía sin confirmar"
            continue
        f.parent.mkdir(exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(r))
        tmp.replace(f)
        return r
    raise SinDatos(f"OpenStreetMap no ha dado una respuesta válida; {ult}")


def zonas(lat, lon, aviso=print):
    """Polígonos urbanos cerca del track: (lista de (geometría, etiqueta), error o None, [(i, j)] puntos del track de
    los trozos que no se han podido consultar)."""
    la, lo = list(lat[::CADA]) + [lat[-1]], list(lon[::CADA]) + [lon[-1]]
    pol, vistos, n = [], set(), (len(la) - 2) // (TRAMO - 1) + 1
    error, sin = None, []
    for k in range(n):
        tr = range(k * (TRAMO - 1), min(len(la), k * (TRAMO - 1) + TRAMO))
        c = f"around:{RADIO_Q}," + ",".join(f"{la[i]:.5f},{lo[i]:.5f}" for i in tr)
        aviso(f"  OpenStreetMap: zonas urbanas ({k + 1} de {n})")
        try:                             # si un trozo ya ha fallado, en los demás se insiste menos
            r = _overpass(f"[out:json][timeout:90];({FILTRO.format(c=c)});out geom;", aviso, 2 if error else 6,
                          (la[tr[len(tr) // 2]], lo[tr[len(tr) // 2]]))
        except SinDatos as ex:
            error = str(ex)
            aviso(f"  aviso: {error}")
            a, b = tr[0] * CADA, min(tr[-1] * CADA, len(lat) - 1)
            if sin and sin[-1][1] >= a:
                sin[-1] = (sin[-1][0], b)
            else:
                sin.append((a, b))
            continue
        for e in r["elements"]:
            if (e["type"], e.get("id")) in vistos:          # el mismo polígono en dos trozos
                continue
            vistos.add((e["type"], e.get("id")))
            tags = e.get("tags", {})
            etiqueta = tags.get("name") or tags.get("landuse") or tags.get("leisure")
            if e["type"] == "way" and len(e.get("geometry", [])) >= 4:
                g = [(p["lon"], p["lat"]) for p in e["geometry"]]
                if g[0] == g[-1]:
                    pol.append((Polygon(g).buffer(0), etiqueta))
            elif e["type"] == "relation":
                lineas = [LineString([(p["lon"], p["lat"]) for p in mb["geometry"]])
                          for mb in e.get("members", []) if mb.get("role") == "outer" and len(mb.get("geometry", [])) >= 2]
                if lineas:
                    pol += [(p, etiqueta) for p in polygonize(unary_union(lineas))]
    return pol, error, sin
