#!/usr/bin/env python3
"""Genera movil/espana.json: el mapa base de DragonFly móvil, que va dentro de la app y se dibuja siempre debajo del
fondo, para tener una referencia sin imágenes descargadas: tierra (España y vecinos), límites de provincia, ríos,
autovías y poblaciones.

Fuentes: Natural Earth 10m (dominio público) y GeoNames (CC BY 4.0) para las poblaciones.
Uso: mapa_base.py <carpeta con los .geojson de Natural Earth>   (con el venv de VenB)
  ne_10m_admin_0_countries, ne_10m_admin_1_states_provinces, ne_10m_roads, ne_10m_rivers_lake_centerlines,
  ne_10m_rivers_europe (de https://github.com/nvkelso/natural-earth-vector/tree/master/geojson) y ES.txt de GeoNames
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import json
import sys
from pathlib import Path

from shapely.geometry import box, mapping, shape
from shapely.ops import linemerge, unary_union

RAIZ = Path(__file__).resolve().parent.parent

NE = Path(sys.argv[1])
CAJA = box(-18.5, 27.4, 4.6, 44.2)          # Península, Baleares, Canarias, Ceuta y Melilla
VECINOS = {"ESP", "PRT", "FRA", "AND", "MAR", "DZA", "GIB"}
TOL = 0.0015                                 # simplificación (~150 m): de lejos sobra, de cerca es solo referencia


def leer(n):
    return json.load(open(NE / f"{n}.geojson"))["features"]


def coords(g, nd=3):
    """Geometría → listas de coordenadas redondeadas (≈100 m), lo más compactas posible."""
    def r(c):
        return [[round(x, nd), round(y, nd)] for x, y in c]
    m = mapping(g)
    if m["type"] == "Polygon":
        return [[r(a) for a in m["coordinates"]]]
    if m["type"] == "MultiPolygon":
        return [[r(a) for a in p] for p in m["coordinates"]]
    if m["type"] == "LineString":
        return [r(m["coordinates"])]
    if m["type"] == "MultiLineString":
        return [r(c) for c in m["coordinates"]]
    if m["type"] == "GeometryCollection":
        return [x for gg in g.geoms for x in coords(gg, nd)]
    return []


def recorta(g):
    g = g.intersection(CAJA)
    return None if g.is_empty else g.simplify(TOL, preserve_topology=True)


# tierra: España aparte (más clara) y los vecinos
espana, vecinos = [], []
for f in leer("ne_10m_admin_0_countries"):
    p = f["properties"]
    a3 = p.get("ADM0_A3")
    if a3 not in VECINOS:
        continue
    g = recorta(shape(f["geometry"]).buffer(0))
    if g is not None:
        (espana if a3 == "ESP" else vecinos).append(g)
espana = unary_union(espana)

# límites de provincia: las fronteras entre provincias (sin la costa)
prov = [shape(f["geometry"]).buffer(0) for f in leer("ne_10m_admin_1_states_provinces") if f["properties"].get("adm0_a3") == "ESP"]
limites = unary_union([p.boundary for p in prov]).difference(espana.boundary.buffer(0.01))
limites = linemerge(limites).simplify(TOL)

# ríos (solo los grandes) y autovías
rios = []
for n in ("ne_10m_rivers_lake_centerlines", "ne_10m_rivers_europe"):
    for f in leer(n):
        if (f["properties"].get("scalerank") or 99) <= 9 and f["geometry"]:
            g = shape(f["geometry"]).intersection(espana)
            if not g.is_empty:
                rios.append(g)
rios = unary_union(rios).simplify(TOL) if rios else None
vias = []
for f in leer("ne_10m_roads"):
    p = f["properties"]
    if p.get("type") in ("Major Highway",) or p.get("expressway") == 1:
        g = shape(f["geometry"]).intersection(espana.buffer(0.02))
        if not g.is_empty:
            vias.append(g)
vias = unary_union(vias).simplify(TOL) if vias else None

# poblaciones de GeoNames (ES.txt de https://download.geonames.org/export/dump/ES.zip, CC BY 4.0), de 3000 habitantes
# arriba. Rango para decidir a qué zoom se rotulan: 1 capitales de provincia y > 300 000; 2 > 50 000; 3 > 15 000; 4 el resto
pueblos = []
for linea in open(NE / "ES.txt", encoding="utf-8"):
    c = linea.rstrip("\n").split("\t")
    if c[6] != "P" or c[7] not in ("PPL", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLC"):
        continue
    pob = int(c[14] or 0)
    if pob < 3000:
        continue
    rango = 1 if c[7] in ("PPLC", "PPLA2") and pob > 30000 or pob > 300000 else 2 if pob > 50000 else 3 if pob > 15000 else 4
    pueblos.append([round(float(c[5]), 3), round(float(c[4]), 3), c[1], rango])
pueblos.sort(key=lambda x: x[3])

sal = {"fuente": "Natural Earth (dominio público); poblaciones: GeoNames (CC BY 4.0)",
       "espana": coords(espana), "vecinos": [c for v in vecinos for c in coords(v)], "provincias": coords(limites),
       "rios": coords(rios) if rios else [], "vias": coords(vias) if vias else [], "pueblos": pueblos}
dest = RAIZ / "movil" / "espana.json"
dest.write_text(json.dumps(sal, ensure_ascii=False, separators=(",", ":")))
print(dest, f"{dest.stat().st_size / 1024:.0f} KB", {k: len(v) for k, v in sal.items() if isinstance(v, list)})
