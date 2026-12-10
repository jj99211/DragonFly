// DragonFly móvil: restricciones para volar el dron en una ruta, también sin cobertura.
// Con cobertura descarga de ENAIRE las zonas UAS y los espacios naturales a menos de FRANJA m del track y los guarda en el
// móvil; después calcula todo aquí (motor.js, las mismas reglas que DragonFly de escritorio): en tu posición, en cualquier
// sitio que toques del mapa y a lo largo de la ruta. No comprueba las zonas urbanas: solo avisa.
// El mapa de fondo NO se descarga: se leen (sin escribir nunca) las imágenes que VenB móvil guardó en este mismo
// dominio (cachés «venb-teselas-<ruta>»). Si no están, se ve el track sin fondo y un aviso.
// DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0.
"use strict";
const $ = id => document.getElementById(id);
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const UAS = "https://servais.enaire.es/insignia/rest/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer";
const CAPAS_UAS = [[0, "infraestructura"], [2, "aero"]];     // la 3 (urbano) es un polígono de toda España: no se usa
const ENP = "https://servais.enaire.es/insignias/rest/services/ENP";
const SERV_ENP = ["ENP_APP_Local_V4", "ZGUAS_Medioambiental_pruebas"];
const URL_INTERIOR = "https://www.interior.gob.es/opencms/es/servicios-al-ciudadano/comunicacion-operaciones-de-aeronaves-pilotadas-por-control-remoto-uas/";
const FRANJA = 2000;          // m a cada lado del track: zonas descargadas
const CERCA_M = 1000;         // zonas cercanas que se enseñan
const DELANTE_KM = 5;         // cambios por delante en la ruta
const PASO_M = 25;            // track remuestreado, como en escritorio
const LEJOS_M = 300;          // más lejos del track: el terreno es aproximado
const CACHE_RUTAS = "dragonfly-rutas", META = "dragonfly-rutas";
const COL = ["#c62828", "#ef6c00", "#f9a825", "#2e7d32"];
// imágenes del mapa que guarda VenB móvil (las mismas direcciones que su app.js: CAPAS)
const TESELAS = [{ url: "https://tms-mapa-raster.ign.es/1.0.0/mapa-raster/{z}/{x}/{y}.jpeg", tms: true },
                 { url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png", tms: false }];
const SEGURA = "caches" in window;
// rutas guardadas en VenB móvil (mismo dominio, /uploads/rutas/app/): solo se leen. Mismos nombres que su app.js:
// META «venb-en-ruta» (localStorage) y caché «venb-rutas-datos», con la clave r.datos o …/uploads/rutas/<id>/ruta.json
const VENB_META = "venb-en-ruta", VENB_DATOS = "venb-rutas-datos";
const VENB_RUTAS = new URL("../rutas/", location.href).href;

// ---------- utilidades
const coma = (v, d = 0) => (+v).toFixed(d).replace(".", ",");
const kmTxt = k => coma(k, k < 100 ? 1 : 0);
const fecha = s => s ? s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : "—";
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const masDias = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const hhmm = d => d.toTimeString().slice(0, 5);
function meta() { try { return JSON.parse(localStorage.getItem(META)) || { rutas: {} }; } catch (e) { return { rutas: {} }; } }
function guardarMeta(m) { localStorage.setItem(META, JSON.stringify(m)); }
const claveDatos = id => new URL("rutas/" + encodeURIComponent(id) + ".json", location.href).href;
function slug(t) { return String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "ruta"; }
function dist(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}
function interp(xs, ys, x) {
  let lo = 0, hi = xs.length - 1;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[hi]) return ys[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const f = (x - xs[lo]) / Math.max(xs[hi] - xs[lo], 1e-12);
  return ys[lo] + f * (ys[hi] - ys[lo]);
}
const conTiempo = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("sin respuesta (cobertura)")), ms))]);

// ---------- leer el archivo: GPX o .venb.json de VenB. Devuelve {nombre, pts [[lat, lon, km, ter]], venb, salida}
function leerGPX(texto, archivo) {
  const x = new DOMParser().parseFromString(texto, "application/xml");
  if (x.querySelector("parsererror")) throw new Error("no es un GPX válido");
  let nodos = [...x.getElementsByTagName("trkpt")];
  if (nodos.length < 2) nodos = [...x.getElementsByTagName("rtept")];
  if (nodos.length < 2) throw new Error("el GPX no tiene track");
  const lat = [], lon = [], ele = [];
  for (const n of nodos) {
    lat.push(+n.getAttribute("lat")); lon.push(+n.getAttribute("lon"));
    const e = n.getElementsByTagName("ele")[0];
    ele.push(e && e.textContent.trim() !== "" && isFinite(+e.textContent) ? +e.textContent : NaN);
  }
  const nombre = (x.querySelector("trk > name") || x.querySelector("metadata > name") || x.querySelector("rte > name") || {}).textContent
    || archivo.replace(/\.[^.]+$/, "");
  const d = [0];
  for (let i = 1; i < lat.length; i++) d.push(d[i - 1] + dist(lat[i - 1], lon[i - 1], lat[i], lon[i]));
  // altitudes que faltan: interpoladas entre las que hay (sin ninguna, sin terreno)
  const bien = ele.map((v, i) => isFinite(v) ? i : -1).filter(i => i >= 0);
  const eleOk = bien.length ? ele.map((v, i) => isFinite(v) ? v : interp(bien.map(j => d[j]), bien.map(j => ele[j]), d[i])) : null;
  return { nombre: nombre.trim(), pts: remuestrear(d, lat, lon, eleOk), venb: null, salida: null };
}
function remuestrear(d, lat, lon, ele) {      // cada PASO_M m, como rutas.remuestrear
  const total = d[d.length - 1], pts = [];
  for (let s = 0; s < total; s += PASO_M) pts.push(s);
  pts.push(total);
  return pts.map(s => [+interp(d, lat, s).toFixed(6), +interp(d, lon, s).toFixed(6), +(s / 1000).toFixed(4),
                       ele ? +interp(d, ele, s).toFixed(1) : null]);
}
function leerVenB(D) {
  if (!D || !Array.isArray(D.trazo) || D.trazo.length < 2 || !Array.isArray(D.track)) throw new Error("no es un archivo de ruta de VenB");
  const d = D.trazo.map(t => t[2] * 1000), kmT = D.track.map(t => t[3] * 1000), eleT = D.track.map(t => t[2]);
  const ele = d.map(x => interp(kmT, eleT, x));
  const conSalida = !D.ficha && (!D.horario || D.horario.salida !== false) && D.salida;
  // lo justo para calcular las horas de paso como VenB móvil (velocidad por pendiente, fatiga y paradas)
  const venb = { puntos: D.puntos.map(p => ({ km: p.km, km_tramo: p.km_tramo, pendiente: p.pendiente, parada: p.parada, control: p.control, nombre: p.nombre })),
                 velocidades: D.velocidades, parada_defecto: D.parada_defecto, total_km: D.total_km };
  return { nombre: D.nombre || "Ruta de VenB", pts: remuestrear(d, D.trazo.map(t => t[0]), D.trazo.map(t => t[1]), ele),
           venb, salida: conSalida ? D.salida : null };
}
function leerArchivo(texto, archivo) {
  const t = texto.trimStart();
  if (t.startsWith("{")) return leerVenB(JSON.parse(t));
  return leerGPX(texto, archivo);
}
// hora de paso por un km (como calcular() de VenB móvil): null sin hora de salida
function horasDePaso(R) {
  if (!R.venb || !R.salida || !R.venb.velocidades) return null;
  const V = R.venb.velocidades, P = R.venb.puntos, total = R.venb.total_km, n = P.length, t0 = new Date(R.salida);
  const velBase = p => { const t = V.tramos; for (let i = 0; i < t.length; i++) if (p < t[i][0] || (i === t.length - 1 && p <= t[i][0])) return t[i][1]; return V.resto; };
  const fatiga = f => 1 - Math.min(Math.floor(f / (V.fatiga_cada || 1) + 1e-6) * V.fatiga_pct, V.fatiga_max_pct) / 100;
  let ant = null;
  const res = P.map((p, i) => {
    const r = { km: p.km };
    if (!ant) r.llegada = r.salida = t0;
    else {
      const v = velBase(p.pendiente) * fatiga(p.km / total) * (V.factor || 1);
      r.llegada = new Date(ant.salida.getTime() + p.km_tramo / v * 3600e3);
      const par = p.parada === null ? ((p.control && i < n - 1) ? R.venb.parada_defecto : 0) : p.parada;
      r.salida = new Date(r.llegada.getTime() + (par || 0) * 60e3);
    }
    ant = r; return r;
  });
  return km => {
    let i = 1; while (i < res.length - 1 && res[i].km < km) i++;
    const a = res[i - 1], b = res[i], f = Math.max(0, Math.min(1, (km - a.km) / Math.max(b.km - a.km, 1e-9)));
    return new Date(a.salida.getTime() + f * (b.llegada - a.salida));
  };
}

// ---------- ENAIRE (con cobertura)
function trozos(pts) {       // el track cada ~250 m, en trozos de unos 50 km (la franja de FRANJA m cubre lo de en medio)
  const p = pts.filter((_, i) => i % 10 === 0).concat([pts[pts.length - 1]]).map(q => [q[1], q[0]]);
  const sal = [];
  for (let k = 0; k < p.length - 1; k += 199) sal.push(p.slice(k, k + 200));
  return sal.filter(t => t.length > 1);
}
async function consultar(url, paths) {
  const vistos = new Set(), sal = [];
  for (const trozo of paths) {
    const body = new URLSearchParams({ geometry: JSON.stringify({ paths: [trozo], spatialReference: { wkid: 4326 } }),
      geometryType: "esriGeometryPolyline", inSR: "4326", spatialRel: "esriSpatialRelIntersects", distance: String(FRANJA),
      units: "esriSRUnit_Meter", outFields: "*", returnGeometry: "true", outSR: "4326", geometryPrecision: "6", f: "geojson" });
    const r = await conTiempo(fetch(url + "/query", { method: "POST", body }), 120000);
    if (!r.ok) throw new Error(`ENAIRE ha respondido con un error (${r.status})`);
    const j = await r.json();
    if (j.error) throw new Error("ENAIRE: " + (j.error.message || "error"));
    for (const f of j.features || []) {
      if (!f.geometry) continue;
      const k = JSON.stringify(f.properties || {}).slice(0, 2000) + f.id;
      if (vistos.has(k)) continue;
      vistos.add(k); sal.push({ props: f.properties || {}, geom: f.geometry });
    }
  }
  return sal;
}
function natural(z, capa) {     // como zonas.espacios_naturales
  const p = z.props, t = DFMotor.texto(p.REMARKS_TXT_ART || p.message || "");
  const m = t.match(/(?:espacio natural|ZEPA|zona de especial protección de aves[^<\n]*?)\s*([^.\n]+?)\.\s*Datos/);
  let nombre = (m ? m[1].replace(/^[\s\-–]+|[\s\-–]+$/g, "") : "") || p.NAME_TXT || p.name || capa;
  nombre = nombre.replace(/^(ZEPA|ENP)\b\s*[-–]?\s*/, "").trim();
  const enlace = String(p.CONTACT || "").match(/href="([^"]+)"/);
  return { nombre, tipo: t.includes("ZEPA") || /aves/i.test(capa) ? "ZEPA" : "Espacio natural", texto: t,
           contacto: DFMotor.texto(p.CONTACT || "") || null, enlace: enlace ? enlace[1] : null, geom: z.geom };
}
async function descargarZonas(pts, progreso) {
  const paths = trozos(pts), uas = [], nat = [], fallos = [];
  let n = 0;
  for (const [capa, nombre] of CAPAS_UAS) {
    progreso(`ENAIRE: zonas de dron (${nombre})`, n++ / 6);
    (await consultar(`${UAS}/${capa}`, paths)).forEach(z => uas.push({ props: z.props, geom: z.geom, capa: nombre }));
  }
  for (const s of SERV_ENP) {
    let capas = [];
    try { capas = (await (await conTiempo(fetch(`${ENP}/${s}/MapServer?f=json`), 60000)).json()).layers || []; }
    catch (e) { fallos.push(s); continue; }
    for (const c of capas) {
      progreso(`ENAIRE: ${c.name}`, Math.min(0.95, n++ / 6));
      try { (await consultar(`${ENP}/${s}/MapServer/${c.id}`, paths)).forEach(z => nat.push(natural(z, c.name))); }
      catch (e) { fallos.push(c.name); }
    }
  }
  return { uas, nat, fallos, consultado: new Date().toISOString() };
}

// ---------- lista de rutas
async function pintarLista() {
  const m = meta(), ids = Object.keys(m.rutas).sort((a, b) => (m.rutas[b].guardada || 0) - (m.rutas[a].guardada || 0));
  const el = $("lista");
  if (!SEGURA) {
    $("aviso-lista").hidden = false;
    $("aviso-lista").textContent = "Este navegador no deja guardar datos aquí: abre la aplicación desde https://www.vivirenbici.es/uploads/dragonfly/";
  }
  pintarVenB(m);
  if (!ids.length) { el.innerHTML = '<p class="vacio">Todavía no hay rutas guardadas.</p>'; return; }
  el.innerHTML = ids.map(id => {
    const r = m.rutas[id], viejas = r.consultado && (Date.now() - new Date(r.consultado)) > 7 * 864e5;
    return `<div class="ruta"><h3>${esc(r.nombre)}</h3>
      <div class="estado">${kmTxt(r.km)} km · vuelo el ${fecha(r.fecha)} · zonas del ${fecha((r.consultado || "").slice(0, 10))}${viejas ? " (antiguas: actualízalas con cobertura)" : ""}${r.fallos ? ` · <span style="color:#b71c1c">sin ${r.fallos} capa(s)</span>` : ""}</div>
      <div class="botones"><button type="button" class="boton principal" data-abrir="${esc(id)}">Abrir</button>
        <button type="button" class="boton peligro" data-borrar="${esc(id)}">Borrar</button></div></div>`;
  }).join("");
  el.querySelectorAll("[data-abrir]").forEach(b => b.onclick = () => abrirRuta(b.dataset.abrir));
  el.querySelectorAll("[data-borrar]").forEach(b => b.onclick = () => borrarRuta(b.dataset.borrar));
}
async function borrarRuta(id) {
  const m = meta();
  if (!confirm(`¿Borrar «${m.rutas[id] ? m.rutas[id].nombre : id}» del móvil?`)) return;
  try { await (await caches.open(CACHE_RUTAS)).delete(claveDatos(id)); } catch (e) {}
  delete m.rutas[id]; guardarMeta(m); pintarLista();
}

// ---------- rutas de VenB móvil (solo lectura)
const aLocal = d => { const z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
function rutasVenB() {
  let m;
  try { m = JSON.parse(localStorage.getItem(VENB_META)) || {}; } catch (e) { return []; }
  const rs = m.rutas || {};
  return Object.entries(rs).map(([id, r]) => {
    const t = r.salida ? new Date(r.salida) : null;
    return { id, nombre: r.nombre || id, km: r.km, guardada: r.guardada || 0, salida: t && !isNaN(t) ? aLocal(t) : null,
             clave: r.datos || VENB_RUTAS + encodeURIComponent(id) + "/ruta.json" };
  }).sort((a, b) => b.guardada - a.guardada);
}
function pintarVenB(m) {
  const rs = SEGURA ? rutasVenB() : [], caja = $("venb");
  caja.hidden = !rs.length;
  if (!rs.length) return;
  const ya = new Set(Object.values(m.rutas).map(r => r.venb).filter(Boolean));
  $("lista-venb").innerHTML = rs.map((r, i) => `<div class="ruta venb"><h3>${esc(r.nombre)}</h3>
    <div class="estado">${r.km ? kmTxt(r.km) + " km" : ""}${r.salida ? ` · salida ${fecha(r.salida.slice(0, 10))} ${r.salida.slice(11, 16)}` : ""}${ya.has(r.id) ? " · ya está en DragonFly" : ""}</div>
    <div class="botones"><button type="button" class="boton${ya.has(r.id) ? "" : " principal"}" data-venb="${i}">${ya.has(r.id) ? "Añadir otra vez" : "Añadir"}</button></div></div>`).join("");
  $("lista-venb").querySelectorAll("[data-venb]").forEach(b => b.onclick = () => desdeVenB(rs[+b.dataset.venb]));
}
async function desdeVenB(x) {
  let r = null;
  try { r = await caches.match(x.clave, { cacheName: VENB_DATOS }); } catch (e) {}     // match no crea la caché: nada se escribe
  if (!r) { alert(`Los datos de «${x.nombre}» ya no están en VenB móvil. Ábrela allí o añade su archivo.`); return; }
  try { nueva = leerVenB(await r.json()); }
  catch (e) { alert(`«${x.nombre}» no se puede leer: ${e.message}.`); return; }
  if (x.salida) nueva.salida = x.salida;          // la salida que pusiste en VenB móvil
  nueva.venb_id = x.id;
  abrirDialogo();
}

// ---------- añadir una ruta
let nueva = null;
$("archivo").onchange = async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try { nueva = leerArchivo(await f.text(), f.name); }
  catch (err) { alert(`«${f.name}» no se puede abrir: ${err.message}. Elige un GPX o el archivo .venb.json de VenB.`); return; }
  abrirDialogo();
};
function abrirDialogo() {
  const km = nueva.pts[nueva.pts.length - 1][2];
  $("nueva-info").textContent = `${kmTxt(km)} km` + (nueva.pts[0][3] == null ? " · el archivo no trae altitudes: las zonas con techo sobre el nivel del mar no se podrán calcular" : "")
    + (nueva.salida ? ` · salida prevista ${fecha(nueva.salida.slice(0, 10))} ${nueva.salida.slice(11, 16)}` : "");
  $("nueva-nombre").value = nueva.nombre;
  $("nueva-fecha").value = nueva.salida ? nueva.salida.slice(0, 10) : masDias(hoyISO(), 1);
  $("nueva-estado").textContent = navigator.onLine ? "" : "Sin conexión: hace falta cobertura para descargar las zonas.";
  $("nueva-barra").hidden = true; $("nueva-guardar").disabled = false;
  $("dlg-nueva").showModal();
}
$("nueva-cancelar").onclick = () => { nueva = null; $("dlg-nueva").close(); };
$("nueva-guardar").onclick = async () => {
  if (!nueva) return;
  const nombre = $("nueva-nombre").value.trim() || nueva.nombre, f = $("nueva-fecha").value || null;
  const id = slug(nombre) + "-" + Date.now().toString(36);
  const ok = await guardarRuta(id, Object.assign(nueva, { nombre, fecha: f }), $("nueva-estado"), $("nueva-barra"), $("nueva-guardar"));
  if (!ok) return;
  $("dlg-nueva").close(); nueva = null;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await pintarLista(); abrirRuta(id);
};
async function guardarRuta(id, R, estado, barra, boton) {
  boton.disabled = true; barra.hidden = false; barra.value = 0;
  try {
    const z = await descargarZonas(R.pts, (txt, f) => { estado.textContent = txt + "…"; barra.value = f * 100; });
    const datos = { version: 1, nombre: R.nombre, pts: R.pts, venb: R.venb, salida: R.salida, uas: z.uas, nat: z.nat, consultado: z.consultado, fallos: z.fallos };
    await (await caches.open(CACHE_RUTAS)).put(claveDatos(id), new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } }));
    const m = meta();
    m.rutas[id] = { nombre: R.nombre, km: R.pts[R.pts.length - 1][2], fecha: R.fecha, consultado: z.consultado,
                    fallos: z.fallos.length, guardada: (m.rutas[id] && m.rutas[id].guardada) || Date.now(),
                    venb: R.venb_id || (m.rutas[id] && m.rutas[id].venb) || null };
    guardarMeta(m);
    barra.value = 100;
    estado.textContent = `Guardada: ${z.uas.length} zonas de dron y ${z.nat.length} espacios naturales.` + (z.fallos.length ? ` No se han podido descargar: ${z.fallos.join(", ")}.` : "");
    return true;
  } catch (e) {
    estado.textContent = `No se han podido descargar las zonas (${e.message}). Comprueba la cobertura e inténtalo de nuevo.`;
    boton.disabled = false;
    return false;
  }
}

// ---------- fondo: las imágenes que VenB móvil guardó (nunca se descargan aquí). Si falta el nivel pedido, se amplía
// uno guardado de menos detalle (hasta 4 niveles).
async function buscarTesela(z, x, y) {
  for (let d = 0; d <= 4 && z - d >= 0; d++) {
    const zz = z - d, xx = x >> d, yy = y >> d;
    for (const t of TESELAS) {
      const u = t.url.replace("{z}", zz).replace("{x}", xx).replace("{y}", t.tms ? (2 ** zz - 1 - yy) : yy);
      try {
        const r = await caches.match(u);
        if (r) return { url: URL.createObjectURL(await r.blob()), d, ox: x - (xx << d), oy: y - (yy << d) };
      } catch (e) { return null; }
    }
  }
  return null;
}
const Fondo = L.GridLayer.extend({
  createTile(c, hecho) {
    const el = document.createElement("div");
    el.className = "tesela"; el.dataset.ok = "0";
    if (!SEGURA) { setTimeout(() => hecho(null, el), 0); return el; }
    buscarTesela(c.z, c.x, c.y).then(t => {
      if (t) {
        const img = new Image(), s = 256 * 2 ** t.d;
        img.src = t.url; img.width = s; img.height = s; img.alt = "";
        img.style.left = -t.ox * 256 + "px"; img.style.top = -t.oy * 256 + "px";
        el.appendChild(img); el.dataset.ok = "1";
      }
      hecho(null, el);
    });
    return el;
  },
});
function revisarFondo() {
  const ts = [...document.querySelectorAll("#mapa .tesela")];
  $("aviso-mapa").hidden = ts.length > 0 && ts.some(t => t.dataset.ok === "1");
}

// ---------- una ruta
let mapa = null, fondo = null, capaZonas = null, capaTrack = null, marca = null, Rt = null, Z = null, RES = null, rutaId = null, paso = null;
async function abrirRuta(id, apilar = true) {
  let r = null;
  try { r = await (await caches.open(CACHE_RUTAS)).match(claveDatos(id)); } catch (e) {}
  if (!r) { alert("Los datos de esta ruta ya no están en el móvil (el navegador los ha borrado). Vuelve a añadirla."); const m = meta(); delete m.rutas[id]; guardarMeta(m); pintarLista(); return; }
  Rt = await r.json(); rutaId = id;
  const rm = meta().rutas[id] || {};
  Rt.fecha = rm.fecha || null;
  Z = DFMotor.preparar_zonas(Rt.uas, Rt.nat);
  paso = horasDePaso(Rt);
  $("pantalla-lista").hidden = true; $("pantalla-ruta").hidden = false; document.body.classList.add("en-ruta");
  if (apilar) history.pushState({ ruta: id }, "", "#" + encodeURIComponent(id));
  $("ruta-nombre").textContent = Rt.nombre;
  $("ruta-fecha").value = Rt.fecha || "";
  $("resultado").hidden = true;
  if (!mapa) {
    mapa = L.map("mapa", { zoomSnap: 0.25, maxZoom: 18 });
    fondo = new Fondo({ maxZoom: 18, attribution: "Mapa: el guardado por VenB móvil (© IGN, OpenTopoMap)" }).addTo(mapa);
    fondo.on("load", revisarFondo);
    fondo.on("tileunload", e => { const i = e.tile.querySelector("img"); if (i) URL.revokeObjectURL(i.src); });
    capaZonas = L.layerGroup().addTo(mapa); capaTrack = L.layerGroup().addTo(mapa);
    mapa.on("click", e => seleccionar(e.latlng.lat, e.latlng.lng, "mapa"));
  }
  const caja = L.latLngBounds(Rt.pts.map(p => [p[0], p[1]]));
  mapa.fitBounds(caja, { padding: [20, 20] });           // vista ya, antes de dibujar o de un «Estoy aquí» inmediato
  dibujar();
  setTimeout(() => { mapa.invalidateSize(); mapa.fitBounds(caja, { padding: [20, 20] }); }, 50);
}
function datosRuta() {
  const km = Rt.pts[Rt.pts.length - 1][2], c = [0, 0, 0, 0];
  RES.forEach(r => c[r.cat]++);
  const k = i => kmTxt(c[i] * PASO_M / 1000);
  $("ruta-datos").innerHTML = `${kmTxt(km)} km · <span class="marca" style="background:${COL[0]}">no ${k(0)}</span> `
    + `<span class="marca" style="background:${COL[1]}">&lt;60 ${k(1)}</span> <span class="marca" style="background:${COL[2]};color:#222">&lt;120 ${k(2)}</span> `
    + `<span class="marca" style="background:${COL[3]}">120 ${k(3)}</span>`;
}
function dibujar() {
  RES = DFMotor.ruta(Z, Rt.pts, Rt.fecha);
  datosRuta();
  capaZonas.clearLayers(); capaTrack.clearLayers();
  for (const n of Z.naturales)
    L.geoJSON(n.geom, { interactive: false, style: { color: "#2e7d32", weight: 1, dashArray: "5 4", fillColor: "#2e7d32", fillOpacity: .06 } }).addTo(capaZonas);
  for (const z of Z.zonas) {
    if (!DFMotor.vigente(z.props, Rt.fecha)) continue;
    const c = z.regla.clase;
    if (c === "coordinar") L.geoJSON({ type: "Feature", geometry: geomDe(z), properties: {} },
      { interactive: false, style: { color: "#c62828", weight: 1, fillColor: "#c62828", fillOpacity: .12 } }).addTo(capaZonas);
    else if (c === "amsl") L.geoJSON({ type: "Feature", geometry: geomDe(z), properties: {} },
      { interactive: false, style: { color: "#ef6c00", weight: 1.5, dashArray: "6 4", fill: false } }).addTo(capaZonas);
  }
  // track: borde blanco y color según el techo, por tramos del mismo color
  const P = Rt.pts;
  L.polyline(P.map(p => [p[0], p[1]]), { color: "#fff", weight: 8, opacity: .9, interactive: false }).addTo(capaTrack);
  let ini = 0;
  for (let i = 1; i <= P.length; i++) {
    if (i === P.length || RES[i].cat !== RES[ini].cat) {
      L.polyline(P.slice(ini, Math.min(i + 1, P.length)).map(p => [p[0], p[1]]), { color: COL[RES[ini].cat], weight: 5, interactive: false }).addTo(capaTrack);
      ini = i;
    }
  }
  L.circleMarker([P[0][0], P[0][1]], { radius: 6, color: "#fff", weight: 2, fillColor: "#111", fillOpacity: 1, interactive: false })
    .bindTooltip("Salida", { permanent: true, direction: "right", offset: [8, 0] }).addTo(capaTrack);
  if (marca && marca.sel) seleccionar(marca.sel.lat, marca.sel.lon, marca.sel.origen, marca.sel.prec, true);
}
const geomDe = z => Rt.uas[z.i].geom;

// punto del track más cercano: índice y distancia (m)
function masCercano(lat, lon) {
  const k = Math.cos(lat * Math.PI / 180) * 111320, kl = 110540;
  let mejor = 0, dmin = Infinity;
  Rt.pts.forEach((p, i) => { const d = ((p[0] - lat) * kl) ** 2 + ((p[1] - lon) * k) ** 2; if (d < dmin) { dmin = d; mejor = i; } });
  return { i: mejor, d: Math.sqrt(dmin) };
}

function seleccionar(lat, lon, origen, prec, quieto) {
  if (!Rt) return;
  if (marca) mapa.removeLayer(marca);
  marca = L.marker([lat, lon], { icon: L.divIcon({ className: origen === "gps" ? "yo" : "elegido", iconSize: [20, 20] }), interactive: false, zIndexOffset: 2000 }).addTo(mapa);
  marca.sel = { lat, lon, origen, prec };
  if (!quieto && origen === "gps") mapa.setView([lat, lon], Math.max(mapa.getZoom() || 0, 14));
  const c = masCercano(lat, lon), p = Rt.pts[c.i], ter = p[3];
  const res = DFMotor.enPunto(Z, lon, lat, ter, Rt.fecha);
  const cerca = DFMotor.cerca(Z, lon, lat, CERCA_M, Rt.fecha);
  pintarResultado(res, cerca, c, p, origen, prec);
}

function veredicto(res) {
  const cat = DFMotor.categoria(res.techo), z = res.limita;
  let titulo, sub;
  if (cat === 0 && z && z.regla.clase === "amsl") {
    titulo = "🚫 No puedes volar aquí";
    sub = `Prohibido de hecho: el techo de «${esc(z.nombre)}» (${coma(z.regla.techo)} m sobre el nivel del mar) queda por debajo del terreno.`;
  } else if (cat === 0) {
    titulo = "🚫 No puedes volar sin coordinación o permiso";
    sub = z ? `Zona «${esc(z.nombre)}»: ${esc(z.regla.desc)}` : "";
  } else if (res.techo < DFMotor.TECHO_ABIERTA) {
    titulo = `✅ Puedes volar hasta ${coma(res.techo)} m sobre el suelo`;
    sub = z ? `Lo limita «${esc(z.nombre)}». Más alto, solo con coordinación.` : "";
  } else {
    titulo = "✅ Puedes volar hasta 120 m sobre el suelo";
    sub = "Categoría abierta: ninguna zona aeronáutica lo limita aquí.";
  }
  return `<div class="veredicto c${cat}"><b>${titulo}</b>${sub ? `<span>${sub}</span>` : ""}</div>`;
}
function contacto(z) {
  const partes = [];
  if (z.email) partes.push(`<a href="mailto:${esc(z.email)}">${esc(z.email)}</a>`);
  if (z.telefono) partes.push(esc(z.telefono));
  if (z.web) partes.push(`<a href="${esc(z.web)}" target="_blank" rel="noopener">web</a>`);
  return partes.length ? `<div class="contacto">Para volar más alto o coordinar: ${partes.join(" · ")}</div>` : "";
}
function lineaZona(a, ter) {
  const z = a.z, r = z.regla;
  let s = `<li><b>${esc(z.nombre)}</b>${z.temporal ? " (temporal)" : ""}: ${esc(r.desc)}`;
  if (r.clase === "amsl" && ter != null) {
    const m = r.techo - ter;
    s += ` Terreno ~${coma(ter)} m → ${m > 0 ? `margen <b>${coma(Math.min(m, 120))} m</b> sobre el suelo` : "<b>sin margen: prohibido de hecho</b>"}.`;
  }
  if (r.dias) s += ` Coordinación con ${r.dias} días hábiles de antelación.`;
  return s + contacto(z) + "</li>";
}
function porDelante(i0) {
  const P = Rt.pts, k0 = P[i0][2], sal = [];
  // misma situación = misma categoría, misma zona (por nombre: una zona puede venir en varios polígonos) y mismos avisos
  const clave = r => r.cat + "|" + (r.neg ? "n" : "") + "|" + (r.limita ? r.limita.nombre : "") + "|" + r.letras;
  let ant = RES[i0];
  for (let i = i0 + 1; i < P.length && P[i][2] - k0 <= DELANTE_KM; i++) {
    const r = RES[i];
    if (clave(r) !== clave(ant)) {
      const t = r.techo <= 0 ? (r.neg ? "prohibido de hecho" : "prohibido sin coordinar") : `techo ${coma(r.techo)} m`;
      const quien = r.limita ? ` · ${esc(r.limita.nombre)}` : r.cat === 3 ? " · categoría abierta" : "";
      const av = [r.letras.includes("N") && !ant.letras.includes("N") ? "entra en espacio natural" : "",
                  !r.letras.includes("N") && ant.letras.includes("N") ? "sale del espacio natural" : "",
                  r.letras.includes("F") && !ant.letras.includes("F") ? "vuelo fotográfico restringido" : "",
                  r.letras.includes("A") && !ant.letras.includes("A") ? "aeromodelismo" : ""].filter(Boolean).join(", ");
      sal.push(`<li><span class="marca" style="background:${COL[r.cat]}${r.cat === 2 ? ";color:#222" : ""}">km ${kmTxt(P[i][2])}</span> `
        + `(+${coma(P[i][2] - k0, 1)} km): ${t}${quien}${av ? ` · ${av}` : ""}</li>`);
      ant = r;
      if (sal.length >= 8) break;
    }
  }
  return sal.length ? `<ul>${sal.join("")}</ul>` : `<p class="dato">Sin cambios en los próximos ${DELANTE_KM} km.</p>`;
}
function pintarResultado(res, cerca, c, p, origen, prec) {
  const ter = p[3];
  let s = veredicto(res);
  const lejos = c.d > LEJOS_M;
  s += `<p class="dato">${origen === "gps" ? "📍 Tu posición" : "Punto elegido en el mapa"}${prec ? ` (±${coma(prec)} m)` : ""} · `
    + (lejos ? `a <b>${c.d < 1000 ? coma(c.d) + " m" : kmTxt(c.d / 1000) + " km"}</b> del track (más cerca: km ${kmTxt(p[2])})` : `km <b>${kmTxt(p[2])}</b> de la ruta`)
    + (ter != null ? ` · terreno ~${coma(ter)} m` : "") + (paso ? ` · paso previsto ${hhmm(paso(p[2]))} h` : "") + "</p>";
  if (lejos) s += `<p class="aviso">Lejos del track: la altitud del terreno es la del punto más cercano de la ruta${c.d > FRANJA ? ", y las zonas solo se descargaron hasta 2 km del track: puede haber otras que no aparecen" : ""}.</p>`;
  if (res.sinTerreno) s += `<p class="aviso">La ruta no tiene altitudes: las zonas con techo sobre el nivel del mar no se han podido calcular.</p>`;
  // una zona puede venir en varios polígonos (ADIF): una línea por nombre y regla
  const unica = (xs, k) => xs.filter((x, i) => xs.findIndex(y => k(y) === k(x)) === i);
  const lim = unica(res.aqui.filter(a => ["coordinar", "agl", "amsl"].includes(a.z.regla.clase)), a => a.z.nombre + "|" + a.z.regla.desc);
  res.avisos.foto = unica(res.avisos.foto, z => z.nombre); res.avisos.aeromodelismo = unica(res.avisos.aeromodelismo, z => z.nombre);
  cerca = unica(cerca, x => (x.natural ? "n|" : "z|") + x.z.nombre);       // ya van de la más cercana a la más lejana
  if (lim.length) s += `<h4>Zonas en este punto</h4><ul>${lim.map(a => lineaZona(a, ter)).join("")}</ul>`;
  const av = [];
  res.avisos.naturales.forEach(n => av.push(`<li><b>${esc(n.tipo)} «${esc(n.nombre)}»</b>: no prohíbe el vuelo según la normativa aeronáutica, pero puede haber normativa medioambiental (época de cría, plan de gestión).${n.contacto ? `<div class="contacto">Gestor: ${n.enlace ? `<a href="${esc(n.enlace)}" target="_blank" rel="noopener">${esc(n.contacto)}</a>` : esc(n.contacto)}</div>` : ""}</li>`));
  res.avisos.foto.forEach(z => av.push(`<li><b>${esc(z.nombre)}</b>: ${esc(z.regla.desc)} <span class="contacto">cecaf@ea.mde.es</span></li>`));
  res.avisos.aeromodelismo.forEach(z => av.push(`<li><b>${esc(z.nombre)}</b>: ${esc(z.regla.desc)}${contacto(z)}</li>`));
  const lim5 = Rt.fecha ? masDias(Rt.fecha, -5) : null, vencido = lim5 && hoyISO() > lim5;
  av.push(`<li><b>Zonas urbanas: no se comprueban.</b> Si vuelas sobre o junto a un núcleo urbano, un parque o una zona industrial, comunícalo al <a href="${URL_INTERIOR}" target="_blank" rel="noopener">Ministerio del Interior</a> con 5 días naturales de antelación${lim5 ? ` (último día: ${fecha(lim5)}${vencido ? ", <b>plazo vencido: no vueles sobre zona urbana</b>" : ""})` : ""}.</li>`);
  s += `<h4>Avisos</h4><ul>${av.join("")}</ul>`;
  if (cerca.length) s += `<h4>A menos de ${coma(CERCA_M / 1000)} km</h4><ul>${cerca.slice(0, 8).map(x => `<li>${x.natural ? `${esc(x.z.tipo)} «${esc(x.z.nombre)}»` : `<b>${esc(x.z.nombre)}</b>`} a ${coma(x.d)} m${x.natural ? "" : `: ${esc(x.z.regla.desc)}`}</li>`).join("")}</ul>`;
  s += `<h4>Por delante en la ruta</h4>${porDelante(c.i)}`;
  const cons = (Rt.consultado || "").slice(0, 10);
  s += `<p class="legal">Zonas de ENAIRE descargadas el ${fecha(cons)}${Rt.fallos && Rt.fallos.length ? ` (faltan: ${esc(Rt.fallos.join(", "))})` : ""}; vuelo el ${fecha(Rt.fecha)}. Información orientativa: la víspera, consulta <a href="https://drones.enaire.es/" target="_blank" rel="noopener">ENAIRE Drones</a> (NOTAM y zonas temporales).</p>`;
  $("resultado-cuerpo").innerHTML = s;
  $("resultado").hidden = false; $("resultado").scrollTop = 0;
}

$("cerrar-resultado").onclick = () => { $("resultado").hidden = true; };
$("estoy-aqui").onclick = () => {
  if (!navigator.geolocation) { alert("Este navegador no da la ubicación."); return; }
  const b = $("estoy-aqui"); b.disabled = true; b.lastChild.textContent = " Buscando…";
  navigator.geolocation.getCurrentPosition(pos => {
    b.disabled = false; b.lastChild.textContent = " Estoy aquí";
    seleccionar(pos.coords.latitude, pos.coords.longitude, "gps", pos.coords.accuracy);
  }, err => {
    b.disabled = false; b.lastChild.textContent = " Estoy aquí";
    alert(err.code === 1 ? "Sin permiso para la ubicación: actívalo en los ajustes del navegador para esta web (o toca un sitio del mapa)."
      : "No se ha podido saber dónde estás. Prueba al aire libre o toca un sitio del mapa.");
  }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 30000 });
};
$("ruta-fecha").onchange = e => {
  Rt.fecha = e.target.value || null;
  const m = meta(); if (m.rutas[rutaId]) { m.rutas[rutaId].fecha = Rt.fecha; guardarMeta(m); }
  dibujar();
};
$("actualizar").onclick = async () => {
  if (!navigator.onLine) { alert("Sin conexión: para actualizar las zonas hace falta cobertura."); return; }
  if (!confirm("¿Volver a descargar las zonas de ENAIRE de esta ruta?")) return;
  const b = $("actualizar"), est = { set textContent(t) { b.textContent = t.length > 14 ? "…" : t; } };
  const ok = await guardarRuta(rutaId, Object.assign({}, Rt, { fecha: Rt.fecha }), est, { hidden: true, value: 0 }, b);
  b.textContent = "↻ Zonas"; b.disabled = false;
  if (ok) abrirRuta(rutaId, false); else alert("No se han podido descargar las zonas. Comprueba la cobertura.");
};
function cerrarRuta() {
  $("pantalla-ruta").hidden = true; $("pantalla-lista").hidden = false; document.body.classList.remove("en-ruta");
  Rt = null; if (marca) { mapa.removeLayer(marca); marca = null; }
  pintarLista();
}
$("volver").onclick = () => { if (history.state && history.state.ruta) history.back(); else cerrarRuta(); };
window.addEventListener("popstate", e => {
  if (e.state && e.state.ruta) abrirRuta(e.state.ruta, false); else if (Rt) cerrarRuta();
});

// ---------- arranque
$("version").textContent = VERSION_APP.startsWith("__") ? "" : VERSION_APP;
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
pintarLista().then(() => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id && meta().rutas[id]) { history.replaceState(null, "", location.pathname); abrirRuta(id); }
});
