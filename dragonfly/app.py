"""DragonFly: aplicación web local (127.0.0.1:8868).
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0 (ver LICENSE.md)."""
import json
import os
import subprocess
import threading
import time
import uuid
from datetime import date, datetime
from pathlib import Path

from flask import Flask, abort, jsonify, redirect, render_template, request, send_from_directory, url_for
from werkzeug.utils import secure_filename

import actualizaciones as AC
import analisis
import rutas
from config import APP, ENTRADA, INFORMES, VERSION
from informe import fdate, fkm

app = Flask(__name__)
app.jinja_env.globals.update(VERSION=VERSION, fdate=fdate, fkm=fkm, nueva_version=AC.nueva,
                             no_actualizable=AC.se_puede_actualizar,
                             fecha_hora=lambda t: datetime.fromtimestamp(t).strftime("%d/%m/%Y %H:%M"))
TRABAJOS = {}


def _informes():
    sal = []
    for d in sorted(INFORMES.glob("*/"), reverse=True):
        try:
            r = json.loads((d / "analisis.json").read_text())
        except Exception:
            continue
        sal.append({"carpeta": d.name, "nombre": r["nombre"], "fecha": r.get("fecha"), "generado": r["generado"]})
    return sal


@app.route("/")
def inicio():
    return render_template("inicio.html", rutas=rutas.rutas_venb(), informes=_informes(), hoy=date.today().isoformat())


def _lanzar(gpx, nombre, fecha):
    tid = uuid.uuid4().hex[:10]
    t = TRABAJOS[tid] = {"log": [], "fin": False, "carpeta": None, "error": None, "nombre": nombre}

    def correr():
        try:
            c = analisis.analizar(gpx, nombre, fecha, aviso=lambda m: t["log"].append(m))
            t["carpeta"] = c.name
        except Exception as ex:
            import traceback
            t["error"] = str(ex)
            t["log"].append("ERROR: " + str(ex))
            t["log"].append(traceback.format_exc())
        t["fin"] = True
    threading.Thread(target=correr, daemon=True).start()
    return redirect(url_for("trabajo", tid=tid))


@app.post("/analizar")
def analizar():
    f = request.form.get("fecha")
    fecha = date.fromisoformat(f) if f else None
    if request.form.get("ruta"):
        r = rutas.ruta_venb(request.form["ruta"])
        if not r:
            abort(404)
        return _lanzar(r["gpx"], request.form.get("nombre") or r["nombre"], fecha)
    fich = request.files.get("gpx")
    if not fich or not fich.filename:
        return redirect(url_for("inicio"))
    destino = ENTRADA / f"{datetime.now():%Y%m%d-%H%M%S}_{secure_filename(fich.filename) or 'ruta.gpx'}"
    fich.save(destino)
    return _lanzar(str(destino), request.form.get("nombre") or Path(fich.filename).stem, fecha)


@app.route("/trabajo/<tid>")
def trabajo(tid):
    if tid not in TRABAJOS:
        return redirect(url_for("inicio"))
    return render_template("trabajo.html", tid=tid, t=TRABAJOS[tid])


@app.route("/estado/<tid>")
def estado(tid):
    t = TRABAJOS.get(tid) or abort(404)
    return jsonify(t)


@app.route("/informe/<carpeta>")
def informe(carpeta):
    d = INFORMES / secure_filename(carpeta)
    try:
        r = json.loads((d / "analisis.json").read_text())
    except Exception:
        abort(404)
    pdf = next(iter(sorted(d.glob("*.pdf"))), None)
    return render_template("informe.html", r=r, carpeta=d.name, pdf=pdf.name if pdf else None)


@app.route("/fichero/<carpeta>/<nombre>")
def fichero(carpeta, nombre):
    return send_from_directory(INFORMES / secure_filename(carpeta), secure_filename(nombre))


@app.post("/abrir/<carpeta>")
def abrir(carpeta):
    d = INFORMES / secure_filename(carpeta)
    pdf = next(iter(sorted(d.glob("*.pdf"))), None)
    destino = pdf if (pdf and request.form.get("que") == "pdf") else d
    subprocess.Popen(["xdg-open", str(destino)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     start_new_session=True)
    return ("", 204)


MANUALES = {"usuario": ("manual.md", "Manual de usuario", "Manual_DragonFly.pdf"),
            "instalacion": ("instalacion.md", "Manual de instalación", "Instalacion_DragonFly.pdf")}


@app.route("/manuales")
def manuales():
    return render_template("manuales.html", manuales=MANUALES, ac=AC.estado(),
                           pdfs={k: (APP / "manual" / v[2]).exists() for k, v in MANUALES.items()})


@app.route("/manual/<doc>")
def manual(doc):
    import markdown
    m = MANUALES.get(doc) or abort(404)
    html = markdown.markdown((APP / "manual" / m[0]).read_text(), extensions=["tables", "fenced_code"])
    return render_template("manual.html", doc=doc, titulo=m[1], html=html, pdf=request.args.get("pdf"))


@app.route("/manual/<doc>.pdf")
def manual_pdf(doc):
    m = MANUALES.get(doc) or abort(404)
    return send_from_directory(APP / "manual", m[2])


@app.post("/actualizaciones/buscar")
def actualizaciones_buscar():
    AC.en_segundo_plano()
    time.sleep(3)
    return redirect(url_for("manuales"))


@app.post("/actualizar")
def actualizar():
    n = AC.nueva()
    if not n or AC.se_puede_actualizar():
        return redirect(url_for("inicio"))
    AC.actualizar()
    return render_template("actualizando.html", n=n)


@app.route("/actualizar/estado")
def actualizar_estado():
    return jsonify(AC.progreso())


@app.route("/licencia")
@app.route("/licencia/legal")
def licencia():
    f = "LEGALCODE.txt" if request.path.endswith("/legal") else "LICENSE.md"
    return send_from_directory(APP, f, mimetype="text/plain; charset=utf-8")


@app.route("/ping")
def ping():
    return "DragonFly"


@app.post("/salir")
def salir():
    threading.Thread(target=lambda: (time.sleep(0.5), os._exit(0)), daemon=True).start()
    return render_template("adios.html")
