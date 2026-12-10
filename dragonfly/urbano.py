"""Zonas urbanas junto al track, de OpenStreetMap (Overpass): núcleos, polígonos y parques.
Se consulta por cajas que cubren unos 8 km de track cada una (así un polígono grande que contiene el track también sale),
con reintentos y caché en DragonFly-datos/cache/overpass.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import hashlib
import json
import time
import urllib.error
import urllib.parse
import urllib.request

from shapely.geometry import LineString, Polygon
from shapely.ops import polygonize, unary_union

from config import CACHE, UA

SERVIDORES = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
              "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
RADIO = 60
TRAMO = 320          # puntos de 25 m = 8 km
FILTRO = ('nwr["landuse"~"^(residential|commercial|industrial|retail|recreation_ground)$"]({c});'
          'nwr["leisure"~"^(park|sports_centre|pitch|playground)$"]({c});')


def _overpass(q):
    f = CACHE / "overpass" / (hashlib.sha1(q.encode()).hexdigest() + ".json")
    if f.exists() and time.time() - f.stat().st_mtime < 30 * 86400:
        return json.loads(f.read_text())
    ult = None
    for intento in range(6):
        s = SERVIDORES[intento % len(SERVIDORES)]
        try:
            req = urllib.request.Request(s, data=urllib.parse.urlencode({"data": q}).encode(), headers=UA)
            r = json.loads(urllib.request.urlopen(req, timeout=120).read())
            f.parent.mkdir(exist_ok=True)
            f.write_text(json.dumps(r))
            return r
        except Exception as ex:
            ult = ex
            time.sleep(3 + 4 * intento)
    raise RuntimeError(f"OpenStreetMap (Overpass) no responde: {ult}")


def zonas(lat, lon, aviso=print):
    """Polígonos urbanos cerca del track: lista de (geometría, etiqueta)."""
    pol, n = [], (len(lat) - 1) // TRAMO + 1
    m = 0.0006                       # unos 60 m de margen
    for k in range(n):
        la, lo = lat[k * TRAMO:(k + 1) * TRAMO + 1], lon[k * TRAMO:(k + 1) * TRAMO + 1]
        c = f"{la.min() - m:.5f},{lo.min() - m:.5f},{la.max() + m:.5f},{lo.max() + m:.5f}"
        aviso(f"  OpenStreetMap: zonas urbanas ({k + 1} de {n})")
        r = _overpass(f"[out:json][timeout:90];({FILTRO.format(c=c)});out geom;")
        for e in r.get("elements", []):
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
    return pol
