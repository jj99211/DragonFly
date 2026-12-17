"""Zonas geográficas UAS y espacios naturales de ENAIRE, y la regla de altura de cada zona.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import html
import json
import re
import urllib.parse
import urllib.request
from datetime import datetime

import numpy as np
import shapely
from shapely.geometry import shape

from config import UA

PIE_M = 0.3048
UAS = "https://servais.enaire.es/insignia/rest/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer"
ENP = "https://servais.enaire.es/insignias/rest/services/ENP"
CAPAS_UAS = {0: "infraestructura", 2: "aero", 3: "urbano"}
SERV_ENP = ["ENP_APP_Local_V4", "ZGUAS_Medioambiental_pruebas"]
# sectores de los TMA y CTA, con su límite inferior real (la zona UAS solo trae un valor genérico, 305 m AGL)
SECTORES = "https://servais.enaire.es/insignias/rest/services/INSIGNIA_AIRAC/Aero_APP_AIRAC_Airspace_V_5/MapServer/32"
AERODROMOS = ("Aeródromo", "Helipuerto", "Superficie", "Base militar de hidroaviones")     # extendedProperties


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


def sector(p):
    """{nombre, base (m), ref (AGL | AMSL)} de un sector de TMA o CTA, o None si no lo es o no trae límite inferior."""
    v, u = p.get("DISTVERTLOWER_VAL"), (p.get("DISTVERTLOWER_UOM") or "").upper()
    if p.get("TYPE_CODE") not in ("TMA-P", "CTA-P") or v is None or u not in ("FT", "M", "FL"):
        return None
    base = float(v) * {"FT": PIE_M, "M": 1.0, "FL": 100 * PIE_M}[u]
    # HEIG: sobre el suelo; HEISG: «AGL/AMSL» (sobre el suelo en tierra, sobre el mar en el mar); lo demás, s.n.m.
    ref = "AGL" if (p.get("DISTVERTLOWER_CODE") or "").upper() in ("HEIG", "HEISG") else "AMSL"
    return {"nombre": (p.get("NAME_TXT") or "").strip(), "base": base, "ref": ref}


def sectores(lat, lon, aviso=print):
    """[(geometría, sector)] de los TMA y CTA que cruza el track, o None si no se han podido consultar."""
    aviso("  ENAIRE: sectores de TMA y CTA")
    try:
        fs = _consulta(SECTORES, lon, lat)
    except Exception as ex:
        aviso(f"  aviso: no se han podido leer los sectores de los TMA ({ex}); se aplica su límite genérico")
        return None
    return [(g, s) for g, s in ((g, sector(p)) for g, p in fs) if s]


def sin_referencia(p):
    """True si es la zona de un aeródromo o helipuerto que empieza a una altura «sobre su punto de referencia» pero
    ENAIRE no publica la altitud de ese punto (el texto trae el paréntesis vacío)."""
    if not p.get("lower") or float(p["lower"]) <= 0 or p.get("extendedProperties") not in AERODROMOS:
        return False
    return regla(p).get("ref") is None


def estimar_referencias(uas, altitud, aviso=print):
    """Pone en las zonas sin altitud de referencia la del terreno en su centro (p["_ref_est"]). altitud: f(lat, lon) → m o None.
    Comprobado el 17/12/2026 con 110 aeródromos que sí la publican: error mediano 0 m; el 90 %, entre -11 y +1 m."""
    for g, p, _ in uas:
        if sin_referencia(p):
            c = g.centroid
            v = altitud(c.y, c.x)
            p["_ref_est"] = None if v is None else round(v)
            aviso(f"  {nombre(p)}: ENAIRE no publica su altitud; "
                  + ("no se ha podido estimar" if v is None else f"estimada con el terreno, {v:.0f} m"))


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
    'foto' (aviso CECAF), 'aeromodelismo' (aviso) o 'info'.
    generico: TMA o CTA cuyo límite inferior es «el de cada sector»: hay que mirar el sector (aplica)."""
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
        gen = bool(re.search(r"nivel\s+inferior:\s*l[íi]mites?\s+inferior(es)?\s+(de\s+)?(cada\s+)?sector", t, re.I))
        return {**r, "clase": "agl", "techo": v, "espacio": True, "generico": gen,
                "desc": f"Máximo {v:.0f} m sobre el suelo sin coordinar."}
    if lower and lower > 0:
        ref = re.search(r"punto\s+de\s+referencia[^()]{0,60}\(\s*(\d+(?:[.,]\d+)?)\s*(m|ft|pies)\b", t, re.I)
        if ref:
            v = _m(float(ref.group(1).replace(",", ".")), ref.group(2))
            return {**r, "clase": "amsl", "ref": v, "techo": v + lower,
                    "desc": f"Sin coordinar, por debajo de {lower:.0f} m sobre el punto de referencia ({v:.0f} m): "
                            f"techo absoluto {v + lower:.0f} m s.n.m."}
        if p.get("extendedProperties") in AERODROMOS:      # «sobre el punto de referencia ()»: sin altitud publicada
            v = p.get("_ref_est")
            if v is None:
                return {**r, "clase": "coordinar", "desc": f"Sin coordinar, por debajo de {lower:.0f} m sobre el punto de "
                        "referencia, pero ENAIRE no publica su altitud y no se ha podido estimar: coordina el vuelo."}
            return {**r, "clase": "amsl", "ref": v, "ref_est": True, "techo": v + lower, "tope": lower,
                    "desc": f"Sin coordinar, por debajo de {lower:.0f} m sobre el punto de referencia. ENAIRE no publica su "
                            f"altitud: estimada con el terreno, unos {v:.0f} m (techo absoluto, unos {v + lower:.0f} m s.n.m.)."}
        if (p.get("lowerReference") or "").upper() == "AMSL":
            return {**r, "clase": "amsl", "ref": 0.0, "techo": lower, "desc": f"Techo absoluto {lower:.0f} m s.n.m."}
        return {**r, "clase": "agl", "techo": lower, "desc": f"Máximo {lower:.0f} m sobre el suelo sin coordinar."}
    return {**r, "clase": "coordinar", "desc": "NO permitido el vuelo salvo coordinación o permiso."}


def valor(r, ter):
    """Techo (m sobre el suelo) que pone la zona en cada punto del terreno ter, o None si no limita la altura."""
    if r["clase"] == "coordinar":
        return np.zeros_like(ter)
    if r["clase"] == "agl":
        return np.full_like(ter, r["techo"])
    if r["clase"] == "amsl":
        v = r["techo"] - ter
        return np.minimum(v, r["tope"]) if r.get("tope") else v      # altitud estimada: nunca más que «N m sobre el suelo»
    return None


def base_suelo(r, ter, lat, lon, secs):
    """Altura sobre el suelo (m) a la que empieza la zona en cada punto; 0 = desde el suelo o no se sabe.
    Las zonas de espacio aéreo controlado son los VOLÚMENES de ese espacio (RD 517/2024, art. 42.1): por debajo de su
    límite inferior no hay zona, aunque el texto de ENAIRE diga «altura máxima de 60 m».
    - Límite inferior AMSL: ese límite menos el terreno.
    - TMA o CTA con límite AGL propio («1000ft AGL»): ese límite.
    - TMA o CTA cuyo límite es «el de cada sector»: el del sector (secs). Si no se conoce, 0 (se aplica la zona).
    No se usa con la regla 2 (límite sobre el punto de referencia del aeródromo)."""
    cero = np.zeros_like(ter)
    lo = r.get("lower")
    if not lo or lo <= 0 or r.get("ref"):
        return cero
    if r.get("generico"):
        sal = np.full_like(ter, np.inf)
        for g, s in secs or []:
            m = shapely.contains_xy(g, lon, lat)
            sal = np.where(m, np.minimum(sal, s["base"] - (ter if s["ref"] == "AMSL" else 0.0)), sal)
        return np.where(np.isfinite(sal), sal, 0.0)
    if (r.get("lower_ref") or "").upper() == "AMSL":
        return lo - ter
    return np.full_like(ter, lo) if r.get("espacio") else cero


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
