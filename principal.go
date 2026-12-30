package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type enMarcha struct {
	Puerto int    `json:"puerto"`
	Clave  string `json:"clave"`
}

func archivoMarcha() string { return filepath.Join(dirLocal(), "en-marcha.json") }

// yaAbierta avisa a una copia en marcha para que muestre su ventana.
func yaAbierta() bool {
	b, err := os.ReadFile(archivoMarcha())
	var e enMarcha
	if err != nil || json.Unmarshal(b, &e) != nil || e.Puerto == 0 {
		return false
	}
	c := http.Client{Timeout: 3 * time.Second}
	r, err := c.Post(fmt.Sprintf("http://127.0.0.1:%d/mostrar?clave=%s", e.Puerto, e.Clave), "application/json", nil)
	if err != nil {
		return false
	}
	defer r.Body.Close()
	t, _ := io.ReadAll(io.LimitReader(r.Body, 100))
	return r.StatusCode == 200 && string(t) == "mostrada"
}

func autoprueba() error {
	s := nuevoServidor("")
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer l.Close()
	s.puerto = l.Addr().(*net.TCPAddr).Port
	go http.Serve(l, s.rutas())
	c := http.Client{Timeout: 10 * time.Second}
	req, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/api/estado", s.puerto), nil)
	req.AddCookie(&http.Cookie{Name: "clave", Value: s.clave})
	r, err := c.Do(req)
	if err != nil {
		return err
	}
	r.Body.Close()
	if r.StatusCode != 200 {
		return fmt.Errorf("estado %d", r.StatusCode)
	}
	if !bytes.Contains(paginaHTML, []byte("</html>")) {
		return fmt.Errorf("falta la página")
	}
	return nil
}

func main() {
	probar := flag.Bool("autoprueba", false, "comprueba que el programa arranca y sale")
	portatil := flag.Bool("portatil", false, "ejecuta sin instalar")
	quitar := flag.Bool("desinstalar", false, "quita el programa de esta computadora")
	sinVentana := flag.Bool("sin-ventana", false, "no abre la ventana")
	verVersion := flag.Bool("version", false, "escribe la versión")
	flag.Parse()

	switch {
	case *verVersion:
		fmt.Println(version)
		return
	case *probar:
		if err := autoprueba(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	case *quitar:
		desinstalar()
		mensaje("El programa se quitó de esta computadora. La lista de proyectos del equipo no se tocó.")
		return
	}

	exe, _ := os.Executable()
	inst := rutaInstalada()
	if inst != "" && !*portatil && !strings.EqualFold(filepath.Clean(exe), filepath.Clean(inst)) {
		// Abrir el archivo descargado instala el programa y lo inicia, salvo que
		// lo instalado ya sea más nuevo.
		if b, err := exec.Command(inst, "--version").Output(); err != nil || masNueva(version, strings.TrimSpace(string(b))) || version == "0.0.0" {
			if _, err := instalar(exe); err != nil {
				mensaje("No se pudo instalar: " + err.Error() + "\n\nSi el programa está abierto, ciérralo y vuelve a intentarlo.")
				return
			}
		}
		exec.Command(inst).Start()
		return
	}

	if yaAbierta() {
		return
	}
	limpiarAnteriores(exe)
	go limpiarMinis()
	s := nuevoServidor(exe)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		mensaje("No se pudo iniciar: " + err.Error())
		return
	}
	s.puerto = l.Addr().(*net.TCPAddr).Port
	os.MkdirAll(dirLocal(), 0o755)
	if b, err := json.Marshal(enMarcha{s.puerto, s.clave}); err == nil {
		os.WriteFile(archivoMarcha(), b, 0o600)
	}
	defer os.Remove(archivoMarcha())
	go http.Serve(l, s.rutas())
	go s.vigilar()
	go s.actualizarSolo()
	if *sinVentana {
		fmt.Println(s.url())
	} else if err := abrirVentana(s.url()); err != nil {
		mensaje("No se pudo abrir la ventana: " + err.Error())
		return
	}
	<-s.fin
}
