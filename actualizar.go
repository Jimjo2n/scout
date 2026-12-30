package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Se fijan al compilar (ver .github/workflows/publicar.yml).
var (
	version     = "0.0.0"
	repositorio = "" // "cuenta/repo"
	urlBase     = "https://github.com"
)

type Manifiesto struct {
	Version string `json:"version"`
	SHA256  string `json:"sha256"`
	Tam     int64  `json:"tam"`
}

var (
	reVersion = regexp.MustCompile(`^\d+\.\d+\.\d+$`)
	reRepo    = regexp.MustCompile(`^[A-Za-z0-9-]+/[A-Za-z0-9._-]+$`)
)

func masNueva(a, b string) bool {
	x, y := strings.Split(a, "."), strings.Split(b, ".")
	for i := 0; i < 3 && i < len(x) && i < len(y); i++ {
		m, _ := strconv.Atoi(x[i])
		n, _ := strconv.Atoi(y[i])
		if m != n {
			return m > n
		}
	}
	return false
}

var clienteHTTP = &http.Client{Timeout: 5 * time.Minute}

func bajar(url string, max int64) ([]byte, error) {
	r, err := clienteHTTP.Get(url)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil, fmt.Errorf("respuesta %d", r.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err == nil && int64(len(b)) > max {
		err = errors.New("descarga demasiado grande")
	}
	return b, err
}

// buscarActualizacion baja la última versión publicada, comprueba su huella, la
// prueba y la deja en lugar del programa actual. Se usa desde el próximo inicio.
func buscarActualizacion(exe, actual string) (string, error) {
	if !reRepo.MatchString(repositorio) || !reVersion.MatchString(actual) || actual == "0.0.0" {
		return "", errors.New("esta copia no tiene un repositorio configurado")
	}
	b, err := bajar(urlBase+"/"+repositorio+"/releases/latest/download/version.json", 1<<16)
	if err != nil {
		return "", err
	}
	var m Manifiesto
	if err := json.Unmarshal(b, &m); err != nil || !reVersion.MatchString(m.Version) || len(m.SHA256) != 64 {
		return "", errors.New("version.json no es válido")
	}
	if !masNueva(m.Version, actual) {
		return "", nil
	}
	b, err = bajar(urlBase+"/"+repositorio+"/releases/download/v"+m.Version+"/"+nombreExe, 200<<20)
	if err != nil {
		return "", err
	}
	h := sha256.Sum256(b)
	if !strings.EqualFold(hex.EncodeToString(h[:]), m.SHA256) {
		return "", errors.New("la descarga no coincide con su huella")
	}
	nuevo := filepath.Join(filepath.Dir(exe), "nuevo-"+m.Version+filepath.Ext(exe))
	if err := os.WriteFile(nuevo, b, 0o755); err != nil {
		return "", err
	}
	defer os.Remove(nuevo)
	// Una versión que no arranca no debe reemplazar a la que funciona.
	cmd := exec.Command(nuevo, "--autoprueba")
	ocultar(cmd)
	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("la versión nueva no arranca: %w", err)
	}
	fin := make(chan error, 1)
	go func() { fin <- cmd.Wait() }()
	select {
	case err = <-fin:
	case <-time.After(60 * time.Second):
		cmd.Process.Kill()
		<-fin
		err = errors.New("no respondió")
	}
	if err != nil {
		return "", fmt.Errorf("la versión nueva falló su prueba: %w", err)
	}
	// Windows permite renombrar un programa en uso, no sobrescribirlo.
	viejo := filepath.Join(filepath.Dir(exe), fmt.Sprintf("anterior-%d%s", time.Now().UnixNano(), filepath.Ext(exe)))
	if err := os.Rename(exe, viejo); err != nil {
		return "", err
	}
	if err := os.Rename(nuevo, exe); err != nil {
		os.Rename(viejo, exe)
		return "", err
	}
	return m.Version, nil
}

func limpiarAnteriores(exe string) {
	for _, p := range []string{"anterior-*", "nuevo-*"} {
		vs, _ := filepath.Glob(filepath.Join(filepath.Dir(exe), p+filepath.Ext(exe)))
		for _, v := range vs {
			os.Remove(v)
		}
	}
}
