package main

import (
	"bytes"
	"embed"
	"encoding/base64"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// PDF.js dibuja la primera página de cada PDF dentro de la ventana.
//
//go:embed pdfjs
var pdfjsFS embed.FS

const maxMiniPDF = 80 << 20

// pdfListado acepta solo PDF de la lista que ya estén en la computadora: pedir
// uno que está en la nube obligaría a OneDrive a descargarlo.
func (s *servidor) pdfListado(r *http.Request) (*Archivo, string, error) {
	id, rel := r.URL.Query().Get("id"), r.URL.Query().Get("rel")
	s.mu.Lock()
	defer s.mu.Unlock()
	p, q := s.proyectos[id], s.resultados[id]
	if p == nil || q == nil {
		return nil, "", errors.New("El proyecto ya no existe.")
	}
	for _, a := range q.Archivos {
		if a.Rel == rel && strings.EqualFold(filepath.Ext(rel), ".pdf") && !a.SoloNube && a.Tam <= maxMiniPDF {
			return a, filepath.Join(s.raiz, filepath.FromSlash(p.Carpeta), filepath.FromSlash(rel)), nil
		}
	}
	return nil, "", errors.New("El PDF no está disponible.")
}

func dirMinis() string { return filepath.Join(dirLocal(), "miniaturas") }

func archivoMini(a *Archivo, completa string) string {
	return filepath.Join(dirMinis(), huella([]byte(completa+a.Modificado.UTC().String()))+".jpg")
}

func (s *servidor) leerMini(w http.ResponseWriter, r *http.Request) {
	a, c, err := s.pdfListado(r)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	b, err := os.ReadFile(archivoMini(a, c))
	if err != nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Write(b)
}

func (s *servidor) guardarMini(w http.ResponseWriter, r *http.Request) {
	a, c, err := s.pdfListado(r)
	var b []byte
	if err == nil {
		var d struct{ Datos string }
		if d, err = leer[struct{ Datos string }](r); err == nil {
			b, err = base64.StdEncoding.DecodeString(d.Datos)
		}
	}
	if err == nil && !bytes.HasPrefix(b, []byte{0xff, 0xd8, 0xff}) {
		err = errors.New("La imagen no es válida.")
	}
	if err == nil {
		if err = os.MkdirAll(dirMinis(), 0o755); err == nil {
			err = os.WriteFile(archivoMini(a, c), b, 0o644)
		}
	}
	responder(w, map[string]bool{"ok": true}, err)
}

// limpiarMinis borra las miniaturas que Scout creó hace más de 90 días.
func limpiarMinis() {
	vs, _ := filepath.Glob(filepath.Join(dirMinis(), "*.jpg"))
	for _, v := range vs {
		if st, err := os.Stat(v); err == nil && time.Since(st.ModTime()) > 90*24*time.Hour {
			os.Remove(v)
		}
	}
}
