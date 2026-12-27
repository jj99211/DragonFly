# Manual de usuario de DragonFly

DragonFly © José A. Jiménez ([vivirenbici.es](https://www.vivirenbici.es)). Licencia [Creative Commons BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es).

DragonFly toma una ruta (del planificador de VenB o un GPX cualquiera) y te dice, kilómetro a kilómetro, **hasta qué altura puedes volar el dron**, dónde está prohibido y qué avisos hay (zona urbana, espacio natural, vuelo fotográfico, aeromodelismo). El resultado es un informe en PDF con mapa, perfil, tabla de tramos y la ficha de cada zona con sus contactos.

El documento es **orientativo**. La víspera del vuelo consulta siempre ENAIRE Drones (NOTAM y zonas temporales).

## 1. Abrir y cerrar

- Abre DragonFly con el icono de la libélula del escritorio o del menú de aplicaciones. Se abre una página en el navegador (`http://127.0.0.1:8868`). Si ya estaba en marcha, solo se abre la página.
- Para cerrarla, pulsa **Cerrar DragonFly** (arriba a la derecha). Cerrar la pestaña no la detiene.
- Los manuales están en el botón **Manuales** de la cabecera, en pantalla y en PDF.

## 2. Analizar una ruta

### 2.1. Una ruta de VenB

La tabla **Rutas de VenB** lista las rutas del planificador de VenB, la más reciente primero. La fecha del vuelo viene de la salida de la ruta; cámbiala si vas a volar otro día. Pulsa **Analizar**.

DragonFly solo lee los datos de VenB: nunca escribe en ellos.

### 2.2. Otro track (GPX)

En **Otro track (GPX)** elige el fichero, ponle un nombre (si no, se usa el del fichero) y la fecha del vuelo, y pulsa **Analizar**. El GPX se guarda en `DragonFly-datos/entrada/`.

### 2.3. La fecha del vuelo

Sirve para dos cosas:

- el **plazo de comunicación en zona urbana**: el último día es la fecha del vuelo menos 5 días naturales;
- las **zonas temporales**: una zona con fechas de validez que no incluyen el día del vuelo no se tiene en cuenta.

### 2.4. Mientras analiza

Se ve el progreso paso a paso: terreno, zonas de ENAIRE, espacios naturales, zonas urbanas y el informe. La primera vez en una zona tarda más, porque se descarga el modelo del terreno del IGN; después queda en la caché. La consulta de zonas urbanas (OpenStreetMap) puede tardar varios minutos en rutas largas.

## 3. El informe

Al terminar se abre la página del informe:

- **Resumen**: kilómetros en los que puedes volar hasta 120 m, con techo menor y prohibidos o con coordinación; tramos **prohibidos de hecho**; zona urbana con la fecha límite de comunicación; espacios naturales; vuelo fotográfico.
- **Mapa** y **perfil**. En el perfil, sobre el terreno (gris), la franja de color llega a la altitud máxima permitida en cada punto.
- **Tramos**: para cada tramo, el terreno, el techo sobre el suelo, la situación y la zona que lo limita.
- **Avisos por tramos**: en una tabla aparte, los km con zona urbana, espacio natural, vuelo fotográfico (CECAF) o aeromodelismo. No cambian el techo.
- Botones: **Ver el PDF** (en el navegador), **Abrir en el escritorio** (con el visor de PDF), **Abrir la carpeta** y **Volver**.

El PDF añade la ficha de cada zona que cruza la ruta: la regla aplicada, el cálculo del techo, los contactos para coordinar y el texto de ENAIRE.

Los informes hechos se listan en la página de inicio (**Informes hechos**) y se guardan en `DragonFly-datos/informes/AAAAMMDD_<ruta>/` (PDF, `mapa.svg`, `perfil.svg` y `analisis.json`). Si analizas otra vez la misma ruta con la misma fecha, el informe se sustituye.

## 4. Cómo se calcula

El track se remuestrea cada 25 m. En cada punto se toman todas las zonas que lo contienen y el **techo neto** es el menor de todos ellos y del límite de 120 m de la categoría abierta.

### 4.1. Zonas aeronáuticas (ENAIRE)

1. Si el texto de la zona dice «altura máxima de N m» (ATZ, CTR, FIZ, TMA, CTA), el techo es N m sobre el suelo, siempre que la zona empiece a menos de 120 m sobre él (ver más abajo).
2. Si la zona empieza a una altura (`lower` > 0) y el texto da el punto de referencia del aeródromo (X m, o en pies, que se pasan a metros), el techo absoluto es X + lower (m sobre el nivel del mar). El margen es ese techo menos el terreno; si es 0 o menos, el vuelo está **prohibido de hecho**. Algunos aeródromos y helipuertos no tienen publicada su altitud: se estima con la del terreno en el centro de la zona (error habitual, menos de 10 m), el informe lo indica y nunca se da más altura que `lower` sobre el suelo.
3. Si la zona empieza a una altura sin referencia, el techo es esa altura sobre el suelo (o sobre el nivel del mar si es AMSL).
4. Si la zona empieza en el suelo (`lower` = 0), está **prohibido salvo coordinación o permiso**.

Las zonas de vuelo fotográfico (CECAF) y de aeromodelismo son avisos, no techos. Una zona cuyo límite superior (AMSL) queda bajo el terreno no se aplica. 

Tampoco se aplica un espacio aéreo controlado que empieza a 120 m o más sobre el suelo, porque el dron no llega a él, aunque su texto diga «altura máxima de 60 m»: la zona es el volumen de ese espacio aéreo (RD 517/2024, art. 42.1). En los TMA divididos en sectores (Madrid, Valencia, Galicia…) se usa el límite inferior del sector de cada punto. Por ejemplo, en Orgaz (Toledo) el TMA de Madrid empieza a 6500 ft (1981 m), unos 1130 m sobre el suelo, y se puede volar hasta 120 m; en el centro de Madrid limitan el CTR y los aeródromos. El informe lista estas zonas en «Zonas que empiezan por encima de 120 m». Si no se pueden consultar los sectores, se aplican los 60 m y se avisa.

### 4.2. Avisos

- **Espacios naturales y ZEPA** (datos no AIP): no prohíben el vuelo, pero puede haber normativa medioambiental. El informe da el gestor.
- **Zona urbana**: núcleos, polígonos y parques de OpenStreetMap a menos de 50 m del track. Hay que comunicar el vuelo al Ministerio del Interior con **5 días naturales** de antelación. El informe da el último día y avisa si el plazo ya ha vencido. Si la consulta falla, el informe dice en qué km no se han podido comprobar las zonas urbanas.

## 5. Fuentes

- Zonas UAS de ENAIRE (infraestructuras, aeronáuticas y entorno urbano).
- Sectores de los TMA y CTA de ENAIRE, con su límite inferior.
- Espacios naturales y ZEPA de ENAIRE (datos no AIP).
- Zonas urbanas: OpenStreetMap (Overpass). Si en los ajustes de VenB hay un servidor propio, se usa solo ese; si no responde, el informe avisa.
- Terreno: MDT05 del IGN. Si la ruta pide demasiadas teselas o no hay dato, se usa la altitud del GPX.
- Mapa de fondo: IGN Base.

Hace falta conexión a internet para analizar. Las descargas se guardan en `DragonFly-datos/cache/`.

## 6. Versiones nuevas

DragonFly busca versiones nuevas en GitHub cada vez que arranca. Si hay una, aparece un aviso en la cabecera con el botón **Actualizar**: la descarga, comprueba que llega entera y sin alterar, se cierra, se instala y se vuelve a abrir sola. La página se recarga cuando está lista. Tus informes y la caché no se tocan.

En **Manuales** → **Versiones** ves la versión instalada y la última publicada, y puedes **Buscar ahora**.

## 7. DragonFly móvil

Una aplicación para el móvil que dice, en plena ruta y sin cobertura, si puedes volar donde estás. Se instala desde el navegador del móvil (Chrome en Android, Safari en iPhone) en **https://www.vivirenbici.es/uploads/dragonfly/**: menú del navegador → **Instalar aplicación** o **Añadir a pantalla de inicio**. Ábrela siempre desde `www.vivirenbici.es` (con «www»): es la dirección en la que VenB móvil guarda los mapas.

1. **Antes de salir, con cobertura**: si la ruta está guardada en VenB móvil en ese mismo móvil, sale abajo, en la tarjeta azul **En VenB móvil**: pulsa **Añadir** (toma la hora de salida de VenB móvil). Si no, **＋ Añadir una ruta** y elige un GPX o el archivo `.venb.json` de VenB («Llevar al móvil»). Pon la fecha del vuelo y pulsa **Descargar zonas y guardar**: descarga de ENAIRE las zonas de dron y los espacios naturales a menos de 2 km del track (unos segundos).
2. **En la ruta**: abre la ruta. El track sale coloreado como en el informe (rojo prohibido o con coordinación, naranja menos de 60 m, amarillo 60–119 m, verde 120 m). Pulsa **📍 Estoy aquí** o toca cualquier sitio del mapa: verás si puedes volar y hasta qué altura, las zonas en ese punto con sus contactos, los avisos (espacio natural, vuelo fotográfico, aeromodelismo, zonas urbanas), las zonas a menos de 1 km y lo que cambia en los 5 km siguientes de la ruta. Si el punto está en una zona de vuelo fotográfico del CECAF (Ejército del Aire), sale justo debajo del resultado el aviso **📷 Sin permiso, no grabes ni hagas fotos**: puedes volar, pero para captar imágenes o vídeo hay que pedir antes sus condiciones (cecaf@ea.mde.es). Si estás (o tocas) a más de 300 m del track, la app avisa de que estás **fuera del track** y te deja elegir: **Volar aquí en este punto** (modo sin track, con las zonas y el terreno de ese punto) o **Ir al track** (el punto más cercano de la ruta).
3. **Sin ruta: 📍 Volar aquí** (arriba en la pantalla de inicio). Con cobertura, busca tu posición y descarga lo de unos 5 km a tu alrededor: zonas de ENAIRE, altitud del terreno (MDT05 del IGN) y un mapa básico del IGN Base. En unos segundos dice si puedes volar allí. El mapa se mueve y amplía con los dedos; toca otro sitio para consultarlo (si queda fuera del círculo descargado, descarga su zona). **⌖** vuelve a tu posición. Se guardan las 6 últimas zonas, que sirven sin cobertura («Abrir sin moverme»); las más antiguas se borran solas, nunca la que rodea tu última posición. Sin cobertura, la altitud del terreno es aproximada (una rejilla de unos 125 m).
4. **La fecha del vuelo** se cambia arriba, sin conexión: las zonas temporales se recalculan.
5. **↻ Zonas** (en las rutas) vuelve a descargarlas con cobertura. Conviene hacerlo la víspera.

Cómo calcula: las mismas reglas que DragonFly de escritorio (apartado 4), sin las zonas urbanas, que no comprueba (solo avisa). La altitud del terreno es la del track: la del MDT05 en los archivos de VenB; en un GPX, la suya, salvo donde el techo depende del terreno (aeródromos y TMA), que al añadir la ruta se cambia por la del MDT05. Al consultar un punto con cobertura se usa la del MDT05 en ese punto exacto; sin cobertura y fuera del track, la del punto más cercano. Si falta la altitud y el techo depende de ella, la app dice que no se puede saber.

En las rutas, el mapa de fondo es el que **VenB móvil** guardó con esa ruta. Si la ruta no está en VenB móvil, al añadirla DragonFly móvil descarga un mapa básico del IGN en una franja estrecha a lo largo del track (unos 2 MB cada 100 km), que se borra con la ruta. Las rutas añadidas antes de la 1.06 lo descargan al pulsar **↻ Zonas**. Con cobertura, el detalle que falte del mapa se ve de internet (IGN u OpenTopoMap), sin guardarlo, y solo donde hay zonas de dron descargadas. Si el mapa queda fuera de lo descargado (2 km a cada lado del track, o el círculo de «Volar aquí»), sale un aviso: **allí no se ven las zonas de dron, aunque haya mapa**. Sin cobertura, si una zona no está guardada en VenB móvil (o no la tienes en VenB móvil), se ve el track sobre el **mapa base** y el aviso «Esa zona no se ha descargado en local en la aplicación de navegación de rutas». El mapa base va con la app (unos 270 KB) y está siempre debajo del fondo: la silueta de España y sus vecinos, los límites de provincia, los ríos grandes, las autovías y las poblaciones de más de 3000 habitantes, más cuanto más se amplía (Natural Earth, dominio público; poblaciones de GeoNames, CC BY 4.0). De cerca es aproximado (unos 150 m): sirve para orientarse.

Tu posición y tus rutas se quedan en el móvil: el autor no las recibe. Al descargar, ENAIRE y el IGN reciben solo la zona del mapa que se les pide. La aplicación cuenta, de forma anónima, cuántas veces se instala y se abre.

**Versiones nuevas**: se descargan solas al abrir la aplicación con cobertura. Cuando la nueva está lista, sale el aviso «Hay una versión nueva de DragonFly»: **Actualizar** la abre al momento y vuelve a la misma pantalla; con **Luego**, se usará la próxima vez que abras la aplicación.

## 8. Licencia

DragonFly, sus manuales y su icono se distribuyen bajo la licencia **Creative Commons Atribución-NoComercial-CompartirIgual 4.0 Internacional (CC BY-NC-SA 4.0)**: puedes copiarla, distribuirla y modificarla citando al autor y con esta misma licencia, pero no con fines comerciales. Tus informes y datos no forman parte de la aplicación. Los datos de ENAIRE, del IGN (CC BY 4.0) y de OpenStreetMap (ODbL) tienen sus propias licencias. El texto completo está en `LICENSE.md` y `LEGALCODE.txt`, y en **Manuales** → **Licencia**.

## 9. Problemas

- **Aviso «DragonFly no puede arrancar»**: otro programa está usando el puerto 8868. Ciérralo y vuelve a abrir DragonFly.
- **La página no se abre**: espera unos segundos y recarga. Mira `DragonFly-datos/dragonfly.log`.
- **«No se han podido comprobar las zonas urbanas»**: los servidores de OpenStreetMap estaban saturados o han rechazado la conexión. Repite el análisis más tarde; lo ya descargado queda en la caché 30 días. Solo se buscan las zonas cuyo borde pasa a menos de 80 m del track: una que contuviera la ruta entera, sin que el track la cruce, no saldría.
- **No sale una ruta de VenB**: la ruta tiene que tener un GPX en su carpeta `entrada/` del planificador.
