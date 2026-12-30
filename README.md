<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/marca/logo-animado-oscuro.svg"><img src="assets/marca/logo-animado.svg" width="300" alt="Scout"></picture></p>

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/portada.png"><img src="assets/motion/portada.webp" width="1280" alt="Animación: un visor recorre una mesa llena de láminas, encuentra la que tiene la esquina roja y, al enfocarla, forma la S de Scout"></picture>

# Encuentra lo que falta antes de entregar

Scout es una aplicación de Windows para equipos que trabajan con planos. Lee las carpetas que ya comparten y muestra qué láminas están listas, cuáles quedaron atrás y cuáles faltan. No necesita servidor, cuentas nuevas ni permisos de administrador.

La idea completa es un GitHub muy sencillo para archivos de proyecto: guardar versiones, ver qué cambió, reunir los pendientes y dejar registro de lo entregado, sin aprender palabras nuevas.

> [!IMPORTANT]
> **Hoy funciona [Revisa](#revisa).** Las otras cinco funciones están diseñadas y todavía no se pueden usar. Las animaciones son ilustraciones, no grabaciones de pantalla.

| | Qué resuelve | Estado |
| --- | --- | --- |
| [**Revisa**](#revisa) | ¿Qué falta exportar y qué quedó desactualizado? | **Disponible** |
| [**Reúne**](#reúne) | ¿Qué archivos van juntos? | En camino |
| [**Compara**](#compara) | ¿Qué cambió entre dos versiones? | En camino |
| [**Anota**](#anota) | ¿Qué hay que corregir y quién lo hace? | En camino |
| [**Entrega**](#entrega) | ¿Qué se envió y cuándo? | En camino |
| [**Retoma**](#retoma) | ¿En qué quedó el proyecto? | En camino |

## Revisa

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/revisa.png"><img src="assets/motion/revisa.webp" width="1280" alt="Animación: el visor recorre ocho láminas, señala un DWG que quedó dos días atrás del PDF y una lámina sin exportar; al corregirlas, el contador pasa de 6 a 8 de 8 al día"></picture>

### Las láminas que faltan se ven de inmediato

`Disponible`

- **PDF y DWG juntos.** Cada lámina muestra la fecha de exportación de los dos archivos y los abre con un clic.
- **Lo que falta.** Escribe qué debe tener el set, por ejemplo `E00-E07`, y Scout señala lo que no está.
- **Lo que quedó atrás.** Avisa si el DWG y el PDF no coinciden, o si una lámina es anterior al último cambio que anotaste del modelo.
- **Lo que está fuera de lugar.** Encuentra archivos guardados en la carpeta equivocada.
- **Búsqueda en todos los proyectos.** Encuentra una lámina sin recordar en qué carpeta está.

Scout nunca mueve, cambia ni borra los archivos de tus proyectos. Tampoco lee el modelo de Revit: si alguien lo modifica, hay que anotarlo.

## Reúne

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/reune.png"><img src="assets/motion/reune.webp" width="1280" alt="Animación: un PDF, un modelo de Revit, un DWG y un ZIP de dos carpetas se vinculan a un mismo set; cuando el modelo cambia en su carpeta, el set lo avisa"></picture>

### Cualquier archivo, aunque viva en otra carpeta

`En camino`

Un set agrupa lo que va junto: PDF, DWG, RVT, ZIP o cualquier otro formato, desde OneDrive o desde la carpeta de ACC en tu computadora. No mueve ni copia nada. Si un archivo cambia, el set lo muestra.

## Compara

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/compara.png"><img src="assets/motion/compara.webp" width="1280" alt="Animación: se guarda una versión nueva con la nota Se movió el tablero; luego dos versiones se superponen y queda en rojo lo quitado y en azul lo agregado"></picture>

### Dos versiones, una sola mirada

`En camino`

- **Guarda una versión** y escribe en una línea qué cambió.
- **Superpón dos PDF.** Lo quitado aparece en rojo y lo agregado en azul.
- **Recupera una versión anterior,** ábrela o guárdala como copia.

## Anota

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/anota.png"><img src="assets/motion/anota.webp" width="1280" alt="Animación: sobre una lámina se dibujan una nube, una medida y un resaltado; cada marca se convierte en un pendiente con responsable y una de ellas se resuelve"></picture>

### Cada marca puede ser un pendiente

`En camino`

- **Marca el PDF** con notas, nubes, flechas, medidas y resaltados. La meta es que se puedan leer y editar también en Bluebeam y Acrobat.
- **Dale responsable.** La marca pasa a la lista de pendientes y se cierra cuando queda resuelta.
- **Edita el documento.** Ordena, une, divide y gira páginas, o rellena y firma.
- **Guarda en el mismo archivo o en otra carpeta.** Tú decides cuándo se modifica un PDF.

## Entrega

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/entrega.png"><img src="assets/motion/entrega.webp" width="1280" alt="Animación: ocho láminas entran en una caja, la caja se cierra con la fecha 23 dic y, después de confirmar, pasa a la carpeta de entregas en ACC"></picture>

### Lo que enviaste queda como lo enviaste

`En camino`

Elige un set y Scout lo congela con su fecha en un ZIP. Si va para ACC, te muestra qué va a subir y espera tu confirmación. Cada entrega queda en el registro.

## Retoma

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/retoma.png"><img src="assets/motion/retoma.webp" width="1280" alt="Animación: el visor avanza de lunes a viernes y encuentra una lámina exportada, un pendiente resuelto y un set entregado; luego aparece la ficha del proyecto"></picture>

### Vuelve al proyecto sin preguntar en qué quedó

`En camino`

El historial muestra qué cambió desde tu última visita. La ficha reúne el estado, los contactos y el próximo paso, para que otra persona pueda continuar el trabajo.

## Instalar

1. Descarga `Scout.exe` de la [última versión](../../releases/latest).
2. Ábrelo. Si Windows muestra «Windows protegió su PC», elige **Más información** y **Ejecutar de todas formas**. Aparece porque el programa no tiene firma digital.
3. Elige la carpeta compartida. **Todo el equipo debe elegir la misma.** Si alguien ya usa Scout, aparece marcada con «Ya tiene la lista del equipo».

Queda un acceso directo en el escritorio y en el menú Inicio, y Scout se actualiza solo. Para desinstalarlo, ejecuta `Scout.exe --desinstalar`; la lista del equipo no se borra.

<details>
<summary><b>Cómo reconoce los proyectos y las láminas</b></summary>

- **Proyectos:** propone las carpetas con nombre como `101. NOMBRE` que contienen una carpeta de planos. También puedes elegir una a mano.
- **Láminas:** deben estar en carpetas llamadas `PDF` y `DWG`, con nombres como `E03 - PLANTA ELÉCTRICA`. No toma en cuenta las subcarpetas de `PDF` y `DWG`.
- **Fecha del PDF:** es la de creación guardada dentro del archivo, aunque se haya copiado después. Si no la trae o el archivo está solo en la nube, usa la fecha del archivo.
- **Fecha del DWG:** es la del archivo, y cambia si alguien lo edita y lo guarda.
- **Vista previa:** muestra la primera página de cada PDF. Los que están solo en la nube aparecen con su código, porque verlos obligaría a descargarlos.
- **Dónde guarda la lista:** en `_SCOUT`, una carpeta propia dentro de la biblioteca compartida. Las rutas se guardan sin el nombre de usuario de Windows.

La información depende de OneDrive: si está en pausa, no se verán los archivos nuevos de otras personas.

</details>

## Código

La versión actual está escrita en Go. La próxima se hará en Rust, con Tauri y TypeScript. Para compilar, publicar o cambiar de responsable, consulta [Mantener Scout](docs/MANTENER.md).

## Licencia

[GPL v3](LICENSE). La tipografía Archivo usa la [SIL Open Font License](licencias/Archivo-OFL.txt) y PDF.js, la [Apache 2.0](licencias/pdfjs-Apache-2.0.txt).
