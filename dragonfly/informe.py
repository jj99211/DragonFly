"""Mapa y perfil (SVG + PNG con matplotlib) y documento PDF (reportlab), sobrio.
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import io
import math
import urllib.request
from datetime import date, datetime
from xml.sax.saxutils import escape

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from matplotlib.collections import LineCollection
from matplotlib.lines import Line2D
from matplotlib.patches import Patch
from PIL import Image

from config import CACHE, TECHO_ABIERTA, UA, VERSION

plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 8, "svg.fonttype": "none"})
COL = ["#c62828", "#ef6c00", "#f9a825", "#2e7d32"]          # 0 m, <60 m, <120 m, 120 m
ETQ = ["Prohibido o coordinar", "Techo < 60 m", "Techo 60–119 m", "Techo 120 m"]
TMS = "https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{ty}.jpeg"
R = 6378137.0


def fdate(s):
    if not s:
        return "—"
    d = s if isinstance(s, (date, datetime)) else datetime.fromisoformat(s)
    return d.strftime("%d/%m/%Y")


def fkm(t):
    return "; ".join(f"{a:.1f}–{b:.1f}".replace(".", ",") for a, b in t) if t else "—"


def merc(lon, lat):
    lon, lat = np.asarray(lon, float), np.asarray(lat, float)
    return R * np.radians(lon), R * np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))


def cat(t):
    return np.where(t <= 0, 0, np.where(t < 60, 1, np.where(t < TECHO_ABIERTA, 2, 3)))


def _tesela(z, x, y):
    d = CACHE / "teselas" / str(z) / str(x)
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{y}.jpeg"
    if not f.exists():
        datos = urllib.request.urlopen(urllib.request.Request(TMS.format(z=z, x=x, ty=2 ** z - 1 - y), headers=UA),
                                       timeout=60).read()
        f.write_bytes(datos)
    return Image.open(f).convert("L").convert("RGB")


def _fondo(ax, x0, x1, y0, y1):
    """Mosaico IGN Base en gris bajo el mapa. Sin red, sin fondo."""
    ancho = x1 - x0
    z = int(np.clip(math.floor(math.log2(2 * math.pi * R * 7 / ancho)), 6, 16))
    tam = 2 * math.pi * R / 2 ** z

    def tx(x):
        return int((x + math.pi * R) // tam)

    def ty(y):
        return int((math.pi * R - y) // tam)
    xs, ys = range(tx(x0), tx(x1) + 1), range(ty(y1), ty(y0) + 1)
    if len(xs) * len(ys) > 120:
        return
    try:
        mos = Image.new("RGB", (256 * len(xs), 256 * len(ys)))
        for i, x in enumerate(xs):
            for j, y in enumerate(ys):
                mos.paste(_tesela(z, x, y), (256 * i, 256 * j))
    except Exception:
        return
    ext = (xs[0] * tam - math.pi * R, (xs[-1] + 1) * tam - math.pi * R,
           math.pi * R - (ys[-1] + 1) * tam, math.pi * R - ys[0] * tam)
    ax.imshow(mos, extent=ext, alpha=0.55, zorder=0, interpolation="bilinear")


def _contornos(ax, g, **kw):
    for p in getattr(g, "geoms", [g]):
        if p.geom_type != "Polygon":
            continue
        x, y = merc(*p.exterior.xy)
        ax.fill(x, y, **kw)


def mapa(res, d, carpeta):
    lat, lon, km, techo = d["lat"], d["lon"], d["km"], d["techo"]
    x, y = merc(lon, lat)
    mx, my = (x.max() - x.min()) * 0.08 + 300, (y.max() - y.min()) * 0.08 + 300
    x0, x1, y0, y1 = x.min() - mx, x.max() + mx, y.min() - my, y.max() + my
    w, h = x1 - x0, y1 - y0
    fw = 7.1
    fh = float(np.clip(fw * h / w, 3.5, 9.3))
    fig, ax = plt.subplots(figsize=(fw, fh))
    _fondo(ax, x0, x1, y0, y1)
    for g, _ in d["urbano"]:
        _contornos(ax, g, facecolor="#8d6e63", alpha=0.35, edgecolor="none", zorder=1)
    for z in d["naturales"]:
        _contornos(ax, z["_geom"], facecolor="#2e7d32", alpha=0.07, edgecolor="#2e7d32", lw=0.8, ls="--", zorder=1)
    for z in d["zonas"]:
        c = z["regla"]["clase"]
        if c == "coordinar":
            _contornos(ax, z["_geom"], facecolor="#c62828", alpha=0.10, edgecolor="#c62828", lw=0.8, zorder=2)
        elif c == "amsl":
            _contornos(ax, z["_geom"], facecolor="none", edgecolor="#ef6c00", lw=0.8, ls="--", zorder=2)
    pts = np.column_stack([x, y]).reshape(-1, 1, 2)
    segs = np.concatenate([pts[:-1], pts[1:]], axis=1)
    k = cat(techo)[:-1]
    ax.plot(x, y, color="white", lw=4.2, zorder=3, solid_capstyle="round")
    ax.add_collection(LineCollection(segs, colors=[COL[i] for i in k], lw=2.4, zorder=4, capstyle="round"))
    paso = 5 if km[-1] < 60 else 10 if km[-1] < 150 else 25 if km[-1] < 400 else 50
    for v in np.arange(paso, km[-1], paso):
        i = int(np.searchsorted(km, v))
        ax.plot(x[i], y[i], "o", ms=3, color="black", zorder=5)
        ax.annotate(f"{v:.0f}", (x[i], y[i]), xytext=(3, 3), textcoords="offset points", fontsize=7, zorder=6,
                    bbox=dict(boxstyle="round,pad=0.15", fc="white", ec="none", alpha=0.8))
    ax.plot(x[0], y[0], "s", ms=6, color="black", zorder=6)
    ax.annotate("Salida", (x[0], y[0]), xytext=(5, -10), textcoords="offset points", fontsize=7, zorder=6, weight="bold")
    for z in d["zonas"]:                                         # número de la zona, en su primer punto del track
        if z["regla"]["clase"] in ("coordinar", "amsl", "agl") and z["capa"] != "x":
            i = int(np.argmax(z["_mask"]))
            if z["regla"]["clase"] == "agl" and z["tramos"] == [(0.0, round(float(km[-1]), 1))]:
                continue
            ax.annotate(str(z["n"]), (x[i], y[i]), xytext=(-12, 6), textcoords="offset points", fontsize=7, zorder=7,
                        color="#c62828" if z["regla"]["clase"] == "coordinar" else "#a04000", weight="bold",
                        bbox=dict(boxstyle="circle,pad=0.15", fc="white", ec="0.4", lw=0.5))
    ax.set_xlim(x0, x1)
    ax.set_ylim(y0, y1)
    ax.set_aspect("equal")
    ax.set_xticks([]), ax.set_yticks([])
    ley = [Line2D([], [], color=c, lw=2.4, label=e) for c, e in zip(COL, ETQ)]
    ley += [Patch(fc="#c62828", alpha=0.25, ec="#c62828", label="Zona: coordinar"),
            Patch(fc="none", ec="#ef6c00", ls="--", label="Zona: techo s.n.m."),
            Patch(fc="#2e7d32", alpha=0.15, ec="#2e7d32", ls="--", label="Espacio natural"),
            Patch(fc="#8d6e63", alpha=0.4, label="Zona urbana")]
    ax.legend(handles=ley, loc="lower left", fontsize=6.3, framealpha=0.9, ncol=2)
    ax.text(0.995, 0.005, "Fondo: IGN Base (CC BY 4.0 scne.es) · Zonas: ENAIRE · Urbano: © OpenStreetMap",
            transform=ax.transAxes, ha="right", va="bottom", fontsize=5.5, color="0.25")
    fig.tight_layout(pad=0.2)
    fig.savefig(carpeta / "mapa.svg")
    fig.savefig(carpeta / "mapa.png", dpi=200)
    plt.close(fig)
    return fh / fw


def perfil(res, d, carpeta):
    km, ter, techo = d["km"], d["ter"], d["techo"]
    fig, ax = plt.subplots(figsize=(7.1, 2.9))
    ax.fill_between(km, ter.min() - 30, ter, color="0.75", lw=0, zorder=1)
    ax.plot(km, ter, color="0.3", lw=0.8, zorder=3)
    k = cat(techo)
    for c in range(4):
        ax.fill_between(km, ter, ter + techo, where=(k == c), color=COL[c], alpha=0.45, lw=0, step="mid", zorder=2)
    rojo = k == 0
    ax.fill_between(km, ter, ter + 6, where=rojo, color=COL[0], alpha=0.9, lw=0, step="mid", zorder=2)
    for z in d["zonas"]:
        if z["regla"]["clase"] == "amsl":
            m = z["_mask"]
            ax.plot(np.where(m, km, np.nan), np.where(m, z["regla"]["techo"], np.nan), color="#a04000", lw=0.8,
                    ls="--", zorder=4)
    ax.set_xlim(0, km[-1])
    ax.set_ylim(ter.min() - 30, ter.max() + TECHO_ABIERTA + 20)
    ax.set_xlabel("km")
    ax.set_ylabel("m s.n.m.")
    ax.grid(axis="y", color="0.85", lw=0.5)
    ley = [Patch(fc=c, alpha=0.5, label=e) for c, e in zip(COL, ETQ)]
    ley += [Line2D([], [], color="#a04000", ls="--", lw=0.8, label="Techo absoluto de una zona")]
    ax.legend(handles=ley, fontsize=6.3, loc="upper right", ncol=3, framealpha=0.9)
    fig.tight_layout(pad=0.3)
    fig.savefig(carpeta / "perfil.svg")
    fig.savefig(carpeta / "perfil.png", dpi=200)
    plt.close(fig)


# ---------------------------------------------------------------- PDF
def _pdf(res, carpeta, prop_mapa):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import (Image as Img, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer,
                                    Table, TableStyle)
    pdfmetrics.registerFont(TTFont("DV", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"))
    pdfmetrics.registerFont(TTFont("DVB", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"))
    from reportlab.lib.fonts import addMapping
    addMapping("DV", 0, 0, "DV"), addMapping("DV", 1, 0, "DVB"), addMapping("DV", 0, 1, "DV"), addMapping("DV", 1, 1, "DVB")
    st = {"t": ParagraphStyle("t", fontName="DVB", fontSize=15, leading=19, spaceAfter=4),
          "h": ParagraphStyle("h", fontName="DVB", fontSize=11, leading=14, spaceBefore=8, spaceAfter=4),
          "h3": ParagraphStyle("h3", fontName="DVB", fontSize=9, leading=12, spaceBefore=6, spaceAfter=2),
          "p": ParagraphStyle("p", fontName="DV", fontSize=8.6, leading=11.4, spaceAfter=3),
          "li": ParagraphStyle("li", fontName="DV", fontSize=8.6, leading=11.4, leftIndent=10, bulletIndent=0, spaceAfter=2),
          "c": ParagraphStyle("c", fontName="DV", fontSize=7.4, leading=9.2),
          "pq": ParagraphStyle("pq", fontName="DV", fontSize=6.8, leading=8.4, textColor=colors.HexColor("#444444"))}
    E = escape
    ancho = A4[0] - 3.6 * cm
    hz = [Paragraph("DragonFly · Restricciones para volar el dron", st["t"]),
          Paragraph(f"<b>{E(res['nombre'])}</b>", st["p"]),
          Paragraph(f"Fecha del vuelo: {fdate(res['fecha']) if res['fecha'] else 'sin indicar'} · Distancia: "
                    f"{res['km_total']:.1f} km · Terreno: {res['ter_min']:.0f}–{res['ter_max']:.0f} m "
                    f"({E(res['fuente_terreno'])})".replace(".", ",", 1), st["p"]),
          Paragraph(f"Consulta: {fdate(res['generado'])} a las {res['generado'][11:16]} · Fuentes: ENAIRE "
                    "(zonas UAS y espacios naturales), IGN (MDT05 y mapa base), OpenStreetMap (zonas urbanas)", st["pq"]),
          Paragraph("Resumen", st["h"])]
    li = []
    li.append(f"Hasta 120 m sobre el suelo (categoría abierta): <b>{res['km_libre']:.1f} km</b>. Con techo menor: "
              f"<b>{res['km_limitado']:.1f} km</b>. Prohibido o solo con coordinación: <b>{res['km_prohibido']:.1f} km</b>.")
    if res["de_hecho"]:
        li.append(f"<b>Prohibido de hecho</b> (el techo absoluto de la zona queda por debajo del terreno): km {fkm(res['de_hecho'])}.")
    if res["urbano"]:
        if res.get("comunicar_antes"):
            t = (f"<b>Zona urbana</b> en km {fkm(res['urbano'])}. Si vuelas ahí, comunica el vuelo al Ministerio del "
                 f"Interior como tarde el <b>{fdate(res['comunicar_antes'])}</b> (5 días naturales antes).")
            if res.get("plazo_vencido"):
                t += " <b>El plazo ya ha vencido: no vueles en esos tramos.</b>"
        else:
            t = (f"<b>Zona urbana</b> en km {fkm(res['urbano'])}: comunica el vuelo al Ministerio del Interior con 5 días "
                 "naturales de antelación (indica la fecha del vuelo para calcular el plazo).")
        li.append(t)
    if res.get("urbano_sin"):
        li.append(f"<b>No se han podido comprobar las zonas urbanas</b> en km {fkm(res['urbano_sin'])} "
                  f"({E(res['urbano_error'] or 'sin respuesta')}): revísalas en ENAIRE Drones o repite el análisis más tarde.")
    if res.get("sin_sector"):
        li.append("No se han podido consultar los sectores de los TMA: se ha aplicado su límite de 60 m en todo su ámbito.")
    for x in res["naturales"]:
        li.append(f"<b>{E(x['tipo'])} «{E(x['nombre'])}»</b> en km {fkm(x['tramos'])}: sin datos AIP, no prohíbe el "
                  "vuelo, pero <b>puede haber normativa medioambiental</b>. Consulta al gestor.")
    if res["foto"]:
        li.append(f"<b>Vuelo fotográfico restringido</b> (CECAF) en km {fkm(res['foto'])}: para captar imágenes hay "
                  "que pedir antes las condiciones técnicas (cecaf@ea.mde.es).")
    if res["aeromodelismo"]:
        li.append(f"Zona de aeromodelismo en km {fkm(res['aeromodelismo'])}: atención a otros aeromodelos.")
    hz += [Paragraph(t, st["li"], bulletText="•") for t in li]
    hz += [Spacer(1, 4), Img(str(carpeta / "mapa.png"), width=ancho, height=ancho * prop_mapa)]
    hz += [PageBreak(), Paragraph("Perfil: altura máxima a la que puedes volar", st["h"]),
           Paragraph("Sobre el terreno (gris), la franja de color llega a la altitud máxima permitida en cada punto. "
                     "Sin franja (marca roja), prohibido o solo con coordinación.", st["p"]),
           Img(str(carpeta / "perfil.png"), width=ancho, height=ancho * 2.9 / 7.1),
           Paragraph("Tramos", st["h"])]
    filas = [[Paragraph(f"<b>{t}</b>", st["c"]) for t in
              ("Km", "Terreno (m)", "Techo sobre el suelo", "Situación", "Zona que limita")]]
    for t in res["tramos"]:
        tec = f"{t['techo_min']:.0f} m" if abs(t["techo_max"] - t["techo_min"]) < 1 else \
            f"{t['techo_min']:.0f}–{t['techo_max']:.0f} m"
        sit = t["estado"] + (f" (techo {t['techo_abs']:.0f} m s.n.m.)" if t["techo_abs"] else "")
        filas.append([Paragraph(f"{t['km_ini']:.1f}–{t['km_fin']:.1f}".replace(".", ","), st["c"]),
                      Paragraph(f"{t['ter_min']:.0f}–{t['ter_max']:.0f}", st["c"]), Paragraph(tec, st["c"]),
                      Paragraph(E(sit), st["c"]), Paragraph(E(t["zona"]), st["c"])])
    tb = Table(filas, colWidths=[2.1 * cm, 2.0 * cm, 2.4 * cm, 4.6 * cm, 6.2 * cm], repeatRows=1)
    sobrio = TableStyle([("LINEBELOW", (0, 0), (-1, 0), 0.8, colors.black),
                            ("LINEBELOW", (0, 1), (-1, -1), 0.25, colors.HexColor("#999999")),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 1.5),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5)])
    tb.setStyle(sobrio)
    hz += [tb, Paragraph("Techo: máximo 120 m sobre el suelo en categoría abierta.", st["pq"])]
    if res["avisos"]:
        ta = Table([[Paragraph(f"<b>{t}</b>", st["c"]) for t in ("Aviso", "Km")]] +
                   [[Paragraph(E(t), st["c"]), Paragraph(fkm(v), st["c"])] for t, v in res["avisos"]],
                   colWidths=[6.6 * cm, 10.7 * cm], repeatRows=1)
        ta.setStyle(sobrio)
        hz += [Paragraph("Avisos por tramos", st["h"]), ta,
               Paragraph("No cambian el techo: son comprobaciones o permisos aparte.", st["pq"])]

    hz += [PageBreak(), Paragraph("Zonas que cruza la ruta", st["h"])]
    for z in res["zonas"]:
        r = z["regla"]
        b = [Paragraph(f"{z['n']}. {E(z['nombre'])}" + (f" ({E(z['ident'])})" if z["ident"] and z["ident"] not in z["nombre"] else "") +
                       (" · temporal" if z["temporal"] else ""), st["h3"]),
             Paragraph(f"<b>Km:</b> {fkm(z['tramos'])} · <b>Terreno:</b> {z['ter_min']:.0f}–{z['ter_max']:.0f} m", st["p"]),
             Paragraph(f"<b>Regla:</b> {E(r['desc'])}", st["p"])]
        if r["clase"] == "amsl":
            lo, hi = z["margen_min"], z["margen_max"]
            calc = (f"<b>Cálculo:</b> {r['ref']:.0f} m{' (estimada)' if r.get('ref_est') else ''} + {r['lower']:.0f} m = "
                    f"<b>{r['techo']:.0f} m s.n.m.</b> "
                    f"Menos el terreno ({z['ter_min']:.0f}–{z['ter_max']:.0f} m): ")
            if hi <= 0:
                calc += "<b>prohibido de hecho en toda la zona</b> (el techo queda bajo el suelo)."
            elif lo <= 0:
                calc += (f"<b>entre 0 y {min(hi, TECHO_ABIERTA):.0f} m sobre el suelo</b>; donde el terreno supera "
                         f"{r['techo']:.0f} m, prohibido de hecho.")
            else:
                calc += f"<b>{lo:.0f}–{min(hi, TECHO_ABIERTA):.0f} m sobre el suelo</b>" + \
                        (" (máximo 120 m en categoría abierta)." if hi > TECHO_ABIERTA else ".")
            b.append(Paragraph(calc, st["p"]))
        cont = " · ".join(v for v in (z.get("email"), z.get("telefono")) if v)
        if cont and r["clase"] in ("coordinar", "amsl", "agl"):
            b.append(Paragraph(f"<b>Para volar más alto o coordinar:</b> {E(cont)}" +
                               (f" · al menos {r['dias']} días hábiles antes" if r.get("dias") else ""), st["p"]))
        b.append(Paragraph("ENAIRE: " + E(r["texto"]).replace("\n", " "), st["pq"]))
        hz.append(KeepTogether(b))
    if res["encima"]:
        hz.append(KeepTogether([
            Paragraph("Zonas que empiezan por encima de 120 m", st["h3"]),
            Paragraph("No limitan el vuelo: en estos km su límite inferior queda a 120 m o más sobre el suelo, aunque su "
                      "texto en ENAIRE hable de «altura máxima de 60 m» (RD 517/2024, art. 42.1: la zona es el volumen de "
                      "espacio aéreo controlado). " + " · ".join(f"<b>{E(x['nombre'])}:</b> km {fkm(x['tramos'])}"
                                                                for x in res["encima"]) + ".", st["p"])]))
    if res["naturales"] or res["urbano"]:
        hz.append(Paragraph("Avisos (datos no AIP)", st["h"]))
    for x in res["naturales"]:
        hz.append(KeepTogether([Paragraph(f"{E(x['tipo'])}: {E(x['nombre'])}", st["h3"]),
                                Paragraph(f"<b>Km:</b> {fkm(x['tramos'])}. No prohíbe el vuelo según la normativa "
                                          "aeronáutica, pero puede haber normativa medioambiental (plan de gestión, "
                                          "época de cría). Gestor: " + E(x.get("enlace") or x.get("contacto") or "—"),
                                          st["p"]),
                                Paragraph("ENAIRE: " + E(x["texto"]).replace("\n", " "), st["pq"])]))
    if res["urbano"]:
        hz.append(KeepTogether([Paragraph("Entorno urbano", st["h3"]),
                                Paragraph(f"<b>Km:</b> {fkm(res['urbano'])} (núcleos, polígonos y parques de "
                                          "OpenStreetMap a menos de 50 m del track). Comunicación al Ministerio del "
                                          f"Interior: {E(res['url_interior'])}", st["p"]),
                                Paragraph("ENAIRE: " + E(res["urbano_texto"]).replace("\n", " "), st["pq"])]))
    hz += [Spacer(1, 8), Paragraph(
        "Documento orientativo, generado con los datos publicados en el momento de la consulta. La víspera, comprueba en "
        "ENAIRE Drones las zonas temporales y los NOTAM. Siempre: categoría abierta, vuelo a la vista (VLOS), operador "
        "registrado y seguro.", st["pq"])]

    def pie(c, doc):
        c.setFont("DV", 6.5)
        c.drawString(1.8 * cm, 1.0 * cm, f"DragonFly {VERSION} · {res['nombre']}")
        c.drawRightString(A4[0] - 1.8 * cm, 1.0 * cm, f"{doc.page}")
    import re
    nombre = re.sub(r"[^\w-]+", "_", res["nombre"]).strip("_")[:50]
    ruta = carpeta / f"DragonFly_{nombre}.pdf"
    SimpleDocTemplate(str(ruta), pagesize=A4, leftMargin=1.8 * cm, rightMargin=1.8 * cm, topMargin=1.6 * cm,
                      bottomMargin=1.6 * cm, title=f"DragonFly · {res['nombre']}", author="DragonFly").build(
        hz, onFirstPage=pie, onLaterPages=pie)
    return ruta


def generar(res, carpeta, d):
    prop = mapa(res, d, carpeta)
    perfil(res, d, carpeta)
    return _pdf(res, carpeta, prop)
