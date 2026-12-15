// Botón «Instalar» para las aplicaciones de vivirenbici.es (HeyOdin, DragonFly móvil; VenB móvil lleva el suyo).
// Se ve siempre que la aplicación no esté instalada (abierta en una pestaña del navegador):
//   - si el navegador ofrece instalarla (Chrome, Edge, Samsung…: «beforeinstallprompt»), la instala al pulsarlo;
//   - si no (iPhone, Firefox, Vivaldi, navegadores dentro de otras aplicaciones…), explica los pasos para ese navegador.
// Uso: <script src="instalar.js" data-nombre="HeyOdin" data-icono="icono-192.png" data-donde="instalar-sitio"></script>
//   data-donde: id del elemento donde se pone el botón. El fichero es el mismo en las dos aplicaciones: si se cambia, copiarlo.
// © José A. Jiménez (https://www.vivirenbici.es). Licencia CC BY-NC-SA 4.0.
(function () {
  const yo = document.currentScript, NOMBRE = yo.dataset.nombre || document.title, ICONO = yo.dataset.icono || "";
  const instalada = () => matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches || navigator.standalone === true;
  if (instalada()) return;
  const ua = navigator.userAgent;
  const IOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const ANDROID = /Android/.test(ua);
  const DENTRO = /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|GSA\/|Twitter|LinkedInApp|; wv\)/.test(ua);   // navegador metido en otra aplicación
  const dir = location.href.split("#")[0].split("?")[0];
  let aviso = null;

  const css = document.createElement("style");
  css.textContent = `
.instalar-boton { display:inline-flex; align-items:center; gap:6px; font:inherit; font-weight:700; font-size:15px; padding:8px 14px; border-radius:999px;
  border:1.5px solid rgba(255,255,255,.85); background:rgba(255,255,255,.16); color:#fff; cursor:pointer; white-space:nowrap; }
.instalar-boton:active { transform:translateY(1px); }
#instalar-dlg { border:0; border-radius:12px; padding:16px 18px; width:min(94vw, 460px); line-height:1.45; }
#instalar-dlg::backdrop { background:rgba(0,0,0,.45); }
#instalar-dlg h2 { margin:0 0 8px; font-size:20px; display:flex; align-items:center; gap:10px; }
#instalar-dlg h2 img { width:40px; height:40px; border-radius:9px; }
#instalar-dlg ol { padding-left:22px; margin:8px 0; } #instalar-dlg li { margin:6px 0; }
#instalar-dlg .tecla { display:inline-block; min-width:1.4em; text-align:center; border:1px solid #bbb; border-radius:5px; padding:0 5px; background:#f3f4f6; font-weight:700; }
#instalar-dlg .suave { color:#555; font-size:14px; }
#instalar-dlg .dir { display:block; word-break:break-all; background:#f3f4f6; border-radius:6px; padding:6px 8px; margin-top:4px; font-family:monospace; font-size:13px; }
#instalar-dlg .botones { display:flex; gap:8px; justify-content:flex-end; margin:12px 0 0; }
#instalar-dlg button { font:inherit; font-weight:700; padding:8px 16px; border-radius:8px; border:0; background:#333; color:#fff; cursor:pointer; }`;
  document.head.appendChild(css);

  const boton = document.createElement("button");
  boton.type = "button"; boton.className = "instalar-boton"; boton.id = "instalar";
  boton.innerHTML = `<span aria-hidden="true">📲</span> Instalar`;
  boton.title = `Instalar ${NOMBRE} en este dispositivo, con su icono`;

  const dlg = document.createElement("dialog");
  dlg.id = "instalar-dlg";
  dlg.setAttribute("aria-labelledby", "instalar-titulo");

  function pasos() {
    const icono = ICONO ? ` <img src="${ICONO}" alt="" style="width:22px;height:22px;border-radius:5px;vertical-align:middle">` : "";
    const fin = `En la pantalla de inicio aparecerá el icono de ${NOMBRE}${icono}. Ábrela desde ahí: funciona como una aplicación, también sin cobertura.`;
    const otra = (nav) => `<p class="suave">Si no aparece la opción, copia esta dirección y ábrela en <b>${nav}</b>:<span class="dir">${dir}</span></p>`;
    if (DENTRO)
      return `<p>Estás viendo ${NOMBRE} dentro de otra aplicación (WhatsApp, Facebook, Gmail…), y desde ahí no se puede instalar.</p><ol>`
        + `<li>Pulsa el menú <span class="tecla">⋮</span> o <span class="tecla">···</span> de esta pantalla.</li>`
        + `<li>Elige <b>Abrir en ${IOS ? "Safari" : "Chrome"}</b> (o «Abrir en el navegador»).</li>`
        + `<li>Allí, pulsa otra vez <b>Instalar</b>.</li></ol>` + otra(IOS ? "Safari" : "Chrome");
    if (IOS) {
      // sin esto, el iPhone pone una letra en lugar del icono (pasó con VenB móvil añadida desde otra página)
      const aviso_ios = `<p class="suave">Hazlo <b>desde esta pantalla</b> de ${NOMBRE}, no desde el blog ni desde otra página: si no, en lugar del icono sale una letra y no se abre la aplicación. Si ya tienes un icono con una letra, bórralo y añádelo otra vez desde aquí.</p>`;
      const ver = +((ua.match(/OS (\d+)_/) || [])[1] || 0), nuevo = ver >= 26 || ver === 0, ipad = !/iPhone|iPod/.test(ua);
      if (/CriOS|FxiOS|EdgiOS/.test(ua))
        return `<ol><li>Pulsa <b>Compartir</b> <span class="tecla">⬆︎</span> (junto a la dirección${/FxiOS/.test(ua) ? "; en Firefox, en el menú ☰" : ""}).</li>`
          + `<li>Elige <b>Añadir a pantalla de inicio</b> (si no está, pulsa <b>Más</b> o <b>Editar acciones</b>).</li>`
          + `<li>Pulsa <b>Añadir</b>. ${fin}</li></ol>` + aviso_ios + otra("Safari");
      return `<ol>`
        + (nuevo ? `<li>En Safari, pulsa <span class="tecla">···</span> (abajo, junto a la dirección) y después <b>Compartir</b> <span class="tecla">⬆︎</span>.</li>`
                 : `<li>En Safari, pulsa <b>Compartir</b> <span class="tecla">⬆︎</span> (el cuadrado con una flecha, ${ipad ? "arriba a la derecha" : "abajo en el centro"}).</li>`)
        + `<li>Desliza hacia abajo y elige <b>Añadir a pantalla de inicio</b>${nuevo ? " (si no lo ves, pulsa <b>Ver más</b>)" : ""}.</li>`
        + (nuevo ? `<li>Deja activado <b>Abrir como app web</b>.</li>` : "")
        + `<li>Pulsa <b>Añadir</b>. ${fin}</li></ol>` + aviso_ios;
    }
    if (ANDROID) {
      if (/SamsungBrowser/.test(ua))
        return `<ol><li>Pulsa el menú <span class="tecla">≡</span> (abajo a la derecha).</li><li>Elige <b>Añadir página a</b> → <b>Pantalla de inicio</b> (o <b>Instalar</b>, si aparece).</li><li>Confirma con <b>Añadir</b>. ${fin}</li></ol>` + otra("Chrome");
      if (/Firefox/.test(ua))
        return `<ol><li>Pulsa el menú <span class="tecla">⋮</span>.</li><li>Elige <b>Instalar</b> o <b>Añadir a pantalla de inicio</b>.</li><li>Confirma con <b>Añadir</b>. ${fin}</li></ol>` + otra("Chrome");
      return `<ol><li>Pulsa el menú <span class="tecla">⋮</span> del navegador (arriba o abajo a la derecha).</li>`
        + `<li>Elige <b>Instalar aplicación</b> o <b>Añadir a pantalla de inicio</b> (y después <b>Instalar</b>, si te lo pregunta).</li>`
        + `<li>Confirma. ${fin}</li></ol>`
        + `<p class="suave">En Chrome suele bastar con pulsar <b>Instalar</b> aquí. En otros navegadores (Vivaldi, Opera, Brave…) la opción tiene nombres parecidos; si no la encuentras, abre la dirección en <b>Chrome</b>:<span class="dir">${dir}</span></p>`;
    }
    return `<p>En el ordenador, con <b>Chrome</b> o <b>Edge</b>: pulsa el icono de instalar que aparece a la derecha de la barra de direcciones, o el menú <span class="tecla">⋮</span> → <b>Instalar ${NOMBRE}</b> (en Chrome, dentro de <b>Enviar, guardar y compartir</b>).</p>`
      + `<p class="suave">${NOMBRE} está pensada sobre todo para el móvil. Firefox y Safari de escritorio no instalan este tipo de aplicaciones: abre la dirección en Chrome o Edge:<span class="dir">${dir}</span></p>`;
  }
  function explicar() {
    dlg.innerHTML = `<h2 id="instalar-titulo">${ICONO ? `<img src="${ICONO}" alt="">` : ""}Instalar ${NOMBRE}</h2>`
      + `<p>Así la tendrás en la pantalla de inicio, con su icono, y se abrirá sola, sin la barra del navegador.</p>`
      + pasos() + `<p class="botones"><button type="button" id="instalar-cerrar">Entendido</button></p>`;
    dlg.querySelector("#instalar-cerrar").onclick = () => dlg.close();
    if (!dlg.open) dlg.showModal();
  }
  boton.onclick = async () => {
    if (aviso) {
      const a = aviso; aviso = null;
      try { a.prompt(); const r = await a.userChoice; if (r && r.outcome === "accepted") { boton.hidden = true; return; } } catch (e) { explicar(); }
      return;
    }
    explicar();
  };
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); aviso = e; });
  window.addEventListener("appinstalled", () => { boton.hidden = true; if (dlg.open) dlg.close(); });
  function poner() {
    const sitio = document.getElementById(yo.dataset.donde || "") || document.body;
    sitio.appendChild(boton); document.body.appendChild(dlg);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", poner); else poner();
})();
