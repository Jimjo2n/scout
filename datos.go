package main

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Los proyectos se guardan en carpetaDatos, dentro de la biblioteca compartida:
// un archivo por proyecto, para que todo el equipo vea la misma lista sin
// necesitar un servidor.

type Ajuste struct {
	Nombre       string     `json:"nombre,omitempty"`
	Esperadas    []string   `json:"esperadas,omitempty"`
	CambioModelo *time.Time `json:"cambioModelo,omitempty"`
	CambioPor    string     `json:"cambioPor,omitempty"`
}

type Proyecto struct {
	ID          string            `json:"id"`
	Numero      string            `json:"numero"`
	Nombre      string            `json:"nombre"`
	Cliente     string            `json:"cliente"`
	Estado      string            `json:"estado"`
	Responsable string            `json:"responsable"`
	Notas       string            `json:"notas"`
	ACC         string            `json:"acc"`
	Jira        string            `json:"jira"`
	Carpeta     string            `json:"carpeta"` // relativa a la raíz compartida
	Conjuntos   map[string]Ajuste `json:"conjuntos"`
	Editado     time.Time         `json:"editado"`
	EditadoPor  string            `json:"editadoPor"`

	Version string `json:"version,omitempty"` // huella del archivo leído; no se guarda
}

var (
	reID        = regexp.MustCompile(`^[a-f0-9]{12}$`)
	errConflict = errors.New("Otra persona cambió este proyecto hace un momento. Vuelve a intentarlo con los datos nuevos.")
	estados     = map[string]bool{"Activo": true, "En pausa": true, "Entregado": true, "Archivado": true}
)

func nuevoID() string {
	b := make([]byte, 6)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// relSegura acepta solo rutas que quedan dentro de la carpeta base.
func relSegura(rel string) (string, bool) {
	rel = strings.ReplaceAll(strings.TrimSpace(rel), "\\", "/")
	if rel == "" || strings.ContainsAny(rel, ":\x00") || strings.HasPrefix(rel, "/") {
		return "", false
	}
	rel = path.Clean(rel)
	if rel == ".." || strings.HasPrefix(rel, "../") {
		return "", false
	}
	return rel, true
}

func dirProyectos(raiz string) string { return filepath.Join(raiz, carpetaDatos, "proyectos") }

func huella(b []byte) string { h := sha256.Sum256(b); return hex.EncodeToString(h[:8]) }

func leerProyectos(raiz string) map[string]*Proyecto {
	out := map[string]*Proyecto{}
	es, _ := os.ReadDir(dirProyectos(raiz))
	for _, e := range es {
		if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".json") {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dirProyectos(raiz), e.Name()))
		if err != nil {
			continue
		}
		var p Proyecto
		if json.Unmarshal(b, &p) != nil || !reID.MatchString(p.ID) {
			continue
		}
		c, ok := relSegura(p.Carpeta)
		if !ok {
			continue
		}
		p.Carpeta, p.Version = c, huella(b)
		// OneDrive puede crear copias por conflicto: gana la edición más reciente.
		if v := out[p.ID]; v == nil || p.Editado.After(v.Editado) {
			out[p.ID] = &p
		}
	}
	return out
}

func enlaceValido(s string) bool {
	return s == "" || strings.HasPrefix(s, "https://")
}

func guardarProyecto(raiz string, p *Proyecto, usuario string) error {
	c, ok := relSegura(p.Carpeta)
	if !ok {
		return errors.New("La carpeta debe estar dentro de la carpeta compartida.")
	}
	p.Carpeta = c
	p.Nombre = strings.TrimSpace(p.Nombre)
	if p.Nombre == "" {
		return errors.New("Escribe el nombre del proyecto.")
	}
	p.ACC, p.Jira = strings.TrimSpace(p.ACC), strings.TrimSpace(p.Jira)
	if !enlaceValido(p.ACC) || !enlaceValido(p.Jira) {
		return errors.New("Los enlaces deben empezar con https://")
	}
	if !estados[p.Estado] {
		p.Estado = "Activo"
	}
	if p.Conjuntos == nil {
		p.Conjuntos = map[string]Ajuste{}
	}
	if p.ID == "" {
		p.ID = nuevoID()
	} else {
		if !reID.MatchString(p.ID) {
			return errors.New("Proyecto no válido.")
		}
		actual := leerProyectos(raiz)[p.ID]
		if actual == nil {
			return errors.New("El proyecto ya no existe.")
		}
		if actual.Version != p.Version {
			return errConflict
		}
	}
	p.Version, p.Editado, p.EditadoPor = "", time.Now(), usuario
	if err := os.MkdirAll(dirProyectos(raiz), 0o755); err != nil {
		return err
	}
	return escribirJSON(filepath.Join(dirProyectos(raiz), p.ID+".json"), p)
}

func escribirJSON(ruta string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmp := ruta + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		return err
	}
	if err := os.Rename(tmp, ruta); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}

type Local struct {
	Raiz string `json:"raiz"`
}

func dirLocal() string {
	if d := os.Getenv("SCOUT_DATOS"); d != "" {
		return d
	}
	d, err := os.UserCacheDir() // %LOCALAPPDATA% en Windows
	if err != nil {
		d = os.TempDir()
	}
	return filepath.Join(d, nombreApp)
}

func leerLocal() (l Local) {
	b, err := os.ReadFile(filepath.Join(dirLocal(), "ajustes.json"))
	if err == nil {
		json.Unmarshal(b, &l)
	}
	return
}

func guardarLocal(l Local) error {
	if err := os.MkdirAll(dirLocal(), 0o755); err != nil {
		return err
	}
	return escribirJSON(filepath.Join(dirLocal(), "ajustes.json"), l)
}

// raicesPosibles propone carpetas compartidas: primero las que ya tienen la
// lista del equipo, después las que OneDrive sincroniza.
func raicesPosibles() (con, sin []string) {
	visto := map[string]bool{}
	for _, m := range carpetasOneDrive() {
		if m == "" || visto[strings.ToLower(m)] {
			continue
		}
		visto[strings.ToLower(m)] = true
		if es(m) {
			con = append(con, m)
			continue
		}
		halladas := false
		subs, _ := os.ReadDir(m)
		for _, s := range subs {
			if s.IsDir() && es(filepath.Join(m, s.Name())) {
				con = append(con, filepath.Join(m, s.Name()))
				halladas = true
			}
		}
		if !halladas {
			sin = append(sin, m)
		}
	}
	return
}

func es(dir string) bool {
	st, err := os.Stat(dirProyectos(dir))
	return err == nil && st.IsDir()
}
