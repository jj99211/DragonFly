// DragonFly móvil: restricciones para volar el dron en una ruta, también sin cobertura.
// Con cobertura descarga de ENAIRE las zonas UAS y los espacios naturales a menos de FRANJA m del track y los guarda en el
// móvil; después calcula todo aquí (motor.js, las mismas reglas que DragonFly de escritorio): en tu posición, en cualquier
// sitio que toques del mapa y a lo largo de la ruta. No comprueba las zonas urbanas: solo avisa.
// Mapa de fondo: se leen (sin escribir nunca) las imágenes que VenB móvil guardó en este mismo dominio (cachés
// «venb-teselas-<ruta>») y las que guarda DragonFly. Con cobertura, el detalle que falta se ve de internet, sin guardarlo.
// DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0.
"use strict";
const $ = id => document.getElementById(id);
const esc = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const UAS = "https://servais.enaire.es/insignia/rest/services/NSF_SRV/SRV_UAS_ZG_V1/MapServer";
const CAPAS_UAS = [[0, "infraestructura"], [2, "aero"]];     // la 3 (urbano) es un polígono de toda España: no se usa
const ENP = "https://servais.enaire.es/insignias/rest/services/ENP";
const SERV_ENP = ["ENP_APP_Local_V4", "ZGUAS_Medioambiental_pruebas"];
const SECTORES = "https://servais.enaire.es/insignias/rest/services/INSIGNIA_AIRAC/Aero_APP_AIRAC_Airspace_V_5/MapServer/32";   // sectores de TMA y CTA
const URL_INTERIOR = "https://www.interior.gob.es/opencms/es/servicios-al-ciudadano/comunicacion-operaciones-de-aeronaves-pilotadas-por-control-remoto-uas/";
const FRANJA = 2000;          // m a cada lado del track: zonas descargadas
const CERCA_M = 1000;         // zonas cercanas que se enseñan
const DELANTE_KM = 5;         // cambios por delante en la ruta
const PASO_M = 25;            // track remuestreado, como en escritorio
const MAX_GRUPOS_MDT = 400;   // peticiones de terreno al añadir una ruta (unos 800 km de track)
const LEJOS_M = 300;          // más lejos del track: el terreno es aproximado
const CACHE_RUTAS = "dragonfly-rutas", META = "dragonfly-rutas";
const COL = ["#c62828", "#ef6c00", "#f9a825", "#2e7d32"];
// imágenes del mapa que guarda VenB móvil (las mismas direcciones que su app.js: CAPAS)
const TESELAS = [{ url: "https://tms-mapa-raster.ign.es/1.0.0/mapa-raster/{z}/{x}/{y}.jpeg", tms: true },
                 { url: "https://a.tile.opentopomap.org/{z}/{x}/{y}.png", tms: false }];
// «Volar aquí» (sin ruta): mapa básico IGN Base que DragonFly descarga y guarda en su propia caché
const IGN_BASE = { url: "https://tms-ign-base.idee.es/1.0.0/IGNBaseTodo/{z}/{x}/{y}.jpeg", tms: true };
TESELAS.push(IGN_BASE);
const urlTesela = (t, z, x, y) => t.url.replace("{z}", z).replace("{x}", x).replace("{y}", t.tms ? (2 ** z - 1 - y) : y);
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
  return sal.filter(t => t.length > 1).map(t => ({ tipo: "esriGeometryPolyline", g: { paths: [t], spatialReference: { wkid: 4326 } } }));
}
async function consultar(url, geoms, distancia = FRANJA) {
  const vistos = new Set(), sal = [];
  for (const x of geoms) {
    const body = new URLSearchParams({ geometry: JSON.stringify(x.g),
      geometryType: x.tipo, inSR: "4326", spatialRel: "esriSpatialRelIntersects", distance: String(distancia),
      units: "esriSRUnit_Meter", outFields: "*", returnGeometry: "true", outSR: "4326", geometryPrecision: "6", f: "geojson" });
    const r = await conTiempo(fetch(url + "/query", { method: "POST", body }), 120000);
    if (!r.ok) throw new Error(`ENAIRE ha respondido con un error (${r.status})`);
    const j = await r.json();
    if (j.error) throw new Error("ENAIRE: " + (j.error.message || "error"));
    for (const f of j.features || []) {
      if (!f.geometry) continue;
      const k = JSON.stringify(f.properties || {}).slice(0, 2000) + f.id;
      if (vistos.has(k)) continue;
      vistos.add(k); sal.push({ props: f.properties || {}, geom: f.geometry, k });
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
async function descargarZonas(pts, progreso, alrededor) {     // alrededor: {lat, lon, r} en vez de una ruta
  const paths = alrededor ? [{ tipo: "esriGeometryPoint", g: { x: alrededor.lon, y: alrededor.lat, spatialReference: { wkid: 4326 } } }] : trozos(pts);
  const d = alrededor ? alrededor.r : FRANJA, uas = [], nat = [], fallos = [];
  let n = 0;
  for (const [capa, nombre] of CAPAS_UAS) {
    progreso(`ENAIRE: zonas de dron (${nombre})`, n++ / 6);
    (await consultar(`${UAS}/${capa}`, paths, d)).forEach(z => uas.push({ props: z.props, geom: z.geom, capa: nombre, k: z.k }));
  }
  for (const s of SERV_ENP) {
    let capas = [];
    try { capas = (await (await conTiempo(fetch(`${ENP}/${s}/MapServer?f=json`), 60000)).json()).layers || []; }
    catch (e) { fallos.push(s); continue; }
    for (const c of capas) {
      progreso(`ENAIRE: ${c.name}`, Math.min(0.95, n++ / 6));
      try { (await consultar(`${ENP}/${s}/MapServer/${c.id}`, paths, d)).forEach(z => nat.push(Object.assign(natural(z, c.name), { k: z.k }))); }
      catch (e) { fallos.push(c.name); }
    }
  }
  const sect = await sectoresYReferencias(uas, paths, d, fallos, progreso);
  return { uas, nat, sect, fallos, consultado: new Date().toISOString() };
}
// sectores de los TMA (su límite inferior real) y altitud estimada de los aeródromos que ENAIRE publica sin ella
// (la del terreno en el centro de la zona, como zonas.estimar_referencias). Devuelve los sectores, o null si fallan.
async function sectoresYReferencias(uas, paths, d, fallos, progreso) {
  progreso("ENAIRE: sectores de TMA", 0.96);
  let sect = null;
  try {
    sect = (await consultar(SECTORES, paths, d)).map(z => { const s = DFMotor.sector(z.props); return s && Object.assign(s, { geom: z.geom }); }).filter(Boolean);
  } catch (e) { fallos.push("sectores de TMA"); }
  progreso("Altitud de los aeródromos (IGN)", 0.98);
  await enParalelo(uas.filter(z => DFMotor.sinReferencia(z.props) && z.props._ref_est == null), async z => {
    const c = DFMotor.centro(z.geom), v = c && await terrenoExacto(c[1], c[0]);
    if (v != null) z.props._ref_est = Math.round(v);
  });
  return sect;
}
async function enParalelo(xs, f, n = 4) {
  let i = 0;
  const una = async () => { while (i < xs.length) await f(xs[i++]); };
  await Promise.all(Array.from({ length: n }, una));
}
// Altitud real del terreno (MDT05 del IGN) en los puntos del track donde el techo depende de ella: zonas de aeródromo y
// sectores de TMA con límite sobre el nivel del mar. La altitud de un GPX grabado puede fallar decenas de metros.
// Los .venb.json ya la traen del MDT05. Devuelve cuántos puntos se han corregido.
async function afinarTerreno(R, z, progreso) {
  if (R.venb && R.pts.every(p => p[3] != null)) return 0;
  const Zt = DFMotor.preparar_zonas(z.uas, [], z.sect);
  const G = Zt.zonas.filter(x => x.regla.clase === "amsl").map(x => x.G).concat((Zt.sectores || []).filter(s => s.ref === "AMSL").map(s => s.G));
  const en = R.pts.map(p => G.some(g => DFMotor.contiene(g, p[1], p[0]))), grupos = [];
  for (let i = 0; i < en.length; i++) {
    if (!en[i]) continue;
    const g = grupos[grupos.length - 1];
    if (g && i - g[0] < 80) g.push(i); else grupos.push([i]);      // hasta 2 km de track por petición
  }
  if (!grupos.length || grupos.length > MAX_GRUPOS_MDT) return 0;
  let n = 0, hechos = 0;
  await enParalelo(grupos, async g => {
    const la = g.map(i => R.pts[i][0]), lo = g.map(i => R.pts[i][1]);
    const cla = (Math.min(...la) + Math.max(...la)) / 2, clo = (Math.min(...lo) + Math.max(...lo)) / 2;
    const r = Math.max(...g.map(i => dist(cla, clo, R.pts[i][0], R.pts[i][1]))) + 40;
    try {
      const m = await mdtCaja(cla, clo, r, Math.min(200, Math.ceil(2 * r / 10)));      // celdas de unos 10 m
      for (const i of g) { const v = alturaEn(m, R.pts[i][0], R.pts[i][1]); if (v != null) { R.pts[i][3] = v; n++; } }
    } catch (e) {}
    progreso("Altitud del terreno (IGN)", ++hechos / grupos.length);
  });
  return n;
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
  pintarLugarGuardado(m);
  $("cuenta-rutas").textContent = ids.length ? `(${ids.length})` : "";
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
  try { await (await caches.open(CACHE_RUTAS)).delete(claveDatos(id)); await caches.delete(CACHE_MAPA_RUTA + id); } catch (e) {}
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
  $("cuenta-venb").textContent = `(${rs.length})`;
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
    const z = await descargarZonas(R.pts, (txt, f) => { estado.textContent = txt + "…"; barra.value = f * 90; });
    await afinarTerreno(R, z, (txt, f) => { estado.textContent = txt + "…"; barra.value = 90; });
    let mapaTxt = "";
    if (!(await tieneMapaVenB(R.pts))) {
      const ts = teselasRuta(R.pts);
      await bajarTeselas(ts, f => { estado.textContent = `Mapa básico del IGN (${ts.length} imágenes)…`; barra.value = 90 + f * 10; }, CACHE_MAPA_RUTA + id);
      mapaTxt = " Mapa básico del IGN descargado (la ruta no está en VenB móvil).";
    }
    const datos = { version: 1, nombre: R.nombre, pts: R.pts, venb: R.venb, salida: R.salida, uas: z.uas, nat: z.nat, sect: z.sect, consultado: z.consultado, fallos: z.fallos };
    await (await caches.open(CACHE_RUTAS)).put(claveDatos(id), new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } }));
    const m = meta();
    m.rutas[id] = { nombre: R.nombre, km: R.pts[R.pts.length - 1][2], fecha: R.fecha, consultado: z.consultado,
                    fallos: z.fallos.length, guardada: (m.rutas[id] && m.rutas[id].guardada) || Date.now(),
                    venb: R.venb_id || (m.rutas[id] && m.rutas[id].venb) || null };
    guardarMeta(m);
    barra.value = 100;
    estado.textContent = `Guardada: ${z.uas.length} zonas de dron y ${z.nat.length} espacios naturales.` + (z.fallos.length ? ` No se han podido descargar: ${z.fallos.join(", ")}.` : "") + mapaTxt;
    return true;
  } catch (e) {
    estado.textContent = `No se han podido descargar las zonas (${e.message}). Comprueba la cobertura e inténtalo de nuevo.`;
    boton.disabled = false;
    return false;
  }
}

// ---------- fondo: imágenes guardadas en el móvil (por VenB móvil o por DragonFly). Si falta el nivel pedido, se amplía
// uno guardado de menos detalle (hasta 4 niveles). Con cobertura, el detalle que falte se pide a internet (sin guardarlo),
// pero SOLO donde hay zonas de ENAIRE descargadas: un sitio sin zonas no debe parecer libre para volar.
// Un solo estilo por pantalla (ESTILO): IGN Base en «Volar aquí» y, en una ruta, el de su mapa guardado. En una ruta, los
// otros estilos guardados solo se usan si no llega nada de internet, para no dejar huecos.
let ESTILO = IGN_BASE;
const Z_MIN_RED = 11, Z_MAX_RED = 17, ESPERA_RED = 6000;     // por encima de 17 no hay imágenes: se amplían las de ese nivel
const recorte = (z, x, y, d) => ({ d, ox: x - ((x >> d) << d), oy: y - ((y >> d) << d) });
async function buscarTesela(z, x, y, estilos) {
  for (let d = 0; d <= 4 && z - d >= 0; d++)
    for (const t of estilos) {
      try {
        const r = await caches.match(urlTesela(t, z - d, x >> d, y >> d));
        if (r) return { url: URL.createObjectURL(await r.blob()), ...recorte(z, x, y, d) };
      } catch (e) { return null; }
    }
  return null;
}
const soltarImagen = i => { if (i.src.startsWith("blob:")) URL.revokeObjectURL(i.src); };
function ponerTesela(el, t, img = new Image()) {
  const s = 256 * 2 ** t.d;
  if (t.url) img.src = t.url;
  img.width = s; img.height = s; img.alt = "";
  img.style.left = -t.ox * 256 + "px"; img.style.top = -t.oy * 256 + "px";
  for (const v of el.querySelectorAll("img")) soltarImagen(v);
  el.replaceChildren(img); el.dataset.ok = "1";
}
// ¿hay zonas de ENAIRE descargadas en esta caja (grados)? Un punto es una caja sin tamaño.
function hayZonas(sur, oeste, norte, este) {
  if (MODO === "lugar") return !!LG && LG.areas.some(a =>
    dist(a.lat, a.lon, Math.max(sur, Math.min(norte, a.lat)), Math.max(oeste, Math.min(este, a.lon))) <= a.r);
  if (!Rt) return false;
  const [a, b] = cajaGrados((sur + norte) / 2, FRANJA);
  return Rt.pts.some(p => p[0] >= sur - a && p[0] <= norte + a && p[1] >= oeste - b && p[1] <= este + b);
}
function teselaConZonas(c) {
  const n = 2 ** c.z, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI, lon = x => x / n * 360 - 180;
  return hayZonas(lat(c.y + 1), lon(c.x), lat(c.y), lon(c.x + 1));
}
// la de internet sustituye a lo guardado cuando llega; devuelve si ha llegado a tiempo (si llega tarde, también se pone)
function teselaDeRed(el, estilo, c) {
  return new Promise(fin => {
    const d = Math.max(0, c.z - Z_MAX_RED), img = new Image();
    el.pendiente = img;
    img.onload = () => { el.pendiente = null; ponerTesela(el, recorte(c.z, c.x, c.y, d), img); revisarFondo(); fin(true); };
    img.onerror = () => { el.pendiente = null; fin(false); };
    img.src = urlTesela(estilo, c.z - d, c.x >> d, c.y >> d);
    setTimeout(() => fin(false), ESPERA_RED);
  });
}
async function rellenar(el, c, hecho) {
  const estilo = ESTILO, ruta = MODO === "ruta", con = teselaConZonas(c);
  let t = null;
  if (SEGURA && (con || ruta)) t = await buscarTesela(c.z, c.x, c.y, [estilo]);
  const exacta = t && t.d <= Math.max(0, c.z - Z_MAX_RED), red = con && !exacta && navigator.onLine && c.z >= Z_MIN_RED;
  const otro = () => SEGURA && ruta && con ? buscarTesela(c.z, c.x, c.y, TESELAS) : null;
  if (!t && !red) t = await otro();
  if (t) ponerTesela(el, t);
  hecho(null, el);
  if (el.fuera) { el.querySelectorAll("img").forEach(soltarImagen); return; }
  if (!red || await teselaDeRed(el, estilo, c) || t || el.fuera) return;
  const o = await otro();
  if (!o) return;
  if (el.fuera || el.dataset.ok === "1") URL.revokeObjectURL(o.url);       // ya no se ve, o la de internet ha llegado tarde
  else { ponerTesela(el, o); revisarFondo(); }
}
const Fondo = L.GridLayer.extend({
  // el redraw() de Leaflet no redondea el zoom: con zoomSnap 0.25 pedía imágenes de un nivel que no existe (13,5) y salía en blanco
  redraw() {
    if (!this._map) return this;
    this._removeAllTiles();
    const z = this._clampZoom(Math.round(this._map.getZoom()));
    if (z !== this._tileZoom) { this._tileZoom = z; this._updateLevels(); }
    this._update();
    return this;
  },
  createTile(c, hecho) {
    const el = document.createElement("div");
    el.className = "tesela"; el.dataset.ok = "0";
    setTimeout(() => rellenar(el, c, hecho), 0);
    return el;
  },
});
// Avisos sobre el mapa. El primero depende de las zonas descargadas, nunca de si se ve mapa. De cerca cuenta el centro de
// la pantalla; de lejos (donde una ruta circular puede no pasar por el centro), que no se vea nada de lo descargado.
function revisarFondo() {
  if (!mapa || !mapa._loaded || $("pantalla-ruta").hidden) return;
  const lugar = MODO === "lugar", z = mapa.getZoom(), c = mapa.getCenter(), b = mapa.getBounds();
  const dentro = z >= (lugar ? 11 : 13) ? hayZonas(c.lat, c.lng, c.lat, c.lng) : hayZonas(b.getSouth(), b.getWest(), b.getNorth(), b.getEast());
  const conMapa = [...document.querySelectorAll("#mapa .tesela")].some(t => t.dataset.ok === "1");
  const txt = !dentro ? (lugar ? AVISO_FUERA_LUGAR : AVISO_FUERA_RUTA) : conMapa || (lugar && z < Z_MIN_RED) ? "" : lugar ? AVISO_SIN_MAPA : AVISO_VENB;
  $("aviso-mapa").textContent = txt; $("aviso-mapa").hidden = !txt;
}
// estilo del mapa guardado de una ruta. Mismo criterio que tieneMapaVenB: si VenB móvil guardó al menos 3 de 5 puntos (z13),
// el suyo más frecuente; si no, IGN Base. Las imágenes de «Volar aquí» que haya por la zona no cuentan.
async function estiloRuta(pts) {
  const n = [0, 0];
  if (!SEGURA) return IGN_BASE;
  let si = 0;
  for (let k = 0; k < 5; k++) {
    const q = pts[Math.floor(k * (pts.length - 1) / 4)], [x, y] = aTesela(q[0], q[1], 13);
    let hay = false;
    for (const i of [0, 1]) { try { if (await caches.match(urlTesela(TESELAS[i], 13, x, y))) { n[i]++; hay = true; } } catch (e) {} }
    if (hay) si++;
  }
  return si < 3 ? IGN_BASE : TESELAS[n[1] > n[0] ? 1 : 0];
}

// ---------- mapa base (espana.json, va con la app; scripts/mapa_base.py): tierra, provincias, ríos, autovías y poblaciones.
// Se dibuja debajo del fondo, así que solo se ve donde no hay imágenes guardadas.
let BASE = null, capaRotulos = null;
const ZOOM_ROTULO = [0, 5, 8, 10, 11.5];                  // zoom mínimo para rotular cada rango de población
const ll = c => c.map(([x, y]) => [y, x]);
async function mapaBase() {
  try { BASE = await (await fetch("espana.json")).json(); } catch (e) { return; }
  const r = L.canvas({ pane: "base", padding: 0.3 }), o = { renderer: r, interactive: false };
  L.polygon(BASE.vecinos.map(p => p.map(ll)), { ...o, stroke: true, color: "#c9c4b6", weight: 1, fillColor: "#e7e3d8", fillOpacity: 1 }).addTo(mapa);
  L.polygon(BASE.espana.map(p => p.map(ll)), { ...o, stroke: true, color: "#8a9aa3", weight: 1.2, fillColor: "#f7f5ee", fillOpacity: 1 }).addTo(mapa);
  L.polyline(BASE.provincias.map(ll), { ...o, color: "#a39a8a", weight: 1, dashArray: "4 3" }).addTo(mapa);
  L.polyline(BASE.rios.map(ll), { ...o, color: "#86b6d6", weight: 1.3 }).addTo(mapa);
  L.polyline(BASE.vias.map(ll), { ...o, color: "#d9a066", weight: 1.6 }).addTo(mapa);
  capaRotulos = L.layerGroup().addTo(mapa);
  mapa.on("zoomend moveend", rotular); rotular();
}
function rotular() {
  if (!BASE || !capaRotulos) return;
  capaRotulos.clearLayers();
  const z = mapa.getZoom(), b = mapa.getBounds().pad(0.1);
  let n = 0;
  for (const [x, y, nom, rango] of BASE.pueblos) {     // ordenados por rango: los grandes primero
    if (z < ZOOM_ROTULO[rango] || !b.contains([y, x])) continue;
    L.marker([y, x], { pane: "base-rotulos", interactive: false, keyboard: false,
      icon: L.divIcon({ className: "pueblo r" + rango, html: `<i></i><span>${esc(nom)}</span>`, iconSize: [8, 8], iconAnchor: [4, 4] }) }).addTo(capaRotulos);
    if (++n >= 250) break;
  }
}

// ---------- una ruta
let mapa = null, fondo = null, capaZonas = null, capaTrack = null, marca = null, Rt = null, Z = null, RES = null, rutaId = null, paso = null;
let MODO = "ruta", UASZ = [], ultimaPos = null;           // MODO: «ruta» o «lugar» (Volar aquí); UASZ: las zonas de Z
const AVISO_VENB = "Esa zona no se ha descargado en local en la aplicación de navegación de rutas";
const AVISO_FUERA_LUGAR = "Fuera de lo descargado: aquí no se ven las zonas de dron. Toca un punto para descargarlas (hace falta cobertura)";
const AVISO_FUERA_RUTA = `Fuera de lo descargado (${FRANJA / 1000} km a cada lado del track): aquí no se ven las zonas de dron`;
const AVISO_SIN_MAPA = "Sin imagen del mapa aquí, pero las zonas de dron sí están descargadas";
function prepararMapa() {
  if (mapa) return;
  mapa = L.map("mapa", { zoomSnap: 0.25, maxZoom: 18 });
  mapa.createPane("base").style.zIndex = 150;            // debajo del fondo (tilePane: 200)
  mapa.createPane("base-rotulos").style.zIndex = 160;
  mapaBase();
  fondo = new Fondo({ maxZoom: 18, attribution: "Mapa © IGN / OpenTopoMap" }).addTo(mapa);
  fondo.on("load", revisarFondo); mapa.on("moveend", revisarFondo);
  fondo.on("tileunload", e => {
    e.tile.fuera = true;
    const p = e.tile.pendiente;
    if (p) { p.onload = p.onerror = null; p.src = ""; }
    e.tile.querySelectorAll("img").forEach(soltarImagen);
  });
  capaZonas = L.layerGroup().addTo(mapa); capaTrack = L.layerGroup().addTo(mapa);
  mapa.on("click", e => MODO === "lugar" ? puntoLugar(e.latlng.lat, e.latlng.lng, "mapa") : seleccionar(e.latlng.lat, e.latlng.lng, "mapa"));
}
function mostrarPantalla(titulo) {
  $("pantalla-lista").hidden = true; $("pantalla-ruta").hidden = false; document.body.classList.add("en-ruta");
  $("ruta-nombre").textContent = titulo; $("resultado").hidden = true;
  $("actualizar").hidden = MODO === "lugar";
  $("pista").textContent = MODO === "lugar" ? "Pulsa «Estoy aquí» o toca un sitio del mapa: fuera del círculo se descarga su zona." : "Pulsa «Estoy aquí» o toca un sitio del mapa.";
  $("centrar").hidden = !ultimaPos;
}
async function abrirRuta(id, apilar = true) {
  let r = null;
  try { r = await (await caches.open(CACHE_RUTAS)).match(claveDatos(id)); } catch (e) {}
  if (!r) { alert("Los datos de esta ruta ya no están en el móvil (el navegador los ha borrado). Vuelve a añadirla."); const m = meta(); delete m.rutas[id]; guardarMeta(m); pintarLista(); return; }
  const R = await r.json(), estilo = await estiloRuta(R.pts);
  Rt = R; rutaId = id; MODO = "ruta"; LG = null; ESTILO = estilo;
  const rm = meta().rutas[id] || {};
  Rt.fecha = rm.fecha || null;
  UASZ = Rt.uas; Z = DFMotor.preparar_zonas(Rt.uas, Rt.nat, Rt.sect);
  paso = horasDePaso(Rt);
  if (apilar) history.pushState({ ruta: id }, "", "#" + encodeURIComponent(id));
  mostrarPantalla(Rt.nombre);
  $("ruta-fecha").value = Rt.fecha || "";
  prepararMapa();
  const caja = L.latLngBounds(Rt.pts.map(p => [p[0], p[1]]));
  mapa.fitBounds(caja, { padding: [20, 20] });           // vista ya, antes de dibujar o de un «Estoy aquí» inmediato
  fondo.redraw();                                        // no dejar imágenes de la pantalla anterior
  dibujar();
  setTimeout(() => { mapa.invalidateSize(); mapa.fitBounds(caja, { padding: [20, 20] }); }, 50);
  if (!Rt.sect && navigator.onLine) completarRuta(id, Rt);
}
// rutas guardadas antes de la 1.12 (o con un fallo en esa parte): con cobertura, se completan solas
async function completarRuta(id, R) {
  const fallos = [], nada = () => {};
  const sect = await sectoresYReferencias(R.uas, trozos(R.pts), FRANJA, fallos, nada);
  if (!sect) return;
  R.sect = sect; R.fallos = (R.fallos || []).filter(f => f !== "sectores de TMA");
  await afinarTerreno(R, R, nada);
  try {
    const c = await caches.open(CACHE_RUTAS), m = meta(), { fecha: _, ...datos } = R;
    if (m.rutas[id] && await c.match(claveDatos(id))) {
      await c.put(claveDatos(id), new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } }));
      m.rutas[id].fallos = R.fallos.length; guardarMeta(m);
    }
  } catch (e) {}
  if (Rt !== R) return;                                  // ya se ha cerrado o se ha abierto otra
  Z = DFMotor.preparar_zonas(R.uas, R.nat, R.sect); dibujar();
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
  pintarZonas(Rt.fecha);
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
function pintarZonas(fechaV) {
  for (const n of Z.naturales)
    L.geoJSON(n.geom, { interactive: false, style: { color: "#2e7d32", weight: 1, dashArray: "5 4", fillColor: "#2e7d32", fillOpacity: .06 } }).addTo(capaZonas);
  for (const z of Z.zonas) {
    if (!DFMotor.vigente(z.props, fechaV)) continue;
    const c = z.regla.clase;
    if (c === "coordinar") L.geoJSON({ type: "Feature", geometry: geomDe(z), properties: {} },
      { interactive: false, style: { color: "#c62828", weight: 1, fillColor: "#c62828", fillOpacity: .12 } }).addTo(capaZonas);
    else if (c === "amsl") L.geoJSON({ type: "Feature", geometry: geomDe(z), properties: {} },
      { interactive: false, style: { color: "#ef6c00", weight: 1.5, dashArray: "6 4", fill: false } }).addTo(capaZonas);
  }
}
const geomDe = z => UASZ[z.i].geom;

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
  pintarResultado(res, cerca, c, p, origen, prec, ter);
  // con cobertura, la altitud real del punto exacto (no la del track), si el techo depende de ella
  if (navigator.onLine && c.d <= LEJOS_M && dependeTerreno(lat, lon)) {
    const m = marca, z = Z, f = Rt.fecha;
    terrenoExacto(lat, lon).then(t => {
      if (t == null || marca !== m || Z !== z || !Rt || Rt.fecha !== f || $("resultado").hidden) return;
      pintarResultado(DFMotor.enPunto(Z, lon, lat, t, f), cerca, c, p, origen, prec, t, "MDT05 del IGN");
    });
  }
}
const dependeTerreno = (lat, lon) => Z.zonas.some(z => z.regla.clase === "amsl" && DFMotor.contiene(z.G, lon, lat))
  || (Z.sectores || []).some(s => s.ref === "AMSL" && DFMotor.contiene(s.G, lon, lat));


function veredicto(res) {
  const cat = DFMotor.categoria(res.techo), z = res.limita;
  let titulo, sub;
  if (res.sinTerreno) {
    titulo = "⚠️ No se puede saber si puedes volar aquí";
    sub = `Falta la altitud del terreno y el techo de «${esc(z.nombre)}» depende de ella. Con cobertura, vuelve a tocar el punto.`;
  } else if (cat === 0 && z && z.regla.clase === "amsl") {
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
  return `<div class="veredicto c${cat}"><b>${titulo}</b>${sub ? `<span>${sub}</span>` : ""}</div>` + avisoFoto(res);
}
// zona de vuelo fotográfico (CECAF, Ejército del Aire): no limita la altura, pero no se pueden captar imágenes sin sus
// condiciones. Va justo debajo del veredicto para que no quede escondida tras un «120 m» en verde
function avisoFoto(res) {
  if (!res.avisos.foto.length) return "";
  const n = [...new Set(res.avisos.foto.map(z => z.nombre.replace(/^Vuelo fotográfico:\s*/, "")))];
  return `<div class="aviso-foto"><b>📷 Sin permiso, no grabes ni hagas fotos</b>
    <span>Zona restringida al vuelo fotográfico (${esc(n.join("; "))}). Puedes volar, pero para captar imágenes o vídeo
    pide antes las condiciones al Centro Cartográfico y Fotográfico del Ejército del Aire (CECAF):
    <a href="mailto:cecaf@ea.mde.es">cecaf@ea.mde.es</a>.</span></div>`;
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
    const m = DFMotor.valor(r, ter);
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
      const t = r.sinTerreno ? "sin altitud del terreno: no se puede calcular" : r.techo <= 0 ? (r.neg ? "prohibido de hecho" : "prohibido sin coordinar") : `techo ${coma(r.techo)} m`;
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
// fuera del track (más de LEJOS_M): no se mezcla el punto con el track; se elige ir al track o «Volar aquí» en el punto
function pintarFuera(c, p, origen, prec) {
  const sel = marca.sel, d = c.d < 1000 ? coma(c.d) + " m" : kmTxt(c.d / 1000) + " km";
  $("resultado-cuerpo").innerHTML = `<div class="veredicto fuera"><b>📍 Fuera del track</b><span>${origen === "gps" ? "Estás" : "Ese punto está"} a ${d} de la ruta. Esta pantalla calcula sobre el track: para saber si se puede volar justo ahí, usa «Volar aquí».</span></div>
    <p class="botones-fuera"><button type="button" class="boton principal" id="fuera-aqui"><span aria-hidden="true">📍</span> Volar aquí en este punto</button>
      <button type="button" class="boton" id="fuera-track">Ir al track (km ${kmTxt(p[2])}, el punto más cercano)</button></p>
    <p class="suave">«Volar aquí» descarga las zonas, la altitud del terreno y un mapa básico de unos 5 km alrededor del punto (hace falta cobertura, salvo que ya estén guardados en el móvil).</p>`;
  $("resultado").hidden = false; $("resultado").scrollTop = 0;
  $("fuera-track").onclick = () => { mapa.setView([p[0], p[1]], Math.max(mapa.getZoom() || 0, 14)); seleccionar(p[0], p[1], "track", null, true); };
  $("fuera-aqui").onclick = async () => {
    if (!(await abrirLugar())) return;
    if (origen === "gps") LG.gps = { lat: sel.lat, lon: sel.lon, prec, t: Date.now() };
    mapa.setView([sel.lat, sel.lon], 14);
    puntoLugar(sel.lat, sel.lon, origen === "gps" ? "gps" : "mapa", prec);
  };
}
function pintarResultado(res, cerca, c, p, origen, prec, ter, fuente) {
  if (c.d > LEJOS_M) { pintarFuera(c, p, origen, prec); return; }
  let s = veredicto(res);
  s += `<p class="dato">${origen === "gps" ? "📍 Tu posición" : origen === "track" ? "Punto del track más cercano" : "Punto elegido en el mapa"}${prec ? ` (±${coma(prec)} m)` : ""} · `
    + `km <b>${kmTxt(p[2])}</b> de la ruta${c.d > 30 ? ` (a ${coma(c.d)} m del track)` : ""}`
    + (ter != null ? ` · terreno ~${coma(ter)} m${fuente ? ` (${fuente})` : ""}` : "") + (paso ? ` · paso previsto ${hhmm(paso(p[2]))} h` : "") + "</p>";
  if (res.sinTerreno) s += `<p class="aviso">La ruta no tiene altitudes: las zonas con techo sobre el nivel del mar no se han podido calcular.</p>`;
  s += bloquesComunes(res, cerca, ter, Rt.fecha);
  s += `<h4>Por delante en la ruta</h4>${porDelante(c.i)}`;
  const cons = (Rt.consultado || "").slice(0, 10);
  s += `<p class="legal">Zonas de ENAIRE descargadas el ${fecha(cons)}${Rt.fallos && Rt.fallos.length ? ` (faltan: ${esc(Rt.fallos.join(", "))})` : ""}; vuelo el ${fecha(Rt.fecha)}. Información orientativa: la víspera, consulta <a href="https://drones.enaire.es/" target="_blank" rel="noopener">ENAIRE Drones</a> (NOTAM y zonas temporales).</p>`;
  $("resultado-cuerpo").innerHTML = s;
  $("resultado").hidden = false; $("resultado").scrollTop = 0;
}
function bloquesComunes(res, cerca, ter, fechaV) {
  let s = "";
  // una zona puede venir en varios polígonos (ADIF): una línea por nombre y regla
  const unica = (xs, k) => xs.filter((x, i) => xs.findIndex(y => k(y) === k(x)) === i);
  const lim = unica(res.aqui.filter(a => ["coordinar", "agl", "amsl"].includes(a.z.regla.clase)), a => a.z.nombre + "|" + a.z.regla.desc);
  res.avisos.foto = unica(res.avisos.foto, z => z.nombre); res.avisos.aeromodelismo = unica(res.avisos.aeromodelismo, z => z.nombre);
  cerca = unica(cerca, x => (x.natural ? "n|" : "z|") + x.z.nombre);       // ya van de la más cercana a la más lejana
  if (lim.length) s += `<h4>Zonas en este punto</h4><ul>${lim.map(a => lineaZona(a, ter)).join("")}</ul>`;
  if (!Z.sectores && lim.some(a => a.z.regla.generico)) s += `<p class="aviso">El límite de 60 m puede no aplicarse aquí: faltan los sectores del TMA. Con cobertura, ${MODO === "lugar" ? "vuelve a tocar el punto dentro de unos minutos" : "pulsa «↻ Zonas»"}.</p>`;
  const enc = unica(res.encima, x => x.z.nombre);
  if (enc.length) s += `<p class="dato">Por encima, sin limitarte: ${enc.map(x => `<b>${esc(x.z.nombre)}</b> empieza a unos ${coma(Math.floor(x.base / 10) * 10)} m sobre el suelo`).join("; ")}.</p>`;
  const av = [];
  res.avisos.naturales.forEach(n => av.push(`<li><b>${esc(n.tipo)} «${esc(n.nombre)}»</b>: no prohíbe el vuelo según la normativa aeronáutica, pero puede haber normativa medioambiental (época de cría, plan de gestión).${n.contacto ? `<div class="contacto">Gestor: ${n.enlace ? `<a href="${esc(n.enlace)}" target="_blank" rel="noopener">${esc(n.contacto)}</a>` : esc(n.contacto)}</div>` : ""}</li>`));
  res.avisos.foto.forEach(z => av.push(`<li><b>${esc(z.nombre)}</b>: ${esc(z.regla.desc)} <span class="contacto">cecaf@ea.mde.es</span></li>`));
  res.avisos.aeromodelismo.forEach(z => av.push(`<li><b>${esc(z.nombre)}</b>: ${esc(z.regla.desc)}${contacto(z)}</li>`));
  const lim5 = fechaV ? masDias(fechaV, -5) : null, vencido = lim5 && hoyISO() > lim5;
  av.push(`<li><b>Zonas urbanas: no se comprueban.</b> Si vuelas sobre o junto a un núcleo urbano, un parque o una zona industrial, comunícalo al <a href="${URL_INTERIOR}" target="_blank" rel="noopener">Ministerio del Interior</a> con 5 días naturales de antelación${lim5 ? ` (último día: ${fecha(lim5)}${vencido ? ", <b>plazo vencido: no vueles sobre zona urbana</b>" : ""})` : ""}.</li>`);
  s += `<h4>Avisos</h4><ul>${av.join("")}</ul>`;
  if (cerca.length) s += `<h4>A menos de ${coma(CERCA_M / 1000)} km</h4><ul>${cerca.slice(0, 8).map(x => `<li>${x.natural ? `${esc(x.z.tipo)} «${esc(x.z.nombre)}»` : `<b>${esc(x.z.nombre)}</b>`} a ${coma(x.d)} m${x.natural ? "" : `: ${x.z.regla.espacio && x.z.regla.lower >= DFMotor.TECHO_ABIERTA ? "espacio aéreo controlado que no empieza en el suelo; toca allí para saber si te limita" : esc(x.z.regla.desc)}`}</li>`).join("")}</ul>`;
  return s;
}

$("cerrar-resultado").onclick = () => { $("resultado").hidden = true; };
$("estoy-aqui").onclick = () => {
  if (!navigator.geolocation) { alert("Este navegador no da la ubicación."); return; }
  const b = $("estoy-aqui"); b.disabled = true; b.lastChild.textContent = " Buscando…";
  navigator.geolocation.getCurrentPosition(pos => {
    b.disabled = false; b.lastChild.textContent = " Estoy aquí";
    const la = pos.coords.latitude, lo = pos.coords.longitude, acc = pos.coords.accuracy;
    ultimaPos = { lat: la, lon: lo }; $("centrar").hidden = false;
    if (MODO === "lugar") {
      LG.gps = { lat: la, lon: lo, prec: acc, t: Date.now() };
      mapa.setView([la, lo], Math.max(mapa.getZoom() || 0, 14));
      puntoLugar(la, lo, "gps", acc);
    } else seleccionar(la, lo, "gps", acc);
  }, err => {
    b.disabled = false; b.lastChild.textContent = " Estoy aquí";
    alert(err.code === 1 ? "Sin permiso para la ubicación: actívalo en los ajustes del navegador para esta web (o toca un sitio del mapa)."
      : "No se ha podido saber dónde estás. Prueba al aire libre o toca un sitio del mapa.");
  }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 30000 });
};
$("centrar").onclick = () => { if (ultimaPos) mapa.setView([ultimaPos.lat, ultimaPos.lon], Math.max(mapa.getZoom() || 0, 14)); };
$("ruta-fecha").onchange = e => {
  if (MODO === "lugar") {
    LG.fecha = e.target.value || hoyISO(); guardarLugar();
    dibujarLugar();
    if (marca && marca.sel) puntoLugar(marca.sel.lat, marca.sel.lon, marca.sel.origen, marca.sel.prec);
    return;
  }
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
  Rt = null; LG = null; MODO = "ruta"; if (marca) { mapa.removeLayer(marca); marca = null; }
  pintarLista();
}
$("volver").onclick = () => { if (history.state && (history.state.ruta || history.state.lugar)) history.back(); else cerrarRuta(); };
window.addEventListener("popstate", e => {
  if (e.state && e.state.lugar) abrirLugar(false);
  else if (e.state && e.state.ruta) abrirRuta(e.state.ruta, false);
  else if (Rt || LG) cerrarRuta();
});

// ---------- «Volar aquí»: sin ruta, alrededor de un punto. Zonas de ENAIRE en RADIO_LUGAR m, altitud del MDT05 del IGN
// (rejilla de toda la zona para usarla sin cobertura y, con cobertura, la del punto exacto) y un mapa básico IGN Base.
// Se guardan como «áreas»; pasadas MAX_AREAS se borran las más antiguas, nunca la que rodea tu última posición real.
const RADIO_LUGAR = 5000, MAX_AREAS = 6, R_DETALLE = 2500, Z_TESELAS = [11, 12, 13, 14, 15];
const CACHE_TESELAS = "dragonfly-teselas", CLAVE_LUGAR = new URL("lugar.json", location.href).href;
const WCS_MDT = "https://servicios.idee.es/wcs-inspire/mdt?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=Elevacion4258_5&FORMAT=image/tiff";
let LG = null, ocupado = false;

// TIFF sin comprimir del WCS (enteros de 16 bits o reales de 32): {w, h, x0, y0, dx, dy, v}
function leerTiff(buf) {
  const v = new DataView(buf), le = v.getUint16(0) === 0x4949, u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
  const TAM = { 1: 1, 2: 1, 3: 2, 4: 4, 11: 4, 12: 8, 16: 8 }, T = {}, ifd = u32(4);
  for (let i = 0, n = u16(ifd); i < n; i++) {
    const e = ifd + 2 + i * 12, tag = u16(e), tipo = u16(e + 2), cnt = u32(e + 4), t = TAM[tipo] || 1;
    const o = t * cnt <= 4 ? e + 8 : u32(e + 8), vals = [];
    for (let k = 0; k < Math.min(cnt, 4096); k++) {
      const q = o + k * t;
      vals.push(tipo === 3 ? u16(q) : tipo === 4 ? u32(q) : tipo === 12 ? v.getFloat64(q, le) : tipo === 11 ? v.getFloat32(q, le) : v.getUint8(q));
    }
    T[tag] = vals;
  }
  if ((T[259] || [1])[0] !== 1) throw new Error("TIFF comprimido");
  const w = T[256][0], h = T[257][0], bits = (T[258] || [16])[0], fmt = (T[339] || [1])[0], paso = bits / 8;
  const lee = bits === 32 ? (fmt === 3 ? q => v.getFloat32(q, le) : q => v.getInt32(q, le)) : (fmt === 2 ? q => v.getInt16(q, le) : q => v.getUint16(q, le));
  const datos = [];
  T[273].forEach((off, k) => { for (let q = off; q < off + T[279][k] && datos.length < w * h; q += paso) datos.push(lee(q)); });
  return { w, h, x0: T[33922][3], y0: T[33922][4], dx: T[33550][0], dy: T[33550][1], v: datos.map(x => x > -500 && x < 9000 ? x : null) };
}
const cajaGrados = (lat, r) => [r / 110540, r / (111320 * Math.cos(lat * Math.PI / 180))];
async function mdtCaja(lat, lon, r, n) {
  const [a, b] = cajaGrados(lat, r);
  const u = `${WCS_MDT}&SUBSET=Lat(${(lat - a).toFixed(5)},${(lat + a).toFixed(5)})&SUBSET=Long(${(lon - b).toFixed(5)},${(lon + b).toFixed(5)})` + (n ? `&SCALESIZE=Long(${n}),Lat(${n})` : "");
  const resp = await conTiempo(fetch(u), 20000);
  if (!resp.ok) throw new Error("IGN " + resp.status);
  return leerTiff(await resp.arrayBuffer());
}
function alturaEn(m, lat, lon) {
  if (!m) return null;
  const c = Math.floor((lon - m.x0) / m.dx), f = Math.floor((m.y0 - lat) / m.dy);
  return c < 0 || f < 0 || c >= m.w || f >= m.h ? null : m.v[f * m.w + c];
}
async function terrenoExacto(lat, lon) {         // MDT05 en ~10 m alrededor del punto
  try { const m = await mdtCaja(lat, lon, 10); const v = m.v.filter(x => x != null); return v.length ? v.reduce((a, b) => a + b) / v.length : null; }
  catch (e) { return null; }
}
const aTesela = (lat, lon, z) => { const n = 2 ** z, la = lat * Math.PI / 180;
  return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n)]; };
function teselasDe(lat, lon) {
  const sal = [];
  for (const z of Z_TESELAS) {
    const [a, b] = cajaGrados(lat, z >= 15 ? R_DETALLE : RADIO_LUGAR);
    const [x0, y0] = aTesela(lat + a, lon - b, z), [x1, y1] = aTesela(lat - a, lon + b, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) sal.push(urlTesela(IGN_BASE, z, x, y));
  }
  return sal;
}
async function bajarTeselas(urls, progreso, cache = CACHE_TESELAS) {
  const c = await caches.open(cache);
  let i = 0, hechas = 0;
  const una = async () => {
    while (i < urls.length) {
      const u = urls[i++];
      try { if (!(await c.match(u))) { const r = await conTiempo(fetch(u), 20000); if (r.ok) await c.put(u, r); } } catch (e) {}
      progreso(++hechas / urls.length);
    }
  };
  await Promise.all([una(), una(), una(), una(), una(), una()]);
}
// ---------- mapa básico de una ruta que no está en VenB móvil: franja estrecha a lo largo del track, poco detalle
// (z11–12 a 2 km, z13 a 1 km, z14 a 400 m). En su propia caché por ruta, que se borra con la ruta.
const CACHE_MAPA_RUTA = "dragonfly-mapa-ruta-", FRANJA_MAPA = { 11: 2000, 12: 2000, 13: 1000, 14: 400 }, MAX_TESELAS_RUTA = 1500;
async function tieneMapaVenB(pts) {          // ¿VenB móvil guardó el mapa de esta ruta? (5 puntos del track, z13)
  if (!SEGURA) return true;
  let si = 0;
  for (let k = 0; k < 5; k++) {
    const q = pts[Math.floor(k * (pts.length - 1) / 4)], [x, y] = aTesela(q[0], q[1], 13);
    for (const t of TESELAS.slice(0, 2)) { try { if (await caches.match(urlTesela(t, 13, x, y))) { si++; break; } } catch (e) {} }
  }
  return si >= 3;
}
function teselasRuta(pts) {
  const hacer = zs => {
    const set = new Set();
    for (const z of zs) {
      const r = FRANJA_MAPA[z];
      for (let i = 0; i < pts.length; i += 8) {      // cada 200 m
        const q = pts[i], [a, b] = cajaGrados(q[0], r);
        const [x0, y0] = aTesela(q[0] + a, q[1] - b, z), [x1, y1] = aTesela(q[0] - a, q[1] + b, z);
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) set.add(urlTesela(IGN_BASE, z, x, y));
      }
    }
    return [...set];
  };
  const todas = hacer([11, 12, 13, 14]);
  return todas.length <= MAX_TESELAS_RUTA ? todas : hacer([11, 12, 13]);   // rutas muy largas: sin el nivel de más detalle
}
async function leerLugar() {
  try { const r = await (await caches.open(CACHE_RUTAS)).match(CLAVE_LUGAR); return r ? await r.json() : null; } catch (e) { return null; }
}
async function guardarLugar() {
  try {
    await (await caches.open(CACHE_RUTAS)).put(CLAVE_LUGAR, new Response(JSON.stringify(LG), { headers: { "Content-Type": "application/json" } }));
    const m = meta();
    m.lugar = LG.areas.length ? { n: LG.areas.length, consultado: LG.areas.map(a => a.consultado).sort().pop() } : null;
    guardarMeta(m);
  } catch (e) {}
}
function zonasLugar() {
  const vistos = new Set(), uas = [], nat = [];
  const k = (x, l) => l + (x.k || JSON.stringify(x.props || x.nombre).slice(0, 2000));
  for (const a of LG.areas) {
    for (const z of a.uas) {
      const ya = uas.find(u => k(u, "u") === k(z, "u"));
      if (!ya) uas.push(z);
      else if (ya.props._ref_est == null && z.props._ref_est != null) ya.props._ref_est = z.props._ref_est;
    }
    for (const n of a.nat) if (!vistos.has(k(n, "n"))) { vistos.add(k(n, "n")); nat.push(n); }
  }
  const sect = LG.areas.flatMap(a => a.sect || []);      // un sector repetido en dos áreas no cambia el resultado
  UASZ = uas; Z = DFMotor.preparar_zonas(uas, nat, LG.areas.some(a => a.sect) ? sect : null);
}
// área que cubre el punto con margen para las zonas cercanas
// (con cobertura, las guardadas antes de la 1.12, sin los sectores de los TMA, se vuelven a descargar)
const areaDe = (lat, lon) => {
  const as = LG.areas.filter(a => dist(lat, lon, a.lat, a.lon) <= a.r - CERCA_M);
  const reciente = a => Date.now() - Date.parse(a.consultado) < 600e3;         // acaba de fallar: no insistir en cada toque
  return as.find(a => a.sect) || (navigator.onLine ? as.find(reciente) : as[0]) || null;
};
function progresoLugar(t, f) {
  $("resultado-cuerpo").innerHTML = `<p class="dato">${esc(t)}</p><progress max="1" value="${f}" style="width:100%"></progress>`;
  $("resultado").hidden = false;
}
async function nuevaArea(lat, lon) {
  progresoLugar("ENAIRE: zonas de dron…", 0);
  const z = await descargarZonas(null, (t, f) => progresoLugar(t + "…", f * 0.55), { lat, lon, r: RADIO_LUGAR });
  progresoLugar("Altitud del terreno (IGN)…", 0.6);
  let mdt = null;
  try { mdt = await mdtCaja(lat, lon, RADIO_LUGAR, 80); } catch (e) {}
  const teselas = teselasDe(lat, lon);
  await bajarTeselas(teselas, f => progresoLugar(`Mapa básico (IGN): ${teselas.length} imágenes…`, 0.65 + f * 0.35));
  const a = { id: Date.now().toString(36), lat, lon, r: RADIO_LUGAR, t: Date.now(), consultado: z.consultado, fallos: z.fallos,
              uas: z.uas, nat: z.nat, sect: z.sect, mdt, teselas };
  if (a.sect) LG.areas = LG.areas.filter(b => b.sect || dist(lat, lon, b.lat, b.lon) > b.r - CERCA_M);   // la nueva sustituye a la antigua
  LG.areas.push(a);
  await podar();
  await guardarLugar();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  return a;
}
async function podar() {
  const g = LG.gps, fija = a => g && dist(g.lat, g.lon, a.lat, a.lon) <= a.r;
  while (LG.areas.length > MAX_AREAS) {
    const viejas = LG.areas.filter(a => !fija(a)).sort((a, b) => a.t - b.t);
    if (!viejas.length) break;
    LG.areas.splice(LG.areas.indexOf(viejas[0]), 1);
  }
  const usadas = new Set(LG.areas.flatMap(a => a.teselas || []));
  try { const c = await caches.open(CACHE_TESELAS); for (const q of await c.keys()) if (!usadas.has(q.url)) await c.delete(q); } catch (e) {}
}
async function abrirLugar(apilar = true) {
  if (!SEGURA) { alert("Este navegador no deja guardar datos aquí: abre la aplicación desde https://www.vivirenbici.es/uploads/dragonfly/"); return false; }
  LG = (await leerLugar()) || { areas: [], gps: null, fecha: null };
  if (!LG.fecha || LG.fecha < hoyISO()) LG.fecha = hoyISO();
  MODO = "lugar"; ESTILO = IGN_BASE; Rt = null; rutaId = null; paso = null; RES = null;
  if (LG.gps) ultimaPos = { lat: LG.gps.lat, lon: LG.gps.lon };
  zonasLugar();
  if (apilar) history.pushState({ lugar: 1 }, "", "#aqui");
  mostrarPantalla("Volar aquí");
  $("ruta-fecha").value = LG.fecha;
  prepararMapa();
  if (marca) { mapa.removeLayer(marca); marca = null; }
  const c = LG.gps || LG.areas[LG.areas.length - 1];
  mapa.setView(c ? [c.lat, c.lon] : [40.2, -3.7], c ? 14 : 6);
  fondo.redraw(); dibujarLugar();
  setTimeout(() => mapa.invalidateSize(), 50);
  return true;
}
function dibujarLugar() {
  capaZonas.clearLayers(); capaTrack.clearLayers();
  pintarZonas(LG.fecha);
  for (const a of LG.areas)
    L.circle([a.lat, a.lon], { radius: a.r, color: "#0d3d57", weight: 1.5, dashArray: "4 6", fill: false, interactive: false }).addTo(capaTrack);
  const ult = LG.areas.map(a => a.consultado).sort().pop();
  $("ruta-datos").textContent = LG.areas.length
    ? `${LG.areas.length} zona${LG.areas.length > 1 ? "s" : ""} descargada${LG.areas.length > 1 ? "s" : ""} (${coma(RADIO_LUGAR / 1000)} km) · ${fecha((ult || "").slice(0, 10))}`
    : "Nada descargado todavía";
}
async function puntoLugar(lat, lon, origen, prec) {
  if (ocupado || !LG) return;
  if (marca) mapa.removeLayer(marca);
  marca = L.marker([lat, lon], { icon: L.divIcon({ className: origen === "gps" ? "yo" : "elegido", iconSize: [20, 20] }), interactive: false, zIndexOffset: 2000 }).addTo(mapa);
  marca.sel = { lat, lon, origen, prec };
  let a = areaDe(lat, lon);
  if (!a) {
    if (!navigator.onLine) {
      $("resultado-cuerpo").innerHTML = `<p class="aviso">Este punto queda fuera de lo descargado y no hay cobertura: no se puede saber si se puede volar aquí. Con cobertura, toca otra vez el punto o pulsa «Estoy aquí».</p>`;
      $("resultado").hidden = false; return;
    }
    ocupado = true;
    try {
      a = await nuevaArea(lat, lon); zonasLugar(); dibujarLugar();
      if ((mapa.getZoom() || 0) < 11 || !mapa.getBounds().contains([lat, lon])) mapa.setView([lat, lon], 14);
      fondo.redraw();                                    // el mapa recién descargado
    }
    catch (e) {
      $("resultado-cuerpo").innerHTML = `<p class="aviso">No se han podido descargar las zonas (${esc(e.message)}). Comprueba la cobertura e inténtalo de nuevo.</p>`;
      $("resultado").hidden = false; return;
    } finally { ocupado = false; }
  }
  a.t = Date.now();
  let ter = null, fuente = "";
  if (navigator.onLine) { ter = await terrenoExacto(lat, lon); if (ter != null) fuente = "MDT05 del IGN"; }
  if (ter == null) {
    for (const b of [a, ...LG.areas]) { ter = alturaEn(b.mdt, lat, lon); if (ter != null) break; }
    if (ter != null) fuente = "MDT del IGN, aproximada";
  }
  const res = DFMotor.enPunto(Z, lon, lat, ter, LG.fecha), cerca = DFMotor.cerca(Z, lon, lat, CERCA_M, LG.fecha);
  let s = veredicto(res);
  s += `<p class="dato">${origen === "gps" ? "📍 Tu posición" : "Punto elegido en el mapa"}${prec ? ` (±${coma(prec)} m)` : ""}`
    + (ter != null ? ` · terreno ~${coma(ter)} m (${fuente})` : "") + "</p>";
  if (res.sinTerreno) s += `<p class="aviso">No se ha podido saber la altitud del terreno: las zonas con techo sobre el nivel del mar no se han podido calcular.</p>`;
  s += bloquesComunes(res, cerca, ter, LG.fecha);
  s += `<p class="legal">Zonas de ENAIRE descargadas el ${fecha((a.consultado || "").slice(0, 10))} en ${coma(a.r / 1000)} km a la redonda${a.fallos && a.fallos.length ? ` (faltan: ${esc(a.fallos.join(", "))})` : ""}; vuelo el ${fecha(LG.fecha)}. Información orientativa: la víspera, consulta <a href="https://drones.enaire.es/" target="_blank" rel="noopener">ENAIRE Drones</a> (NOTAM y zonas temporales).</p>`;
  $("resultado-cuerpo").innerHTML = s;
  $("resultado").hidden = false; $("resultado").scrollTop = 0;
}
function pintarLugarGuardado(m) {
  const lg = m.lugar;
  $("lugar-guardado").innerHTML = lg && lg.n ? `<div class="estado"><b>Último «Volar aquí»:</b> ${lg.n} zona${lg.n > 1 ? "s" : ""} de ${coma(RADIO_LUGAR / 1000)} km guardada${lg.n > 1 ? "s" : ""} · la última del ${fecha((lg.consultado || "").slice(0, 10))}</div>
    <div class="botones"><button type="button" class="boton" id="lugar-abrir">Abrir sin moverme</button>
      <button type="button" class="boton peligro" id="lugar-borrar">Borrar</button></div>` : "";
  if (lg && lg.n) {
    $("lugar-abrir").onclick = () => abrirLugar();
    $("lugar-borrar").onclick = async () => {
      if (!confirm("¿Borrar del móvil las zonas y el mapa de «Volar aquí»?")) return;
      try { await (await caches.open(CACHE_RUTAS)).delete(CLAVE_LUGAR); await caches.delete(CACHE_TESELAS); } catch (e) {}
      const mm = meta(); delete mm.lugar; guardarMeta(mm); pintarLista();
    };
  }
}
$("volar-aqui").onclick = async () => { if (await abrirLugar()) $("estoy-aqui").click(); };

// ---------- arranque
document.querySelectorAll(".num-version").forEach(e => { e.textContent = VERSION_APP.startsWith("__") ? "" : VERSION_APP; });
// para actualizar.js, que registra sw.js y avisa si hay versión nueva: no recargar durante una descarga y volver a la misma pantalla
window.ACTUALIZAR = {
  ocupada: () => ocupado || $("actualizar").disabled,       // las ventanas abiertas las mira actualizar.js
  destino: () => $("pantalla-ruta").hidden ? "" : MODO === "lugar" ? (meta().lugar ? "#aqui" : "") : rutaId ? "#" + encodeURIComponent(rutaId) : "",
};
// contador anónimo (1.16, como HeyOdin): una «instalación» la primera vez que se abre en este navegador y una apertura cada vez;
// no se envía nada del móvil ni de quien la usa, y no se espera respuesta
(function () {
  if (!navigator.onLine || location.protocol !== "https:") return;
  const enviar = e => { try { fetch("contador/contador.php?e=" + e, { method: "POST", cache: "no-store", keepalive: true, credentials: "omit" }).catch(() => {}); } catch (x) {} };
  try { if (!localStorage.getItem("dragonfly-instalada")) { localStorage.setItem("dragonfly-instalada", "1"); enviar("instalacion"); } } catch (x) {}
  enviar("apertura");
})();
pintarLista().then(() => {
  const id = decodeURIComponent(location.hash.slice(1));
  if (id && meta().rutas[id]) { history.replaceState(null, "", location.pathname); abrirRuta(id); }
  else if (id === "aqui" && meta().lugar) { history.replaceState(null, "", location.pathname); abrirLugar(); }
});
