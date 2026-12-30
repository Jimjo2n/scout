# Mantener Scout

Cada cambio que llega a `main` se prueba en Windows y se publica como versión nueva. Las copias instaladas la buscan al abrir y cada 6 horas, comprueban su huella SHA-256 y la prueban antes de reemplazar la anterior. Se usa desde el siguiente inicio.

**Quien pueda escribir en `main` decide qué se ejecuta en las computadoras del equipo.** Protege la cuenta con verificación en dos pasos.

- **Cambiar de responsable:** en GitHub, Settings › Transfer ownership. Las copias instaladas siguen la redirección, siempre que nadie cree otro repositorio con la dirección anterior.
- **Repositorio privado o borrado:** el programa sigue funcionando, pero deja de actualizarse.
- **Volver atrás:** revierte el cambio en `main`. Se publica una versión nueva con el código anterior.
- **No cambies de nombre** `Scout.exe`, `version.json`, `_SCOUT` ni `web/`. Las copias instaladas dependen de ellos.

## Trabajar en el código

Hace falta Go 1.25 o posterior:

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

## Cambiar las animaciones

Cada escena es código, en `assets/fuente-motion/escenas.js`. Para verla, abre `index.html#revisa` en Chrome desde esa carpeta. Para exportarla hacen falta Node, Playwright, Chrome y ffmpeg:

```
node assets/fuente-motion/producir.mjs revisa
```
