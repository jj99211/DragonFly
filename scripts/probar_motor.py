#!/usr/bin/env python3
"""Comprueba que el motor de DragonFly móvil (movil/motor.js) da el mismo techo que el de escritorio (dragonfly/analisis.py).

Analiza un GPX con el motor de Python (sin zonas urbanas, que el móvil no comprueba), guarda las zonas tal como las
devuelve ENAIRE, la altitud del terreno y el techo de cada punto, y ejecuta motor.js con esos mismos datos en Chrome
sin ventana. Compara punto a punto y los km de cada situación.

Uso: probar_motor.py <ruta.gpx> [AAAA-MM-DD]   (con el venv de VenB; usa la caché de DragonFly-datos)
DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0."""
import datetime
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "dragonfly"))
tmp = Path(tempfile.mkdtemp(prefix="dragonfly-motor-"))
(tmp / "datos").mkdir()
os.environ["DRAGONFLY_DATOS"] = str(tmp / "datos")
cache = Path("/ARCHIVOS/14_APLICACIONES/DragonFly/DragonFly-datos/cache")
if cache.exists():
    (tmp / "datos" / "cache").symlink_to(cache)

import analisis  # noqa: E402
import informe  # noqa: E402
import urbano  # noqa: E402
import zonas  # noqa: E402

gpx = sys.argv[1]
fecha = datetime.date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else None
crudas = {"uas": [], "nat": [], "sect": []}
_orig = zonas._consulta


def _consulta(url, lon, lat):
    sal = _orig(url, lon, lat)
    capa = url.rstrip("/").split("/")[-1]
    for g, p in sal:
        geo = json.loads(json.dumps(g.__geo_interface__))
        if "/ENP/" in url:
            crudas["nat"].append({"props": p, "geom": geo, "capa": url})
        elif "Airspace" in url:
            sec = zonas.sector(p)
            if sec:
                crudas["sect"].append({**sec, "geom": geo})
        elif capa != "3":
            crudas["uas"].append({"props": p, "geom": geo, "capa": {"0": "infraestructura", "2": "aero"}.get(capa, capa)})
    return sal


def sin_urbano(*a, **k):
    raise RuntimeError("prueba: sin zonas urbanas")


zonas._consulta = _consulta
urbano.zonas = sin_urbano
visto = {}
informe.generar = lambda res, carpeta, d: visto.update(d=d, res=res)
analisis.analizar(gpx, "prueba", fecha, aviso=lambda *a: None)
d = visto["d"]
# espacios naturales, como los guarda el móvil (mismo análisis del texto que zonas.espacios_naturales)
nat = []
for x in crudas["nat"]:
    p = x["props"]
    t = zonas.texto(p.get("REMARKS_TXT_ART") or p.get("message") or "")
    nat.append({"nombre": (p.get("NAME_TXT") or p.get("name") or "?"), "tipo": "ZEPA" if "ZEPA" in t else "Espacio natural",
                "geom": x["geom"]})
datos = {"fecha": fecha.isoformat() if fecha else None, "uas": crudas["uas"], "nat": nat, "sect": crudas["sect"],
         "pts": [[float(a), float(b), float(c), float(e)] for a, b, c, e in zip(d["lat"], d["lon"], d["km"], d["ter"])],
         "techo": [float(v) for v in d["techo"]]}
(tmp / "datos.js").write_text("const DATOS = " + json.dumps(datos) + ";")
(tmp / "prueba.html").write_text(f"""<!DOCTYPE html><meta charset="utf-8"><body><pre id="r">…</pre>
<script src="file://{RAIZ / 'movil' / 'motor.js'}"></script><script src="datos.js"></script><script>
const Z = DFMotor.preparar_zonas(DATOS.uas, DATOS.nat, DATOS.sect), R = DFMotor.ruta(Z, DATOS.pts, DATOS.fecha);
let dif = 0, max = 0, ej = [];
R.forEach((r, i) => {{ const e = Math.abs(r.techo - DATOS.techo[i]); if (e > 0.01) {{ dif++; if (ej.length < 5) ej.push([DATOS.pts[i][2].toFixed(2), r.techo, DATOS.techo[i]]); }} max = Math.max(max, e); }});
const km = c => (R.filter(r => r.cat === c).length * 0.025).toFixed(1);
document.getElementById("r").textContent = JSON.stringify({{puntos: R.length, distintos: dif, dif_max: max, ejemplos: ej,
  km_por_categoria: [0, 1, 2, 3].map(km), zonas: Z.zonas.length, naturales: Z.naturales.length}});
</script>""")
dom = subprocess.run(["google-chrome", "--headless=new", "--disable-gpu", "--allow-file-access-from-files",
                      "--virtual-time-budget=60000", "--dump-dom", f"file://{tmp / 'prueba.html'}"],
                     capture_output=True, text=True, timeout=300).stdout
import re  # noqa: E402
m = re.search(r'<pre id="r">(.*?)</pre>', dom, re.S)
js = json.loads(m.group(1)) if m and m.group(1).startswith("{") else {"error": dom[-500:]}
import numpy as np  # noqa: E402
cat = informe.cat(np.array(datos["techo"]))
print("Python: km por categoría", [f"{(cat == c).sum() * 0.025:.1f}" for c in range(4)])
print("JS:    ", json.dumps(js, ensure_ascii=False))
ok = js.get("distintos") == 0
print("RESULTADO:", "IGUALES" if ok else "DISTINTOS")
sys.exit(0 if ok else 1)
