"""Análisis de una ruta: techo de vuelo en cada punto y avisos (urbano, espacios naturales, foto, aeromodelismo).
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import json
import re
from datetime import date, datetime, timedelta

import numpy as np
import shapely
from shapely import affinity
from shapely.ops import unary_union

import rutas
import terreno
import urbano
import zonas
from config import INFORMES, TECHO_ABIERTA, VERSION

URL_INTERIOR = ("https://www.interior.gob.es/opencms/es/servicios-al-ciudadano/"
                "comunicacion-operaciones-de-aeronaves-pilotadas-por-control-remoto-uas/")


def runs(mask, km, hueco=0):
    """[(km inicial, km final)] de los tramos donde mask es cierto. hueco: tramos separados por menos de esos
    puntos se unen (solo para listar avisos; los techos se calculan punto a punto)."""
    if hueco:
        mask = np.asarray(mask, bool).copy()
        idx = np.flatnonzero(mask)
        for a, b in zip(idx[:-1], idx[1:]):
            if 1 < b - a <= hueco + 1:
                mask[a:b] = True
    sal, ini = [], None
    for i, v in enumerate(mask):
        if v and ini is None:
            ini = i
        if ini is not None and (not v or i == len(mask) - 1):
            fin = i if v else i - 1
            sal.append((round(float(km[ini]), 1), round(float(km[fin]), 1)))
            ini = None
    return sal


def _metros(lat0):
    k = np.cos(np.radians(lat0)) * 111320.0
    return lambda g: affinity.scale(g, xfact=k, yfact=110540.0, origin=(0, 0))


def carpeta_para(nombre, fecha):
    limpio = re.sub(r"[^\w-]+", "_", nombre, flags=re.UNICODE).strip("_")[:50] or "ruta"
    return INFORMES / f"{(fecha or date.today()).strftime('%Y%m%d')}_{limpio}"


def analizar(gpx, nombre, fecha=None, aviso=print):
    """Analiza el GPX y escribe el informe. fecha: date del vuelo (o None). Devuelve la carpeta del informe."""
    aviso(f"Ruta: {nombre}")
    lat, lon, ele = rutas.leer_gpx(gpx)
    lat, lon, km, ele = rutas.remuestrear(lat, lon, ele)
    n = len(lat)
    aviso(f"Track: {km[-1]:.1f} km, {n} puntos cada 25 m")
    aviso("Altitud del terreno…")
    ter, fuente_ter = terreno.altitudes(lat, lon, ele, aviso)
    aviso("Zonas UAS de ENAIRE…")
    uas, urbano_enaire = zonas.zonas_uas(lat, lon, aviso)
    secs = zonas.sectores(lat, lon, aviso)
    zonas.estimar_referencias(uas, terreno.punto, aviso)
    aviso("Espacios naturales (datos no AIP)…")
    enp = zonas.espacios_naturales(lat, lon, aviso)
    aviso("Zonas urbanas…")
    try:
        urb, err_urb, sin_urb = urbano.zonas(lat, lon, aviso)
        sin_urb = [(round(float(km[a]), 1), round(float(km[b]), 1)) for a, b in sin_urb]
    except Exception as ex:
        urb, err_urb, sin_urb = [], str(ex), [(0.0, round(float(km[-1]), 1))]
        aviso(f"  aviso: {ex}")

    techo = np.full(n, TECHO_ABIERTA)
    limita = np.full(n, -1)
    lista, encima, sin_sector = [], {}, False
    for g, p, capa in uas:
        if not zonas.vigente(p, fecha):
            continue
        r = zonas.regla(p)
        m = shapely.contains_xy(g, lon, lat)
        if not m.any():
            continue
        if r["upper"] is not None and (r["upper_ref"] or "").upper() == "AMSL":
            m &= ~(r["upper"] < ter)              # la zona queda por debajo del terreno: no aplica
        alto = m & (zonas.base_suelo(r, ter, lat, lon, secs) >= TECHO_ABIERTA)   # empieza más arriba de lo que sube el dron
        if alto.any() and r.get("espacio"):
            nz = zonas.nombre(p, r)
            encima[nz] = encima.get(nz, np.zeros(n, bool)) | alto
        m &= ~alto
        sin_sector |= bool(r.get("generico") and secs is None and m.any())
        if not m.any():
            continue
        nom_z = zonas.nombre(p, r)
        clave = (nom_z, p.get("identifier"), r["clase"], r.get("techo"), r["texto"])
        igual = next((x for x in lista if x["_clave"] == clave), None)
        if igual:                                  # la misma zona partida en varios polígonos (p. ej. ADIF): una sola
            igual["_mask"] |= m
            igual["_geom"] = igual["_geom"].union(g)
            mm = igual["_mask"]
            igual["tramos"] = runs(mm, km)
            igual["ter_min"], igual["ter_max"] = float(np.nanmin(ter[mm])), float(np.nanmax(ter[mm]))
            if r["clase"] == "amsl":
                v = zonas.valor(r, ter)
                igual["margen_min"], igual["margen_max"] = float(np.nanmin(v[mm])), float(np.nanmax(v[mm]))
            li = lista.index(igual)
        z = {"n": len(lista) + 1, "nombre": nom_z, "_clave": clave,
             "ident": p.get("identifier"), "capa": capa, "motivo": p.get("reasons"), "regla": r,
             "email": p.get("email"), "telefono": p.get("phone"), "web": p.get("siteURL"),
             "tramos": runs(m, km), "ter_min": float(np.nanmin(ter[m])), "ter_max": float(np.nanmax(ter[m])),
             "temporal": bool(p.get("startDateTime") or p.get("endDateTime"))}
        if igual:
            if r["clase"] in ("coordinar", "agl", "amsl"):
                v = zonas.valor(r, ter)
                upd = m & (v < techo)
                techo[upd], limita[upd] = v[upd], li
            continue
        if r["clase"] in ("coordinar", "agl", "amsl"):
            v = zonas.valor(r, ter)
            if r["clase"] == "amsl":
                z["margen_min"], z["margen_max"] = float(np.nanmin(v[m])), float(np.nanmax(v[m]))
            upd = m & (v < techo)
            techo[upd], limita[upd] = v[upd], len(lista)
        z["_mask"], z["_geom"] = m, g
        lista.append(z)
    neg = techo < 0
    techo = np.maximum(techo, 0)

    # avisos
    foto = np.zeros(n, bool)
    aerom = np.zeros(n, bool)
    for z in lista:
        if z["regla"]["clase"] == "foto":
            foto |= z["_mask"]
        if z["regla"]["clase"] == "aeromodelismo":
            aerom |= z["_mask"]
    a_m = _metros(float(np.mean(lat)))
    if urb:
        u = a_m(unary_union([g for g, _ in urb])).buffer(urbano.RADIO - 10)
        k = np.cos(np.radians(float(np.mean(lat)))) * 111320.0
        urb_m = shapely.contains_xy(u, lon * k, lat * 110540.0)
    else:
        urb_m = np.zeros(n, bool)
    naturales = []
    for g, info in enp:
        m = shapely.contains_xy(g, lon, lat)
        if m.any() and not any(x["nombre"] == info["nombre"] and x["tipo"] == info["tipo"] for x in naturales):
            naturales.append({**info, "tramos": runs(m, km, 6), "_mask": m, "_geom": g})
        elif m.any():
            x = next(x for x in naturales if x["nombre"] == info["nombre"] and x["tipo"] == info["tipo"])
            x["_mask"] |= m
            x["tramos"] = runs(x["_mask"], km, 6)

    def cerrar(mk):
        mk = mk.copy()
        idx = np.flatnonzero(mk)
        for a, b in zip(idx[:-1], idx[1:]):
            if 1 < b - a <= 7:
                mk[a:b] = True
        return mk
    urb_m, foto, aerom = cerrar(urb_m), cerrar(foto), cerrar(aerom)

    # tramos homogéneos: solo por el techo y la zona que lo pone (los avisos van en su propia tabla)
    tramos, ini = [], 0
    for i in range(1, n + 1):
        if i == n or limita[i] != limita[ini]:
            tramos.append((ini, i - 1))
            ini = i
    fus = []
    for a, b in tramos:                    # tramos de menos de 100 m con el mismo límite: al anterior
        if fus and b - a < 4 and limita[a] == limita[fus[-1][0]]:
            fus[-1] = (fus[-1][0], b)
        else:
            fus.append((a, b))
    filas = []
    for a, b in fus:
        s = slice(a, b + 1)
        li = int(limita[a])
        z = lista[li] if li >= 0 else None
        tmin, tmax = float(techo[s].min()), float(techo[s].max())
        if tmax <= 0:
            estado = "prohibido de hecho" if z and z["regla"]["clase"] == "amsl" else "prohibido sin coordinar"
        elif tmin <= 0:
            estado = "en parte prohibido"
        elif tmin < TECHO_ABIERTA:
            estado = "limitado"
        else:
            estado = "120 m"
        filas.append({"km_ini": round(float(km[a]), 1), "km_fin": round(float(km[b]), 1),
                      "ter_min": float(np.nanmin(ter[s])), "ter_max": float(np.nanmax(ter[s])),
                      "techo_min": tmin, "techo_max": tmax, "estado": estado,
                      "zona": f"{z['n']}. {z['nombre']}" if z else "Categoría abierta",
                      "techo_abs": z["regla"].get("techo") if z and z["regla"]["clase"] == "amsl" else None})

    unidas = []
    for f in filas:                        # filas seguidas con la misma zona y situación: una sola
        u = unidas[-1] if unidas else None
        if u and u["zona"] == f["zona"] and u["estado"] == f["estado"] \
                and f["km_ini"] - u["km_fin"] <= 0.15:
            u.update(km_fin=f["km_fin"], ter_min=min(u["ter_min"], f["ter_min"]), ter_max=max(u["ter_max"], f["ter_max"]),
                     techo_min=min(u["techo_min"], f["techo_min"]), techo_max=max(u["techo_max"], f["techo_max"]))
        else:
            unidas.append(f)
    filas = unidas

    lim_pt = np.where(techo <= 0, 0, np.where(techo < TECHO_ABIERTA, 1, 2))
    paso = float(km[1] - km[0]) if n > 1 else 0
    res = {"version": VERSION, "nombre": nombre, "gpx": str(gpx), "fecha": fecha.isoformat() if fecha else None,
           "generado": datetime.now().isoformat(timespec="seconds"), "km_total": round(float(km[-1]), 1),
           "fuente_terreno": fuente_ter, "ter_min": float(np.nanmin(ter)), "ter_max": float(np.nanmax(ter)),
           "km_prohibido": round(float((lim_pt == 0).sum() * paso), 1),
           "km_limitado": round(float((lim_pt == 1).sum() * paso), 1),
           "km_libre": round(float((lim_pt == 2).sum() * paso), 1),
           "de_hecho": runs(neg, km), "tramos": filas,
           "zonas": [{k: v for k, v in z.items() if not k.startswith("_")} for z in lista],
           "naturales": [{k: v for k, v in x.items() if not k.startswith("_")} for x in naturales],
           "encima": [{"nombre": k, "tramos": runs(v, km)} for k, v in encima.items()], "sin_sector": sin_sector,
           "urbano": runs(urb_m, km, 6), "urbano_error": err_urb, "urbano_sin": sin_urb,
           "urbano_texto": zonas.texto((urbano_enaire or {}).get("description") or ""),
           "foto": runs(foto, km, 6), "aeromodelismo": runs(aerom, km, 6), "url_interior": URL_INTERIOR}
    # avisos de la tabla aparte: (aviso, tramos)
    res["avisos"] = [(t, v) for t, v in (
        ("Zona urbana: comunicación previa al Ministerio del Interior", res["urbano"]),
        ("Zona urbana sin comprobar: revísala en ENAIRE Drones", res["urbano_sin"]),
        *((f"{x['tipo']} «{x['nombre']}»: posible normativa medioambiental", x["tramos"]) for x in naturales),
        ("Vuelo fotográfico restringido (CECAF)", res["foto"]),
        ("Aeromodelismo", res["aeromodelismo"])) if v]
    if fecha:
        lim = fecha - timedelta(days=5)
        res["comunicar_antes"] = lim.isoformat()
        res["plazo_vencido"] = date.today() > lim

    carpeta = carpeta_para(nombre, fecha)
    carpeta.mkdir(parents=True, exist_ok=True)
    (carpeta / "analisis.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=str))
    aviso("Mapa, perfil y documento PDF…")
    import informe
    informe.generar(res, carpeta, {"lat": lat, "lon": lon, "km": km, "ter": ter, "techo": techo,
                                   "zonas": lista, "naturales": naturales, "urbano": urb, "sectores": secs})
    aviso(f"Hecho: {carpeta}")
    return carpeta
