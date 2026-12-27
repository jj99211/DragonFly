// Aviso de versión nueva con la aplicación abierta, para las aplicaciones de vivirenbici.es (DragonFly móvil, HeyOdin).
// Registra sw.js, que descarga la versión nueva en segundo plano. Cuando ya está instalada, sale una franja con «Actualizar»
// (recarga) y «Luego» (se usará al volver a abrir la aplicación). Nunca recarga sola.
//   - Busca versión nueva al abrir y, como mucho una vez por hora, al volver a la aplicación o al recuperar la cobertura.
//   - Espera si hay una descarga en curso o una ventana abierta, para no perder nada.
// Uso: <script src="actualizar.js" data-nombre="DragonFly" data-color="#0d3d57"></script>, antes de app.js. Opcional, en app.js:
//   window.ACTUALIZAR = { ocupada: () => true si no se debe recargar ahora, destino: () => "#…" pantalla que se reabre };
// El fichero es el mismo en las dos aplicaciones: si se cambia, copiarlo.
// © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0.
(function () {
  if (!("serviceWorker" in navigator)) return;
  const yo = document.currentScript, NOMBRE = yo.dataset.nombre || document.title, COLOR = yo.dataset.color || "#333";
  const sw = navigator.serviceWorker, CADA = 3600e3;
  let habia = !!sw.controller;                 // sin controlador previo es la primera instalación: no se avisa
  let ultima = Date.now(), franja = null, espera = null;
  const app = () => window.ACTUALIZAR || {};
  const ocupada = () => !!document.querySelector("dialog[open]") || !!(app().ocupada && app().ocupada());

  function mostrar() {
    clearTimeout(espera);
    if (ocupada()) { espera = setTimeout(mostrar, 2000); return; }
    if (franja) { franja.hidden = false; return; }
    const css = document.createElement("style");
    css.textContent = `
#version-nueva { position:fixed; z-index:5000; left:50%; transform:translateX(-50%); top:calc(env(safe-area-inset-top, 0px) + 84px); width:min(94vw, 440px);
  box-sizing:border-box; display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:8px; padding:10px 12px; border-radius:12px;
  background:#fff; color:#222; border:2px solid ${COLOR}; box-shadow:0 6px 20px rgba(0,0,0,.3); font-size:15px; line-height:1.35; }
#version-nueva[hidden] { display:none; }
#version-nueva span { flex:1 1 130px; }
#version-nueva button { font:inherit; font-weight:700; padding:8px 11px; border-radius:8px; border:1px solid ${COLOR}; background:#fff; color:${COLOR}; cursor:pointer; }
#version-nueva button.si { background:${COLOR}; color:#fff; }`;
    document.head.appendChild(css);
    franja = document.createElement("div");
    franja.id = "version-nueva"; franja.setAttribute("role", "status");
    const txt = document.createElement("span"), si = document.createElement("button"), no = document.createElement("button");
    txt.textContent = `Hay una versión nueva de ${NOMBRE}.`;
    si.type = no.type = "button"; si.className = "si"; si.textContent = "Actualizar"; no.textContent = "Luego";
    no.onclick = () => { franja.hidden = true; };
    si.onclick = () => {
      if (ocupada()) { franja.hidden = true; mostrar(); return; }        // vuelve a salir cuando acabe
      const d = app().destino ? app().destino() : "";
      if (d) history.replaceState(null, "", d);
      location.reload();
    };
    franja.append(txt, no, si); document.body.appendChild(franja);
  }
  sw.addEventListener("controllerchange", () => { if (habia) mostrar(); habia = true; });

  const registro = sw.register("sw.js").catch(() => null);
  async function buscar() {
    if (document.visibilityState !== "visible" || !navigator.onLine || Date.now() - ultima < CADA) return;
    ultima = Date.now();
    const r = await registro;
    if (r) r.update().catch(() => {});
  }
  document.addEventListener("visibilitychange", buscar);
  window.addEventListener("online", buscar);
})();
