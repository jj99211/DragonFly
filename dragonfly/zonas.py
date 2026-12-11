"""Zonas geográficas UAS y espacios naturales de ENAIRE, y la regla de altura de cada zona.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import html
import json
import re
import urllib.parse
import urllib.request
from datetime import datetime

from shapely.geometry import shape

from config import UA

PIE_M = 0.3048
UAS = "https://servais.enaire.es/insignia/rest/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer"
ENP = "https://servais.enaire.es/insignias/rest/services/ENP"
CAPAS_UAS = {0: "infraestructura", 2: "aero", 3: "urbano"}
SERV_ENP = ["ENP_APP_Local_V4", "ZGUAS_Medioambiental_pruebas"]


def texto(h):
    """HTML de ENAIRE → texto plano."""
    h = re.sub(r"<\s*(br|p)\b[^>]*>", "\n", h or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", "", h))
    return re.sub(r"[ \t]+", " ", re.sub(r"\n\s*\n+", "\n", t)).strip()


def _json(url, datos=None):
    req = urllib.request.Request(url, data=urllib.parse.urlencode(datos).encode() if datos else None, headers=UA)
    r = json.load(urllib.request.urlopen(req, timeout=120))
    if isinstance(r, dict) and r.get("error"):
        raise RuntimeError(f"ENAIRE: {r['error'].get('message')}")
    return r


def _trozos(lon, lat, n=1500):
    for k in range(0, len(lon), n - 1):
        yield [[float(a), float(b)] for a, b in zip(lon[k:k + n], lat[k:k + n])]


def _consulta(url_capa, lon, lat):
    vistos, sal = set(), []
    for trozo in _trozos(lon, lat):
        if len(trozo) < 2:
            continue
        g = {"paths": [trozo], "spatialReference": {"wkid": 4326}}
        r = _json(url_capa + "/query", {"geometry": json.dumps(g), "geometryType": "esriGeometryPolyline", "inSR": 4326,
                                        "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "returnGeometry": "true",
                                        "outSR": 4326, "f": "geojson"})
        for f in r.get("features", []):
            p = f.get("properties") or {}
            clave = json.dumps(p, sort_keys=True, default=str)[:2000] + str(f.get("id"))
            if clave in vistos or not f.get("geometry"):
                continue
            vistos.add(clave)
            sal.append((shape(f["geometry"]).buffer(0), p))
    return sal


def zonas_uas(lat, lon, aviso=print):
    """[(geometría, propiedades, capa)] de las zonas UAS que cruza el track (sin la capa urbana)."""
    sal, urbano = [], None
    for capa, nombre in CAPAS_UAS.items():
        aviso(f"  ENAIRE: zonas UAS ({nombre})")
        for g, p in _consulta(f"{UAS}/{capa}", lon, lat):
            if nombre == "urbano":
                urbano = p          # un polígono de toda España: solo su texto
            else:
                sal.append((g, p, nombre))
    return sal, urbano


def espacios_naturales(lat, lon, aviso=print):
    """[(geometría, {nombre, tipo, texto, contacto})]: ENP, ZEPA y zonas medioambientales (datos no AIP)."""
    sal = []
    for s in SERV_ENP:
        try:
            capas = _json(f"{ENP}/{s}/MapServer?f=json")["layers"]
        except Exception as ex:
            aviso(f"  aviso: no se ha podido leer {s} ({ex})")
            continue
        for c in capas:
            aviso(f"  ENAIRE: {c['name']}")
            try:
                fs = _consulta(f"{ENP}/{s}/MapServer/{c['id']}", lon, lat)
            except Exception as ex:
                aviso(f"  aviso: {c['name']}: {ex}")
                continue
            for g, p in fs:
                t = texto(p.get("REMARKS_TXT_ART") or p.get("message") or "")
                m = re.search(r"(?:espacio natural|ZEPA|zona de especial protección de aves[^<\n]*?)\s*([^.\n]+?)\.\s*Datos", t)
                nombre = (m.group(1).strip(" -–") if m else None) or p.get("NAME_TXT") or p.get("name") or c["name"]
                nombre = re.sub(r"^(ZEPA|ENP)\b\s*[-–]?\s*", "", nombre).strip()
                tipo = "ZEPA" if "ZEPA" in t or "aves" in c["name"].lower() else "Espacio natural"
                cont = texto(p.get("CONTACT") or "") or None
                enlace = re.search(r'href="([^"]+)"', p.get("CONTACT") or "")
                sal.append((g, {"nombre": nombre, "tipo": tipo, "texto": t, "contacto": cont,
                                "enlace": enlace.group(1) if enlace else None, "capa": c["name"]}))
    return sal


def _m(v, uom):
    # uom de ENAIRE ("M", "FT") o la unidad escrita en el texto ("m", "ft", "pies")
    return None if v is None else float(v) * (PIE_M if (uom or "").upper()[:1] in ("F", "P") else 1.0)


def _fecha(v):
    if not v:
        return None
    try:
        if isinstance(v, (int, float)):
            return datetime.utcfromtimestamp(v / 1000)
        return datetime.fromisoformat(str(v).replace("Z", ""))
    except Exception:
        return None


def regla(p):
    """Cómo limita la zona: dict con clase
    'coordinar' (prohibido salvo coordinación o permiso), 'agl' (techo sobre el suelo), 'amsl' (techo absoluto),
    'foto' (aviso CECAF), 'aeromodelismo' (aviso) o 'info'."""
    t = texto(p.get("message") or p.get("description") or "")
    uom = p.get("uom")
    lower, upper = _m(p.get("lower"), uom), _m(p.get("upper"), uom)
    r = {"texto": t, "lower": lower, "upper": upper, "lower_ref": p.get("lowerReference"),
         "upper_ref": p.get("upperReference"), "dias": None}
    d = re.search(r"(\d+)\s*días\s+hábiles", t)
    if d:
        r["dias"] = int(d.group(1))
    ident = (p.get("identifier") or "").upper()
    if (p.get("reasons") or "") == "PRIVACY" or "fotográfico" in t:
        return {**r, "clase": "foto", "desc": "Vuelo fotográfico restringido: pedir condiciones al CECAF antes de captar imágenes."}
    if ident.startswith("MUAV") or "exención a la categoría" in t:
        return {**r, "clase": "aeromodelismo", "desc": "Zona de aeromodelismo: puede haber aeromodelos en vuelo; coordínate con ellos."}
    if (p.get("type") or "").upper() == "PROHIBITED":
        return {**r, "clase": "coordinar", "desc": "Zona prohibida."}
    m = re.search(r"altura\s+máxima\s+de\s+(\d+(?:[.,]\d+)?)\s*(m|ft|pies)\b", t, re.I)
    if m:
        v = _m(float(m.group(1).replace(",", ".")), m.group(2))
        return {**r, "clase": "agl", "techo": v, "desc": f"Máximo {v:.0f} m sobre el suelo sin coordinar."}
    if lower and lower > 0:
        ref = re.search(r"punto\s+de\s+referencia[^()]{0,60}\(\s*(\d+(?:[.,]\d+)?)\s*(m|ft|pies)\b", t, re.I)
        if ref:
            v = _m(float(ref.group(1).replace(",", ".")), ref.group(2))
            return {**r, "clase": "amsl", "ref": v, "techo": v + lower,
                    "desc": f"Sin coordinar, por debajo de {lower:.0f} m sobre el punto de referencia ({v:.0f} m): "
                            f"techo absoluto {v + lower:.0f} m s.n.m."}
        if (p.get("lowerReference") or "").upper() == "AMSL":
            return {**r, "clase": "amsl", "ref": 0.0, "techo": lower, "desc": f"Techo absoluto {lower:.0f} m s.n.m."}
        return {**r, "clase": "agl", "techo": lower, "desc": f"Máximo {lower:.0f} m sobre el suelo sin coordinar."}
    return {**r, "clase": "coordinar", "desc": "NO permitido el vuelo salvo coordinación o permiso."}


def por_encima(r, ter, techo=120.0):
    """True si la zona empieza más arriba de lo que puede subir el dron (techo m sobre el terreno ter): no aplica.
    Caso típico: TMA o CTA con límite inferior FL145 o 7500 ft AMSL cuyo texto dice «altura máxima de 60 m».
    Solo con límite inferior AMSL: con AGL (TMA MADRID: 305 m, «límite inferior de cada sector») ENAIRE da un valor
    genérico y se sigue aplicando la zona. No se usa con la regla 2 (límite sobre el punto de referencia del aeródromo)."""
    lo = r.get("lower")
    if not lo or lo <= 0 or r.get("ref") or (r.get("lower_ref") or "").upper() != "AMSL":
        return False
    return ter is not None and ter == ter and lo - ter >= techo


def nombre(p, r=None):
    """Nombre legible de una zona: el de ENAIRE o, si solo trae un código, uno sacado de su texto."""
    t = (r or {}).get("texto") or texto(p.get("message") or "")
    n = (p.get("name") or "").strip()
    ident = (p.get("identifier") or "").strip()
    if n and n != ident:
        return n
    m = re.search(r"infraestructuras?\s+(\w+),?\s+gestionada\s+por\s+([^.\n]+?)\.", t, re.I)
    if m:
        return f"Infraestructuras {m.group(1).lower()} ({re.sub(r'/\s+', '/', m.group(2).strip())})"
    m = re.search(r"Nombre:\s*([^,\n]+),\s*Hoja:\s*([\w-]+)", t)
    if m:
        return f"Vuelo fotográfico: {m.group(1).strip()}, hoja {m.group(2)}"
    return n or ident or "Zona"


def vigente(p, fecha):
    """False si la zona es temporal y no está activa en la fecha del vuelo."""
    if not fecha:
        return True
    ini = _fecha(p.get("startDateTime") or p.get("validFrom"))
    fin = _fecha(p.get("endDateTime") or p.get("validTo"))
    if ini and ini.date() > fecha:
        return False
    if fin and fin.date() < fecha:
        return False
    return True
