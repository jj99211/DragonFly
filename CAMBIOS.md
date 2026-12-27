# Cambios de DragonFly

## 1.17 (27/12/2026)

- **DragonFly móvil: el mapa ya no sale en blanco al abrir una ruta.** Pasaba con algunas rutas, según su tamaño y el de la pantalla, hasta que se ampliaba o reducía el mapa.
- Las etiquetas de la cabecera de una ruta ya no se parten en dos líneas.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.16 (27/12/2026)

- **DragonFly móvil: aviso de versión nueva con la aplicación abierta.** Cuando la versión nueva ya está en el móvil, sale una franja con «Actualizar» y «Luego». Al actualizar, vuelve a la misma ruta o zona. Nunca se recarga sola, y espera si hay una descarga en curso. Se notará a partir de la versión siguiente a esta.
- **DragonFly móvil: contador anónimo de instalaciones y aperturas**, como el de VenB móvil y HeyOdin. No se envía nada del móvil ni de quien la usa. La ayuda explica qué se envía y a quién.
- DragonFly de escritorio no cambia (solo el número de versión y el manual).

## 1.15 (19/12/2026)

- **DragonFly móvil: aviso claro fuera de lo descargado.** Antes, el aviso desaparecía si había cualquier imagen del mapa guardada, y un sitio sin zonas de ENAIRE descargadas podía parecer libre. Ahora depende de las zonas descargadas, no de si se ve mapa.
- **Un solo estilo de mapa por pantalla**: IGN Base en «Volar aquí» y, en una ruta, el de su mapa guardado. Ya no se mezclan trozos del topográfico; en una ruta, otro estilo guardado solo se usa si falta el suyo y no llega de internet.
- **Más nitidez con cobertura**: el detalle que falta del mapa se ve de internet, sin guardarlo, y solo donde hay zonas descargadas.
- «Volar aquí»: al tocar fuera del círculo, el mapa recién descargado se ve sin tener que moverlo.
- DragonFly de escritorio no cambia (solo el número de versión y el manual).

## 1.14 (19/12/2026)

- **DragonFly móvil: portada más clara**, en tarjetas con cabecera de color, como VenB móvil. La principal es la del programa: «Volar aquí», «Abrir sin moverme» y «Borrar». Debajo, «Mis rutas en DragonFly», con «Añadir una ruta», y al final, en azul, las rutas guardadas en VenB móvil. No cambia ningún cálculo ni lo que tengas guardado.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.13 (17/12/2026)

- DragonFly móvil: el número de versión sale también en la cabecera, junto al título (antes, solo al pie).
- DragonFly de escritorio no cambia (solo el número de versión; ya salía en su cabecera).

## 1.12 (17/12/2026)

- **TMA y CTA: se usa su límite inferior real.** Antes, en todo el ámbito de un TMA salían 60 m, porque ENAIRE lo dice en su texto y solo da un límite genérico. La zona es el volumen de espacio aéreo controlado (RD 517/2024, art. 42.1), así que por debajo de su base no limita. Ahora se consulta el sector de cada punto (capa de sectores de ENAIRE, la misma información que el AIP, ENR 2.1): si empieza a 120 m o más sobre el suelo, no se aplica. Ejemplo: en Orgaz (sur de Toledo) el TMA de Madrid empieza a 6500 ft (1981 m), unos 1130 m sobre el suelo, y el techo pasa de 60 a 120 m. Los CTR, ATZ y FIZ, que empiezan en el suelo, siguen en 60 m. Si no se pueden consultar los sectores, se mantienen los 60 m y se avisa.
- **Aeródromos y helipuertos sin altitud publicada** (136 en España; el texto de ENAIRE trae «punto de referencia ()»): antes se daban 45 o 90 m sobre el suelo aunque el terreno estuviera más alto que el aeródromo. Ahora su altitud se estima con el terreno en el centro de la zona y se resta la del punto, como en los demás. Nunca da más altura que antes.
- **DragonFly móvil: altitud real del terreno.** En las zonas cuyo techo depende del terreno, la altitud del GPX se sustituye por la del MDT05 del IGN al añadir la ruta, y al consultar un punto con cobertura se usa la de ese punto exacto. Si falta la altitud, ya no sale «120 m» en verde: dice que no se puede saber.
- DragonFly móvil: las rutas y zonas guardadas con versiones anteriores se completan solas al abrirlas con cobertura. Los TMA que pasan por encima sin limitar se indican con la altura a la que empiezan.
- **Zonas urbanas: los errores de OpenStreetMap ya no pasan por «sin zonas urbanas».** Se detectan los errores que llegan como respuesta correcta (veto, tiempo agotado), no se guardan en la caché, se prueba otro servidor y el informe dice en qué km no se han podido comprobar. Una respuesta vacía se confirma con otro servidor. Tras un 429 se espera 60 s como mínimo, y tras otros errores, cada vez más. Si en los ajustes de VenB hay un servidor de OpenStreetMap propio, se usa solo ese: los públicos no se consultan.
- **Informe: los avisos van en una tabla aparte**, así la de tramos solo se corta cuando cambia el techo o la zona que lo pone.

## 1.11 (15/12/2026)

- **DragonFly móvil: botón 📲 Instalar** en la portada, siempre visible mientras no esté instalada. Si el navegador permite instalarla (Chrome), lo hace al pulsarlo; si no (iPhone, Firefox, Samsung, Vivaldi y otros, o si se ha abierto dentro de WhatsApp, Gmail…), explica los pasos para ese navegador. Es `instalar.js`, el mismo que usa HeyOdin.
- iPhone y iPad: icono propio de 180 px para la pantalla de inicio (antes podía salir solo una letra) y se abre a pantalla completa, sin la barra de Safari. En el iPhone, el botón «Instalar» explica cómo añadirla, porque Safari no deja instalarla con un botón.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.10 (11/12/2026)

- **DragonFly móvil: aviso destacado de vuelo fotográfico.** Si el punto está en una zona del CECAF (Ejército del Aire), justo debajo del resultado sale «📷 Sin permiso, no grabes ni hagas fotos», con el contacto del CECAF. Puedes volar, pero no captar imágenes sin sus condiciones. Antes solo salía en la lista de avisos, detrás de un «120 m» en verde (caso real: cima de La Pandera).
- **DragonFly móvil: portada sin superposiciones.** La tarjeta «¿Puedo volar aquí?» va debajo de la cabecera, sin montarse sobre el título, y la cabecera ya no se recorta en pantallas pequeñas.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.09 (11/12/2026)

- **DragonFly móvil: mapa base de España, siempre disponible.** Donde no hay mapa descargado, en vez de un fondo vacío se ve la silueta de España y sus vecinos, los límites de provincia, los ríos grandes, las autovías y las poblaciones de más de 3000 habitantes (más nombres cuanto más se amplía). Va con la app (unos 270 KB) y funciona sin conexión desde el primer momento. Fuentes: Natural Earth (dominio público) y GeoNames (CC BY 4.0). Se genera con `scripts/mapa_base.py`.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.08 (11/12/2026)

- **Cálculo: no se aplican las zonas que empiezan más arriba de lo que sube el dron.** Una zona cuyo límite inferior (AMSL) queda a 120 m o más sobre el terreno ya no limita. Antes, la TMA de Sevilla (desde FL145) y la CTA de Granada (desde 7500 ft) daban 60 m en el sur de Jaén por el texto «altura máxima de 60 m», aunque ENAIRE Drones permite 120 m. Las zonas con límite inferior AGL y las referidas al punto de referencia del aeródromo no cambian. En DragonFly de escritorio y en DragonFly móvil.
- **DragonFly móvil: pantalla de inicio nueva.** Cabecera con el título, tarjeta «¿Puedo volar aquí?» con el logo junto a «Volar aquí» y el logo de VenB en «En VenB móvil» y en el pie.

## 1.07 (10/12/2026)

- **DragonFly móvil: fuera del track, sin confusiones.** En una ruta, si tu posición (o el punto que tocas) está a más de 300 m del track, ya no se da un resultado que mezcla ese punto con el track: sale «Fuera del track, a X m de la ruta» con dos opciones. **Volar aquí en este punto** pasa al modo sin track en ese punto, con sus zonas, su terreno y su mapa. **Ir al track** lleva al punto más cercano del track y da su información, indicando que es la del track. «←» vuelve a la ruta.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.06 (10/12/2026)

- **DragonFly móvil: mapa de fondo en las rutas que no están en VenB móvil.** Al añadir un GPX o un `.venb.json` que no está guardado en VenB móvil, descarga un mapa básico del IGN en una franja estrecha a lo largo del track (unos 2 MB cada 100 km). Se borra al borrar la ruta. Si la ruta está en VenB móvil, se sigue usando su mapa y no se descarga nada.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.05 (10/12/2026)

- **DragonFly móvil: «📍 Volar aquí», sin ruta.** Con cobertura, busca tu posición y descarga lo de unos 5 km a tu alrededor: zonas de ENAIRE, altitud del terreno (MDT05 del IGN) y un mapa básico del IGN (unos 100 mapas pequeños, menos de 1 MB). En unos segundos dice si puedes volar allí y hasta qué altura.
  - El mapa se mueve y amplía con los dedos. Si tocas otro sitio, lo consulta; fuera del círculo descargado, descarga su zona.
  - **⌖** vuelve a centrar el mapa en tu posición.
  - Se guardan las 6 últimas zonas y funciona sin cobertura. Las más antiguas se borran solas, nunca la de tu posición.
  - Las mismas reglas de cálculo. El mapa de las rutas sigue siendo el de VenB móvil.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.04 (10/12/2026)

- **DragonFly móvil ve las rutas de VenB móvil:** las rutas que tengas guardadas en VenB móvil en ese mismo móvil salen en la pantalla de rutas, en «En VenB móvil», con un botón **Añadir**: ya no hace falta elegir el archivo. Toma la hora de salida que pusiste en VenB móvil. Solo se leen: en VenB móvil no cambia nada.
- DragonFly de escritorio no cambia (solo el número de versión).

## 1.03 (10/12/2026)

- **DragonFly móvil (nuevo):** aplicación para el móvil en https://www.vivirenbici.es/uploads/dragonfly/, que se instala desde el navegador. Abre un GPX o el archivo `.venb.json` de VenB («Llevar al móvil»), descarga con cobertura las zonas de dron de ENAIRE y los espacios naturales a menos de 2 km del track y, ya sin cobertura, dice al momento si puedes volar donde estás (o en cualquier sitio que toques del mapa) y hasta qué altura, qué zonas hay en ese punto y a menos de 1 km y qué cambia en los 5 km siguientes de la ruta. Usa las mismas reglas que DragonFly de escritorio (comprobado punto a punto con `scripts/probar_motor.py`). No descarga mapas: usa los que VenB móvil guardó con la ruta. No comprueba las zonas urbanas: avisa de la comunicación al Ministerio del Interior.
- **Informe más claro:** una zona que ENAIRE da en muchos polígonos (las de ADIF, por ejemplo) sale una sola vez, con todos sus tramos; las zonas que solo traen un código tienen un nombre legible («Infraestructuras ferroviarias (ADIF/ADIF AV)», «Vuelo fotográfico: Madrid, hoja 0559-1»); los avisos ya no se trocean en tramos de 25 m y la tabla de tramos une los seguidos iguales. Con la ruta de prueba, el PDF pasa de 11 a 7 páginas. Los cálculos no cambian.
- **Zonas urbanas más fiables y rápidas:** se pide a OpenStreetMap solo lo que está a menos de 80 m del track, no todo lo que cabe en una caja de 8 km alrededor. Con la ruta de prueba (Madrid), antes daba error 504 tras unos 7 minutos; ahora tarda menos de 3 y encuentra 244 zonas.
- Nombre de la ZEPA sin el «- ZEPA» repetido.
- Una altura escrita en «pies» en el texto de ENAIRE se pasa a metros (antes solo «ft»).

## 1.02 (10/12/2026)

- Notificación en el escritorio si otro programa ocupa el puerto 8868 (antes no arrancaba y solo quedaba en el registro).

## 1.01 (10/12/2026)

- Licencia Creative Commons BY-NC-SA 4.0, la misma que VenB: `LICENSE.md` y texto legal, pie en todas las páginas, apartado en Manuales y en los manuales.
- Las versiones nuevas se buscan solo al arrancar (antes, también cada 4 horas).

## 1.00 (10/12/2026)

- Primera versión: análisis de rutas de VenB o GPX con zonas UAS de ENAIRE, espacios naturales, zonas urbanas de OpenStreetMap y terreno MDT05 del IGN; informe en PDF con mapa, perfil, tramos y fichas de zonas.
- Manuales de usuario y de instalación en la aplicación (botón «Manuales») y en PDF.
- Actualización automática desde las Releases de GitHub.
