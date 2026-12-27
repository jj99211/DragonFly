# Manual de instalación de DragonFly

DragonFly © José A. Jiménez ([vivirenbici.es](https://www.vivirenbici.es)). Licencia [Creative Commons BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es).

DragonFly es una aplicación web local: un pequeño servidor en Python (Flask) que solo escucha en `127.0.0.1:8868` y se usa desde el navegador. Funciona en Linux.

## 1. Requisitos

- Linux con escritorio (probado en KDE Plasma sobre Wayland).
- El Python de VenB en `~/.venb/python/venb`, con flask, shapely 2, numpy, matplotlib, reportlab, Pillow y markdown. DragonFly no instala su propio Python.
- `rsync` y un navegador.
- Conexión a internet para analizar rutas.

## 2. Instalar o actualizar

Desde la carpeta del código (`DragonFly-app/`):

```
./instalar.sh
```

El instalador:

- copia el programa en `/ARCHIVOS/14_APLICACIONES/DragonFly/DragonFly/`;
- crea `/ARCHIVOS/14_APLICACIONES/DragonFly/DragonFly-datos/` si no existe (los datos nunca se tocan);
- crea el lanzador `DragonFly.desktop` en el menú de aplicaciones y en el Escritorio, con el icono de la libélula.

Para actualizar a mano, basta con volver a ejecutarlo. Normalmente no hace falta: la aplicación se actualiza sola desde las Releases de GitHub (botón **Actualizar** en la cabecera cuando hay una versión nueva).

## 3. Carpetas

| Carpeta | Contenido |
|---|---|
| `DragonFly/` | El programa. |
| `DragonFly-datos/informes/` | Un informe por carpeta `AAAAMMDD_<ruta>`. |
| `DragonFly-datos/entrada/` | Los GPX subidos. |
| `DragonFly-datos/cache/` | Teselas del MDT05, del mapa del IGN y respuestas de OpenStreetMap. |
| `DragonFly-datos/dragonfly.log` | Registro del servidor. |

La variable de entorno `DRAGONFLY_DATOS` cambia la carpeta de datos (útil para pruebas).

## 4. Arrancar a mano

```
/ARCHIVOS/14_APLICACIONES/DragonFly/DragonFly/dragonfly.sh
```

## 5. Puerto

DragonFly usa el puerto 8868, solo en `127.0.0.1` (no se ve desde la red). No coincide con VenB (8877), VenB Rutas (8878), EuroCHACEL (8791) ni WebPEC (8765). Si otro programa lo ocupa, DragonFly no arranca y lo avisa con una notificación en el escritorio; se puede cambiar en `PUERTO` de `config.py`.

## 6. Desinstalar

Borra `/ARCHIVOS/14_APLICACIONES/DragonFly/` (con los datos, si ya no los quieres) y los ficheros `DragonFly.desktop` del Escritorio y de `~/.local/share/applications`.

## 7. Publicar una versión (desarrollo)

1. Sube `VERSION` en `dragonfly/config.py` y anota los cambios en `CAMBIOS.md`.
2. Haz commit.
3. Ejecuta `scripts/publicar.sh`: genera los manuales en PDF, crea el ZIP `DragonFly-X.YZ.zip`, etiqueta `vX.YZ` y crea la Release en GitHub con el ZIP y los manuales. Las instalaciones la verán la próxima vez que arranquen.

## 8. Manuales en PDF

Los PDF de los manuales se generan desde estos mismos textos con Google Chrome sin ventana:

```
scripts/manuales.sh
```

Hay que ejecutarlo en cada versión antes de etiquetarla.

## 9. DragonFly móvil (desarrollo)

El código está en `movil/` (`motor.js` tiene las reglas de `zonas.py` y `analisis.py`: si cambia una, hay que cambiar la otra).

- Comprobar que los dos motores coinciden: `~/.venb/python/venb/bin/python scripts/probar_motor.py <ruta.gpx> [AAAA-MM-DD]` (debe decir «IGUALES»).
- ZIP para el blog: `scripts/movil.sh` → `DragonFly-movil-X.YZ.zip` junto a `DragonFly-app/`, con la carpeta `dragonfly/`. En Plesk, súbelo a `uploads/` del sitio y extráelo con «Reemplazar»: queda en `https://www.vivirenbici.es/uploads/dragonfly/`.
- Después, `scripts/movil.sh comprobar` compara lo publicado con el ZIP.
- Los móviles se actualizan solos cuando cambia la versión (`sw.js`): la aplicación avisa cuando la nueva está lista (`actualizar.js`, desde la 1.16) o la usa la próxima vez que se abre.
- `instalar.js` y `actualizar.js` son comunes con HeyOdin: si se cambian, hay que copiarlos.
- Prueba local: `scripts/movil.sh local`.
