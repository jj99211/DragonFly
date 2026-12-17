// DragonFly móvil: motor de cálculo. Mismas reglas que dragonfly/zonas.py (regla, vigente, nombre) y
// dragonfly/analisis.py (techo neto en cada punto). Si cambia una regla allí, hay que cambiarla aquí, y al revés:
// scripts/probar_motor.py comprueba que los dos dan el mismo techo en una ruta real.
// DragonFly © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0.
"use strict";
const DFMotor = (() => {
  const PIE_M = 0.3048, TECHO_ABIERTA = 120;
  const AERODROMOS = ["Aeródromo", "Helipuerto", "Superficie", "Base militar de hidroaviones"];   // extendedProperties

  // HTML de ENAIRE → texto plano (zonas.texto)
  function texto(h) {
    let t = String(h || "").replace(/<\s*(br|p)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "");
    t = desentidades(t);
    return t.replace(/\n\s*\n+/g, "\n").replace(/[ \t]+/g, " ").trim();
  }
  function desentidades(t) {
    if (typeof document !== "undefined") { const a = document.createElement("textarea"); a.innerHTML = t; return a.value; }
    return t.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  }
  // metros: uom de ENAIRE ("M", "FT") o unidad escrita en el texto ("m", "ft", "pies")
  const aMetros = (v, uom) => v == null || v === "" ? null : +v * (/^(f|p)/i.test(uom || "") ? PIE_M : 1);

  // cómo limita la zona (zonas.regla): clase coordinar | agl | amsl | foto | aeromodelismo
  function regla(p) {
    const t = texto(p.message || p.description || "");
    const uom = p.uom, lower = aMetros(p.lower, uom), upper = aMetros(p.upper, uom);
    const r = { texto: t, lower, upper, lower_ref: p.lowerReference || null, upper_ref: p.upperReference || null, dias: null };
    const d = t.match(/(\d+)\s*días\s+hábiles/);
    if (d) r.dias = +d[1];
    const ident = String(p.identifier || "").toUpperCase();
    if ((p.reasons || "") === "PRIVACY" || t.includes("fotográfico"))
      return Object.assign(r, { clase: "foto", desc: "Vuelo fotográfico restringido: pedir condiciones al CECAF antes de captar imágenes." });
    if (ident.startsWith("MUAV") || t.includes("exención a la categoría"))
      return Object.assign(r, { clase: "aeromodelismo", desc: "Zona de aeromodelismo: puede haber aeromodelos en vuelo; coordínate con ellos." });
    if (String(p.type || "").toUpperCase() === "PROHIBITED")
      return Object.assign(r, { clase: "coordinar", desc: "Zona prohibida." });
    const m = t.match(/altura\s+máxima\s+de\s+(\d+(?:[.,]\d+)?)\s*(m|ft|pies)\b/i);
    if (m) {
      const v = aMetros(m[1].replace(",", "."), m[2]);
      const generico = /nivel\s+inferior:\s*l[íi]mites?\s+inferior(es)?\s+(de\s+)?(cada\s+)?sector/i.test(t);   // TMA: el límite, en cada sector
      return Object.assign(r, { clase: "agl", techo: v, espacio: true, generico, desc: `Máximo ${v.toFixed(0)} m sobre el suelo sin coordinar.` });
    }
    if (lower && lower > 0) {
      const ref = t.match(/punto\s+de\s+referencia[^()]{0,60}\(\s*(\d+(?:[.,]\d+)?)\s*(m|ft|pies)\b/i);
      if (ref) {
        const v = aMetros(ref[1].replace(",", "."), ref[2]);
        return Object.assign(r, { clase: "amsl", ref: v, techo: v + lower,
          desc: `Sin coordinar, por debajo de ${lower.toFixed(0)} m sobre el punto de referencia (${v.toFixed(0)} m): techo absoluto ${(v + lower).toFixed(0)} m s.n.m.` });
      }
      if (AERODROMOS.includes(p.extendedProperties)) {      // «sobre el punto de referencia ()»: sin altitud publicada
        const v = p._ref_est;
        if (v == null) return Object.assign(r, { clase: "coordinar", sin_ref: true, desc: `Sin coordinar, por debajo de ${lower.toFixed(0)} m sobre el punto de referencia, pero ENAIRE no publica su altitud y no se ha podido estimar: coordina el vuelo.` });
        return Object.assign(r, { clase: "amsl", ref: v, ref_est: true, techo: v + lower, tope: lower,
          desc: `Sin coordinar, por debajo de ${lower.toFixed(0)} m sobre el punto de referencia. ENAIRE no publica su altitud: estimada con el terreno, unos ${v.toFixed(0)} m (techo absoluto, unos ${(v + lower).toFixed(0)} m s.n.m.).` });
      }
      if (String(p.lowerReference || "").toUpperCase() === "AMSL")
        return Object.assign(r, { clase: "amsl", ref: 0, techo: lower, desc: `Techo absoluto ${lower.toFixed(0)} m s.n.m.` });
      return Object.assign(r, { clase: "agl", techo: lower, desc: `Máximo ${lower.toFixed(0)} m sobre el suelo sin coordinar.` });
    }
    return Object.assign(r, { clase: "coordinar", desc: "NO permitido el vuelo salvo coordinación o permiso." });
  }

  // zona de aeródromo que empieza a una altura sobre su punto de referencia sin que ENAIRE publique su altitud (zonas.sin_referencia)
  const sinReferencia = p => +p.lower > 0 && AERODROMOS.includes(p.extendedProperties) && regla(p).ref == null;
  // sector de TMA o CTA: {nombre, base (m), ref} o null (zonas.sector)
  function sector(p) {
    const u = String(p.DISTVERTLOWER_UOM || "").toUpperCase(), k = { FT: PIE_M, M: 1, FL: 100 * PIE_M }[u];
    if (!["TMA-P", "CTA-P"].includes(p.TYPE_CODE) || p.DISTVERTLOWER_VAL == null || !k) return null;
    const ref = ["HEIG", "HEISG"].includes(String(p.DISTVERTLOWER_CODE || "").toUpperCase()) ? "AGL" : "AMSL";
    return { nombre: String(p.NAME_TXT || "").trim(), base: p.DISTVERTLOWER_VAL * k, ref };
  }

  // fecha de ENAIRE (ms o ISO) → "AAAA-MM-DD" (zonas._fecha: los ms, en UTC)
  function fechaDe(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") { const d = new Date(v); return isNaN(d) ? null : d.toISOString().slice(0, 10); }
    const s = String(v); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
  }
  // false si la zona es temporal y no está activa en la fecha del vuelo ("AAAA-MM-DD")
  function vigente(p, fecha) {
    if (!fecha) return true;
    const ini = fechaDe(p.startDateTime || p.validFrom), fin = fechaDe(p.endDateTime || p.validTo);
    if (ini && ini > fecha) return false;
    if (fin && fin < fecha) return false;
    return true;
  }

  // nombre legible (zonas.nombre)
  function nombre(p, r) {
    const t = (r && r.texto) || texto(p.message || "");
    const n = String(p.name || "").trim(), ident = String(p.identifier || "").trim();
    if (n && n !== ident) return n;
    let m = t.match(/infraestructuras?\s+(\w+),?\s+gestionada\s+por\s+([^.\n]+?)\./i);
    if (m) return `Infraestructuras ${m[1].toLowerCase()} (${m[2].trim().replace(/\/\s+/g, "/")})`;
    m = t.match(/Nombre:\s*([^,\n]+),\s*Hoja:\s*([\w-]+)/);
    if (m) return `Vuelo fotográfico: ${m[1].trim()}, hoja ${m[2]}`;
    return n || ident || "Zona";
  }

  // ---------- geometría (GeoJSON en grados; anillos con regla par-impar, como contains de shapely para polígonos válidos)
  function anillos(g) {
    if (!g) return [];
    if (g.type === "Polygon") return g.coordinates;
    if (g.type === "MultiPolygon") return g.coordinates.flat();
    return [];
  }
  // cada anillo se parte en trozos de TROZO vértices con su caja: un punto solo recorre los lados cuya franja de latitud
  // lo contiene (el resultado es el mismo; en un móvil, mucho más rápido con zonas de miles de vértices)
  const TROZO = 64;
  function preparar(g) {
    const rs = anillos(g), trozos = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of rs) {
      for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      for (let k = 0; k < r.length; k += TROZO) {          // lados k-1→k … (k+TROZO-1): el primero cierra con el último
        let a = Infinity, b = -Infinity, xm = -Infinity;
        const fin = Math.min(r.length, k + TROZO);
        for (let i = k; i < fin; i++) {
          const j = i === 0 ? r.length - 1 : i - 1;
          a = Math.min(a, r[i][1], r[j][1]); b = Math.max(b, r[i][1], r[j][1]); xm = Math.max(xm, r[i][0], r[j][0]);
        }
        trozos.push({ r, k, fin, a, b, xm });
      }
    }
    return { rs, trozos, caja: [x0, y0, x1, y1] };
  }
  function contiene(G, x, y) {
    const c = G.caja;
    if (x < c[0] || x > c[2] || y < c[1] || y > c[3]) return false;
    let dentro = false;
    for (const t of G.trozos) {
      if (y < t.a || y > t.b || x > t.xm) continue;       // ningún lado de este trozo cruza la semirrecta del punto
      const r = t.r;
      for (let i = t.k; i < t.fin; i++) {
        const j = i === 0 ? r.length - 1 : i - 1;
        const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) dentro = !dentro;
      }
    }
    return dentro;
  }
  // distancia en metros del punto al borde (0 si está dentro); Infinity si la caja queda más lejos que max
  function distancia(G, x, y, max = Infinity) {
    if (contiene(G, x, y)) return 0;
    const kx = Math.cos(y * Math.PI / 180) * 111320, ky = 110540, c = G.caja;
    const dx = Math.max(c[0] - x, 0, x - c[2]) * kx, dy = Math.max(c[1] - y, 0, y - c[3]) * ky;
    if (Math.hypot(dx, dy) > max) return Infinity;
    let min = Infinity;
    for (const r of G.rs)
      for (let i = 1; i < r.length; i++) {
        const ax = (r[i - 1][0] - x) * kx, ay = (r[i - 1][1] - y) * ky, bx = (r[i][0] - x) * kx, by = (r[i][1] - y) * ky;
        const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
        const t = l2 ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / l2)) : 0;
        const d = Math.hypot(ax + t * vx, ay + t * vy);
        if (d < min) min = d;
      }
    return min;
  }

  // centro (centroide, como shapely) de un polígono GeoJSON: [lon, lat]
  function centro(g) {
    let A = 0, X = 0, Y = 0;
    for (const pol of g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [])
      pol.forEach((r, k) => {
        const [ox, oy] = r[0];
        let a = 0, x = 0, y = 0;
        for (let i = 1; i < r.length; i++) {
          const x0 = r[i - 1][0] - ox, y0 = r[i - 1][1] - oy, x1 = r[i][0] - ox, y1 = r[i][1] - oy, c = x0 * y1 - x1 * y0;
          a += c / 2; x += (x0 + x1) * c / 6; y += (y0 + y1) * c / 6;
        }
        if (!a) return;
        const s = k ? -Math.abs(a) : Math.abs(a);            // los huecos restan
        A += s; X += s * (ox + x / a); Y += s * (oy + y / a);
      });
    return A ? [X / A, Y / A] : null;
  }

  // zonas guardadas → listas listas para calcular. uas: [{props, geom, capa}], nat: [{nombre, tipo, …, geom}],
  // sect: [{nombre, base, ref, geom}] o nada si no se han descargado (zonas guardadas antes de la 1.12)
  function preparar_zonas(uas, nat, sect) {
    const zonas = uas.map((z, i) => {
      const r = regla(z.props);
      return { i, props: z.props, capa: z.capa, regla: r, nombre: nombre(z.props, r), G: preparar(z.geom),
               email: z.props.email || null, telefono: z.props.phone || null, web: z.props.siteURL || null,
               temporal: !!(z.props.startDateTime || z.props.endDateTime) };
    });
    const naturales = nat.map(n => Object.assign({}, n, { G: preparar(n.geom) }));
    const sectores = sect ? sect.map(s => Object.assign({}, s, { G: preparar(s.geom) })) : null;
    return { zonas, naturales, sectores };
  }

  // zonas.base_suelo: altura sobre el suelo a la que empieza la zona (0 = desde el suelo o no se sabe). La zona es el
  // VOLUMEN de espacio aéreo controlado (RD 517/2024, art. 42.1): por debajo de su límite inferior no hay zona, aunque el
  // texto diga «altura máxima de 60 m». En los TMA de «límite inferior de cada sector», el del sector (Z.sectores).
  // No se usa con la regla 2 (límite sobre el punto de referencia del aeródromo)
  function baseSuelo(Z, r, lon, lat, ter) {
    if (!r.lower || r.lower <= 0 || r.ref) return 0;
    if (r.generico) {
      let min = Infinity;
      for (const s of Z.sectores || [])
        if (contiene(s.G, lon, lat)) min = Math.min(min, s.ref !== "AMSL" ? s.base : ter == null ? 0 : s.base - ter);
      return isFinite(min) ? min : 0;
    }
    if (String(r.lower_ref || "").toUpperCase() === "AMSL") return ter == null ? 0 : r.lower - ter;
    return r.espacio ? r.lower : 0;
  }
  // zonas.valor: techo (m sobre el suelo) que pone la zona, o null si no limita o no se sabe el terreno
  function valor(r, ter) {
    if (r.clase === "coordinar") return 0;
    if (r.clase === "agl") return r.techo;
    if (r.clase === "amsl" && ter != null) return r.tope ? Math.min(r.techo - ter, r.tope) : r.techo - ter;
    return null;
  }

  // un punto: techo neto y todo lo que hay en él (analisis.analizar, punto a punto). ter: altitud del terreno (m) o null
  function enPunto(Z, lon, lat, ter, fecha) {
    let techo = TECHO_ABIERTA, limita = null;
    const aqui = [], encima = [], avisos = { foto: [], aeromodelismo: [], naturales: [] };
    for (const z of Z.zonas) {
      if (!vigente(z.props, fecha) || !contiene(z.G, lon, lat)) continue;
      const r = z.regla;
      if (r.upper != null && String(r.upper_ref || "").toUpperCase() === "AMSL" && ter != null && r.upper < ter) continue;  // bajo el terreno
      const base = baseSuelo(Z, r, lon, lat, ter);
      if (base >= TECHO_ABIERTA) { if (r.espacio) encima.push({ z, base }); continue; }   // empieza más arriba de lo que sube el dron
      const v = valor(r, ter);
      aqui.push({ z, valor: v });
      if (r.clase === "foto") avisos.foto.push(z);
      if (r.clase === "aeromodelismo") avisos.aeromodelismo.push(z);
      if (v != null && v < techo) { techo = v; limita = z; }
    }
    for (const n of Z.naturales)
      if (contiene(n.G, lon, lat) && !avisos.naturales.some(x => x.nombre === n.nombre && x.tipo === n.tipo)) avisos.naturales.push(n);
    const neg = techo < 0;
    const sinTerreno = ter == null && aqui.some(a => a.z.regla.clase === "amsl");
    if (sinTerreno && techo > 0) { techo = 0; limita = aqui.find(a => a.z.regla.clase === "amsl").z; }   // no se sabe: nunca en verde
    return { techo: Math.max(techo, 0), neg, limita, aqui, encima, avisos, sinTerreno };
  }

  // categoría (colores del informe): 0 prohibido o coordinar, 1 < 60 m, 2 60–119 m, 3 120 m
  const categoria = t => t <= 0 ? 0 : t < 60 ? 1 : t < TECHO_ABIERTA ? 2 : 3;
  // situación, como en la tabla de tramos del informe
  function situacion(res) {
    if (res.sinTerreno) return "sin altitud del terreno";
    if (res.techo <= 0) return res.limita && res.limita.regla.clase === "amsl" ? "prohibido de hecho" : "prohibido sin coordinar";
    return res.techo < TECHO_ABIERTA ? "limitado" : "120 m";
  }

  // toda la ruta: pts [[lat, lon, km, ter]] → [{techo, cat, limita, letras}]
  function ruta(Z, pts, fecha) {
    return pts.map(p => {
      const r = enPunto(Z, p[1], p[0], p[3], fecha);
      const letras = (r.avisos.naturales.length ? "N" : "") + (r.avisos.foto.length ? "F" : "") + (r.avisos.aeromodelismo.length ? "A" : "");
      return { techo: r.techo, neg: r.neg, sinTerreno: r.sinTerreno, cat: categoria(r.techo), limita: r.limita, letras };
    });
  }

  // zonas cerca de un punto que no lo contienen (a menos de max m), la más cercana primero
  function cerca(Z, lon, lat, max, fecha) {
    const sal = [];
    for (const z of Z.zonas) {
      if (!vigente(z.props, fecha)) continue;
      const d = distancia(z.G, lon, lat, max);
      if (d > 0 && d <= max) sal.push({ z, d, natural: false });
    }
    for (const n of Z.naturales) {
      const d = distancia(n.G, lon, lat, max);
      if (d > 0 && d <= max && !sal.some(s => s.natural && s.z.nombre === n.nombre)) sal.push({ z: n, d, natural: true });
    }
    return sal.sort((a, b) => a.d - b.d);
  }

  return { TECHO_ABIERTA, texto, regla, valor, sinReferencia, sector, centro, vigente, nombre, preparar, contiene, distancia, preparar_zonas, enPunto, categoria,
           situacion, ruta, cerca };
})();
if (typeof module !== "undefined") module.exports = DFMotor;
