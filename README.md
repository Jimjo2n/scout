# Scout

Recorre tus proyectos y encuentra lo que falta entregar.

Scout muestra, en una sola ventana, qué láminas tiene cada proyecto y si lo exportado está completo y al día. Es una aplicación para Windows que lee las carpetas que el equipo ya comparte por OneDrive. No necesita servidor ni permisos de administrador.

## Qué hace

- Lista los proyectos con su última modificación.
- Junta el PDF y el DWG de cada lámina en una fila, con la fecha de exportación de cada uno, y los abre con un clic.
- Marca las láminas que faltan en el set, las que quedaron más viejas que el modelo y los archivos guardados en la carpeta equivocada.
- Busca una lámina en todos los proyectos.
- Se actualiza sola desde este repositorio.

Nunca mueve, cambia ni borra archivos de los proyectos. Solo escribe en `_SCOUT`, una carpeta propia dentro de la biblioteca compartida, donde guarda la lista de proyectos.

## Instalar

1. Descarga `Scout.exe` de la [última versión](../../releases/latest).
2. Ábrelo. Si Windows muestra «Windows protegió su PC», elige **Más información** y **Ejecutar de todas formas**. Aparece porque el programa no tiene firma digital.
3. Elige la carpeta compartida. Si el equipo ya usa Scout, aparece marcada con «Ya tiene la lista del equipo».

Queda un acceso directo en el escritorio y en el menú Inicio. Para desinstalar, ejecuta `Scout.exe --desinstalar`; la lista del equipo no se borra.

## Usar

**Todos deben elegir la misma carpeta de OneDrive.** La lista vive dentro de ella y las rutas se guardan sin el nombre de usuario de Windows.

- **Agregar proyecto** propone las carpetas con nombre como `101. NOMBRE` que contienen una carpeta de planos. También se puede elegir una carpeta a mano.
- **Láminas esperadas** define qué debe tener el set, por ejemplo `E00-E07, T-E02`.
- **Anotar cambio del modelo** marca para reexportar todo lo que se exportó antes de esa fecha. Se anota a mano: Scout no lee los modelos de Revit ni ACC.

La vista **Mesa** muestra la primera página de cada PDF. Las que están solo en la nube aparecen con su código, porque verlas obligaría a descargarlas.

Scout reconoce las láminas en carpetas llamadas `PDF` y `DWG`, con nombres como `E03 - PLANTA ELÉCTRICA`. No toma en cuenta las subcarpetas de `PDF` y `DWG`.

### Qué fecha se muestra

- **PDF:** la fecha de creación guardada dentro del archivo, aunque se haya copiado después. Si no la trae o el archivo está solo en la nube, la fecha del archivo.
- **DWG:** la fecha del archivo. Cambia si alguien lo edita y lo guarda.

La información depende de OneDrive: si está en pausa, no se verán los archivos nuevos de otras personas.

## Mantener

Cada cambio que llega a `main` se prueba en Windows y se publica como versión nueva. Las copias instaladas la buscan al abrir y cada 6 horas, comprueban su huella SHA-256 y la prueban antes de reemplazar la anterior. Se usa desde el siguiente inicio.

**Quien pueda escribir en `main` decide qué se ejecuta en las computadoras del equipo.** Protege la cuenta con verificación en dos pasos.

- **Cambiar de responsable:** en GitHub, Settings › Transfer ownership. Las copias instaladas siguen la redirección, siempre que nadie cree otro repositorio con la dirección anterior.
- **Repositorio privado o borrado:** el programa sigue funcionando, pero deja de actualizarse.
- **Volver atrás:** revierte el cambio en `main`. Se publica una versión nueva con el código anterior.

Para trabajar en el código hace falta Go 1.25 o posterior:

```
go test .
go run . --portatil
```

| Archivo | Contenido |
| --- | --- |
| `escaneo.go` | Lectura de carpetas, láminas y avisos |
| `pdffecha.go` | Fecha de exportación de los PDF |
| `datos.go` | Lista compartida y ajustes de cada computadora |
| `actualizar.go` | Actualización automática |
| `servidor.go`, `web/` | Ventana de la aplicación |
| `miniaturas.go`, `pdfjs/` | Vista previa de los PDF |
| `plat_windows.go` | Instalación y funciones de Windows |
| `marca.go` | Nombre de la aplicación |

## Licencia

[GPL v3](LICENSE). La tipografía Archivo usa la [SIL Open Font License](licencias/Archivo-OFL.txt) y PDF.js, la [Apache 2.0](licencias/pdfjs-Apache-2.0.txt).
