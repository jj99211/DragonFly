# DragonFly

Zonas restringidas para volar el dron a lo largo de una ruta ciclista.

DragonFly toma una ruta del planificador de [VenB](https://github.com/jj99211/VenB) o un GPX y calcula, cada 25 m, la altura máxima a la que se puede volar: zonas UAS de ENAIRE, espacios naturales y ZEPA, entorno urbano (OpenStreetMap) y terreno (MDT05 del IGN). Hace un informe en PDF con mapa, perfil, tramos y la ficha de cada zona con sus contactos.

Hay dos aplicaciones, hermanas de VenB y de [HeyOdin](https://github.com/jj99211/HeyOdin):

- **DragonFly móvil**, para Android e iPhone: dice si puedes volar donde estás o a lo largo de una ruta, también sin cobertura. Se abre y se instala desde https://www.vivirenbici.es/uploads/dragonfly/.
- **DragonFly de escritorio**, para Linux: aplicación web local (Flask en `127.0.0.1:8868`) que hace el informe. Necesita VenB instalado.

**La información es orientativa**: consulta siempre [ENAIRE Drones](https://drones.enaire.es/) la víspera del vuelo.

- [Manual de usuario](dragonfly/manual/manual.md) ([PDF](dragonfly/manual/Manual_DragonFly.pdf))
- [Manual de instalación](dragonfly/manual/instalacion.md) ([PDF](dragonfly/manual/Instalacion_DragonFly.pdf))
- [Cambios](CAMBIOS.md)

## Instalar la de escritorio

Requiere el Python de VenB (`~/.venb/python/venb`).

```
./instalar.sh
```

La aplicación se actualiza sola desde las [Releases](https://github.com/jj99211/DragonFly/releases).

## Licencia

DragonFly © José A. Jiménez ([vivirenbici.es](https://www.vivirenbici.es)). Código, manuales e icono bajo [Creative Commons BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.es): ver [LICENSE.md](dragonfly/LICENSE.md) y el texto legal en [LICENSE](LICENSE). Los datos de ENAIRE, IGN y OpenStreetMap tienen sus propias licencias.
