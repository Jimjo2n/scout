package main

// La marca está solo aquí y en web/logo.svg, web/icono.ico, web/fuente.ttf y el
// primer bloque de colores de web/index.html. El ícono del programa se genera con:
//
//	go run github.com/akavel/rsrc@v0.10.2 -arch amd64 -ico web/icono.ico -o icono_windows_amd64.syso
//
// Cambiar estos nombres después de publicar la primera versión dejaría sin
// actualizar las copias instaladas y ocultaría la lista compartida.
const (
	nombreApp    = "Scout"
	nombreExe    = nombreApp + ".exe"
	carpetaDatos = "_SCOUT" // en la biblioteca compartida
)
