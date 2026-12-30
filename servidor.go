package main

import (
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"time"
)

//go:embed web/index.html
var paginaHTML []byte

//go:embed web/fuente.ttf
var fuenteTTF []byte

//go:embed web/icono.ico
var iconoICO []byte

//go:embed web/logo.svg
var logoSVG string

type servidor struct {
	exe    string
	puerto int
	clave  string
	fin    chan struct{}
	cerrar sync.Once

	mu         sync.Mutex
	raiz       string
	proyectos  map[string]*Proyecto
	resultados map[string]*Resultado
	revisado   map[string]time.Time
	viendo     string
	clientes   map[chan string]bool
	ultCliente time.Time
	nueva      string // versión ya instalada que espera reinicio
	errAct     string
	actRev     time.Time

	muEscaneo sync.Mutex
	muGuardar sync.Mutex
}

func nuevoServidor(exe string) *servidor {
	b := make([]byte, 24)
	rand.Read(b)
	return &servidor{exe: exe, clave: hex.EncodeToString(b), fin: make(chan struct{}), raiz: leerLocal().Raiz,
		proyectos: map[string]*Proyecto{}, resultados: map[string]*Resultado{}, revisado: map[string]time.Time{},
		clientes: map[chan string]bool{}, ultCliente: time.Now()}
}

func (s *servidor) url() string {
	return fmt.Sprintf("http://127.0.0.1:%d/?clave=%s", s.puerto, s.clave)
}

func (s *servidor) terminar() { s.cerrar.Do(func() { close(s.fin) }) }

func (s *servidor) avisar(m string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for c := range s.clientes {
		select {
		case c <- m:
		default:
		}
	}
}

func (s *servidor) recargar() {
	s.mu.Lock()
	raiz := s.raiz
	s.mu.Unlock()
	if raiz == "" {
		return
	}
	ps := leerProyectos(raiz)
	s.mu.Lock()
	cambio := s.raiz == raiz && !reflect.DeepEqual(ps, s.proyectos)
	if s.raiz == raiz {
		s.proyectos = ps
	}
	s.mu.Unlock()
	if cambio {
		s.avisar("cambio")
	}
}

func (s *servidor) revisar(id string) *Resultado {
	s.muEscaneo.Lock()
	defer s.muEscaneo.Unlock()
	s.mu.Lock()
	p, raiz := s.proyectos[id], s.raiz
	s.mu.Unlock()
	if p == nil {
		return nil
	}
	r := escanear(filepath.Join(raiz, filepath.FromSlash(p.Carpeta)), p.Conjuntos)
	s.mu.Lock()
	distinto := s.raiz == raiz && !reflect.DeepEqual(r, s.resultados[id])
	if s.raiz == raiz {
		s.resultados[id] = r
		s.revisado[id] = time.Now()
	}
	s.mu.Unlock()
	if distinto {
		s.avisar("cambio")
	}
	return r
}

// vigilar mantiene al día el proyecto abierto cada 15 s y el resto cada 3 min.
// Sale cuando la ventana lleva más de un minuto cerrada.
func (s *servidor) vigilar() {
	for {
		s.recargar()
		s.mu.Lock()
		if len(s.clientes) == 0 && time.Since(s.ultCliente) > time.Minute {
			s.mu.Unlock()
			s.terminar()
			return
		}
		var ids []string
		for id, p := range s.proyectos {
			esp := 3 * time.Minute
			if id == s.viendo {
				esp = 14 * time.Second
			}
			if (p.Estado != "Archivado" || id == s.viendo) && time.Since(s.revisado[id]) > esp {
				ids = append(ids, id)
			}
		}
		viendo := s.viendo
		s.mu.Unlock()
		sort.Slice(ids, func(i, j int) bool { return ids[i] == viendo && ids[j] != viendo })
		inicio := time.Now()
		for _, id := range ids {
			s.revisar(id)
			if time.Since(inicio) > 10*time.Second {
				break // el resto sigue en la próxima vuelta
			}
		}
		time.Sleep(3 * time.Second)
	}
}

func (s *servidor) actualizarSolo() {
	for {
		v, err := buscarActualizacion(s.exe, version)
		s.mu.Lock()
		s.actRev = time.Now()
		s.errAct = ""
		if err != nil {
			s.errAct = err.Error()
		}
		if v != "" {
			s.nueva = v
		}
		s.mu.Unlock()
		if v != "" {
			s.avisar("cambio")
			return
		}
		time.Sleep(6 * time.Hour)
	}
}

func responder(w http.ResponseWriter, v any, err error) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if err != nil {
		cod := http.StatusBadRequest
		if errors.Is(err, errConflict) {
			cod = http.StatusConflict
		}
		w.WriteHeader(cod)
		v = map[string]string{"error": err.Error()}
	}
	json.NewEncoder(w).Encode(v)
}

func (s *servidor) igual(c string) bool {
	return subtle.ConstantTimeCompare([]byte(c), []byte(s.clave)) == 1
}

// proteger evita que otras páginas o programas usen la aplicación: exige la
// clave de esta sesión y que la petición venga de nuestra propia página.
func (s *servidor) proteger(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		propio := fmt.Sprintf("127.0.0.1:%d", s.puerto)
		c, err := r.Cookie("clave")
		o := r.Header.Get("Origin")
		if r.Host != propio || err != nil || !s.igual(c.Value) || (o != "" && o != "http://"+propio) {
			http.Error(w, "No autorizado", http.StatusForbidden)
			return
		}
		if r.Method == "POST" && !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			http.Error(w, "Tipo no válido", http.StatusUnsupportedMediaType)
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		h(w, r)
	}
}

func leer[T any](r *http.Request) (v T, err error) {
	if json.NewDecoder(r.Body).Decode(&v) != nil {
		err = errors.New("Los datos no se pudieron leer.")
	}
	return
}

type resumen struct {
	*Proyecto
	Ultima   time.Time `json:"ultima"`
	Avisos   int       `json:"avisos"`
	Laminas  int       `json:"laminas"`
	AlDia    int       `json:"alDia"`
	Error    string    `json:"error"`
	Revisado bool      `json:"revisado"`

	PorRevisar int  `json:"porRevisar"`
	Faltan     int  `json:"faltan"`
	Sueltos    int  `json:"sueltos"`
	ConLista   bool `json:"conLista"`
}

type reciente struct {
	ID       string    `json:"id"`
	Proyecto string    `json:"proyecto"`
	Codigo   string    `json:"codigo"`
	Nombre   string    `json:"nombre"`
	Fecha    time.Time `json:"fecha"`
}

func ultimaExportacion(l *Lamina) (t time.Time) {
	for _, a := range []*Archivo{l.PDF, l.DWG} {
		if a != nil && a.Exportado.After(t) {
			t = a.Exportado
		}
	}
	return
}

func (s *servidor) rutas() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		if r.Host != fmt.Sprintf("127.0.0.1:%d", s.puerto) {
			http.Error(w, "No autorizado", http.StatusForbidden)
			return
		}
		if q := r.URL.Query().Get("clave"); q != "" && s.igual(q) {
			http.SetCookie(w, &http.Cookie{Name: "clave", Value: s.clave, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		} else if c, err := r.Cookie("clave"); err != nil || !s.igual(c.Value) {
			http.Error(w, "Esta ventana ya no está activa. Ciérrala y abre el programa desde su acceso directo.", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		strings.NewReplacer("{{NOMBRE}}", nombreApp, "{{LOGO}}", logoSVG).WriteString(w, string(paginaHTML))
	})
	m.HandleFunc("POST /mostrar", func(w http.ResponseWriter, r *http.Request) {
		if !s.igual(r.URL.Query().Get("clave")) {
			http.Error(w, "No autorizado", http.StatusForbidden)
			return
		}
		s.mu.Lock()
		s.ultCliente = time.Now()
		s.mu.Unlock()
		if abrirVentana(s.url()) == nil {
			w.Write([]byte("mostrada"))
		}
	})
	for ruta, x := range map[string]struct {
		tipo string
		b    []byte
	}{"/fuente.ttf": {"font/ttf", fuenteTTF}, "/icono.ico": {"image/x-icon", iconoICO}} {
		m.HandleFunc("GET "+ruta, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", x.tipo)
			w.Header().Set("Cache-Control", "max-age=3600")
			w.Write(x.b)
		})
	}
	m.Handle("GET /pdfjs/", http.FileServerFS(pdfjsFS))
	api := func(p string, h http.HandlerFunc) { m.HandleFunc(p, s.proteger(h)) }

	api("GET /api/estado", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		ps := []resumen{}
		recientes := []reciente{}
		for id, p := range s.proyectos {
			x := resumen{Proyecto: p}
			if q := s.resultados[id]; q != nil {
				x.Ultima, x.Avisos, x.Laminas, x.AlDia, x.Error, x.Revisado = q.Ultima, q.Avisos, q.Laminas, q.AlDia, q.Error, true
				for _, c := range q.Conjuntos {
					x.Sueltos += len(c.Avisos)
					x.ConLista = x.ConLista || len(c.Esperadas) > 0
					for _, l := range c.Laminas {
						if l.PDF == nil && l.DWG == nil {
							x.Faltan++
							continue
						}
						if len(l.Avisos) > 0 {
							x.PorRevisar++
						}
						if p.Estado != "Archivado" {
							recientes = append(recientes, reciente{id, p.Nombre, l.Codigo, l.Nombre, ultimaExportacion(l)})
						}
					}
				}
			}
			ps = append(ps, x)
		}
		v := map[string]any{"version": version, "raiz": s.raiz, "nueva": s.nueva, "errorActualizacion": s.errAct, "actualizacionRevisada": s.actRev, "repositorio": repositorio}
		raiz := s.raiz
		s.mu.Unlock()
		sort.Slice(ps, func(i, j int) bool {
			if !ps[i].Ultima.Equal(ps[j].Ultima) {
				return ps[i].Ultima.After(ps[j].Ultima)
			}
			return ps[i].Nombre < ps[j].Nombre
		})
		v["proyectos"] = ps
		sort.Slice(recientes, func(i, j int) bool { return recientes[i].Fecha.After(recientes[j].Fecha) })
		v["recientes"] = recientes[:min(2, len(recientes))]
		if raiz != "" {
			if st, err := os.Stat(raiz); err != nil || !st.IsDir() {
				v["errorRaiz"] = "No se encuentra la carpeta compartida: " + raiz
			}
		}
		responder(w, v, nil)
	})
	api("GET /api/raices", func(w http.ResponseWriter, r *http.Request) {
		con, sin := raicesPosibles()
		casa, _ := os.UserHomeDir()
		responder(w, map[string]any{"conLista": con, "otras": sin, "inicio": casa}, nil)
	})
	api("POST /api/raiz", func(w http.ResponseWriter, r *http.Request) {
		d, err := leer[struct{ Ruta string }](r)
		if err != nil {
			responder(w, nil, err)
			return
		}
		ruta := filepath.Clean(strings.Trim(strings.TrimSpace(d.Ruta), `"`))
		st, e := os.Stat(ruta)
		if e != nil || !st.IsDir() || !filepath.IsAbs(ruta) {
			responder(w, nil, errors.New("Esa carpeta no existe en esta computadora."))
			return
		}
		if err := guardarLocal(Local{ruta}); err != nil {
			responder(w, nil, err)
			return
		}
		s.mu.Lock()
		s.raiz, s.proyectos, s.resultados, s.revisado = ruta, map[string]*Proyecto{}, map[string]*Resultado{}, map[string]time.Time{}
		s.mu.Unlock()
		s.recargar()
		responder(w, map[string]bool{"ok": true}, nil)
	})
	api("GET /api/carpetas", func(w http.ResponseWriter, r *http.Request) {
		ruta := filepath.Clean(r.URL.Query().Get("ruta"))
		if !filepath.IsAbs(ruta) {
			responder(w, nil, errors.New("Ruta no válida."))
			return
		}
		es, err := os.ReadDir(ruta)
		if err != nil {
			responder(w, nil, errors.New("No se pudo leer esa carpeta."))
			return
		}
		subs := []string{}
		for _, e := range es {
			if e.IsDir() && !strings.HasPrefix(e.Name(), ".") && !strings.HasPrefix(e.Name(), "$") && e.Name() != carpetaDatos {
				subs = append(subs, e.Name())
			}
		}
		padre := filepath.Dir(ruta)
		if padre == ruta {
			padre = ""
		}
		responder(w, map[string]any{"ruta": ruta, "padre": padre, "carpetas": subs, "sep": string(filepath.Separator)}, nil)
	})
	api("GET /api/detectar", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		raiz := s.raiz
		ya := map[string]bool{}
		for _, p := range s.proyectos {
			ya[strings.ToLower(p.Carpeta)] = true
		}
		s.mu.Unlock()
		out := []Detectado{}
		if raiz != "" {
			for _, d := range detectar(raiz) {
				if !ya[strings.ToLower(d.Carpeta)] {
					out = append(out, d)
				}
			}
		}
		responder(w, out, nil)
	})
	api("GET /api/proyecto", func(w http.ResponseWriter, r *http.Request) {
		id := r.URL.Query().Get("id")
		s.mu.Lock()
		p, q := s.proyectos[id], s.resultados[id]
		s.viendo = id
		s.mu.Unlock()
		if p == nil {
			responder(w, nil, errors.New("El proyecto ya no existe."))
			return
		}
		if q == nil {
			q = s.revisar(id)
		}
		s.mu.Lock()
		rev := s.revisado[id]
		s.mu.Unlock()
		v := *q
		if len(v.Archivos) > 3000 {
			v.Archivos, v.Truncado = v.Archivos[:3000], true
		}
		responder(w, map[string]any{"proyecto": p, "resultado": v, "total": len(q.Archivos), "revisado": rev}, nil)
	})
	api("POST /api/proyecto", func(w http.ResponseWriter, r *http.Request) {
		p, err := leer[Proyecto](r)
		if err != nil {
			responder(w, nil, err)
			return
		}
		for k, a := range p.Conjuntos {
			if len(a.Esperadas) > 0 {
				a.Esperadas = leerEsperadas(strings.Join(a.Esperadas, ","))
				p.Conjuntos[k] = a
			}
		}
		s.mu.Lock()
		raiz := s.raiz
		s.mu.Unlock()
		if raiz == "" {
			responder(w, nil, errors.New("Primero elige la carpeta compartida."))
			return
		}
		s.muGuardar.Lock()
		err = guardarProyecto(raiz, &p, usuario())
		s.muGuardar.Unlock()
		if err != nil {
			s.recargar()
			responder(w, nil, err)
			return
		}
		s.recargar()
		s.revisar(p.ID)
		responder(w, map[string]string{"id": p.ID}, nil)
	})
	api("POST /api/revisar", func(w http.ResponseWriter, r *http.Request) {
		d, err := leer[struct{ ID string }](r)
		if err == nil && s.revisar(d.ID) == nil {
			err = errors.New("El proyecto ya no existe.")
		}
		responder(w, map[string]bool{"ok": true}, err)
	})
	api("POST /api/abrir", func(w http.ResponseWriter, r *http.Request) {
		d, err := leer[struct{ ID, Rel, Modo string }](r)
		if err == nil {
			err = s.abrir(d.ID, d.Rel, d.Modo)
		}
		responder(w, map[string]bool{"ok": true}, err)
	})
	api("GET /api/mini", s.leerMini)
	api("POST /api/mini", s.guardarMini)
	api("GET /api/pdf", func(w http.ResponseWriter, r *http.Request) {
		_, completa, err := s.pdfListado(r)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, completa)
	})
	api("GET /api/buscar", func(w http.ResponseWriter, r *http.Request) {
		responder(w, s.buscar(r.URL.Query().Get("q")), nil)
	})
	api("POST /api/reiniciar", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		nueva := s.nueva
		s.mu.Unlock()
		if nueva == "" {
			responder(w, nil, errors.New("No hay una versión nueva."))
			return
		}
		responder(w, map[string]bool{"ok": true}, nil)
		go func() {
			time.Sleep(400 * time.Millisecond)
			os.Remove(archivoMarcha())
			if exec.Command(s.exe).Start() == nil {
				time.Sleep(300 * time.Millisecond)
				os.Exit(0) // sin borrar en-marcha.json: ya es de la copia nueva
			}
		}()
	})
	api("GET /api/eventos", func(w http.ResponseWriter, r *http.Request) {
		f, ok := w.(http.Flusher)
		if !ok {
			return
		}
		c := make(chan string, 4)
		s.mu.Lock()
		s.clientes[c] = true
		s.mu.Unlock()
		defer func() {
			s.mu.Lock()
			delete(s.clientes, c)
			s.ultCliente = time.Now()
			s.mu.Unlock()
		}()
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		fmt.Fprint(w, "data: hola\n\n")
		f.Flush()
		t := time.NewTicker(20 * time.Second)
		defer t.Stop()
		for {
			select {
			case m := <-c:
				fmt.Fprintf(w, "data: %s\n\n", m)
			case <-t.C:
				fmt.Fprint(w, ": sigo\n\n")
			case <-r.Context().Done():
				return
			}
			f.Flush()
		}
	})
	return m
}

var noAbrir = map[string]bool{}

func init() {
	for _, e := range strings.Fields(".exe .com .scr .pif .bat .cmd .ps1 .psm1 .vbs .vbe .js .jse .wsf .wsh .hta .msi .msp .msix .appx .appinstaller .lnk .url .reg .cpl .jar .scf .chm .hlp .inf .application .gadget .msc .library-ms .search-ms .settingcontent-ms .diagcab .iso .img .vhd .vhdx .lsp .fas .vlx .arx .py .pyw .sh .docm .xlsm .pptm .xll") {
		noAbrir[e] = true
	}
}

func (s *servidor) abrir(id, rel, modo string) error {
	s.mu.Lock()
	p, r, raiz := s.proyectos[id], s.resultados[id], s.raiz
	s.mu.Unlock()
	if p == nil {
		return errors.New("El proyecto ya no existe.")
	}
	base := filepath.Join(raiz, filepath.FromSlash(p.Carpeta))
	if rel == "" || rel == "." {
		return abrirArchivo(base)
	}
	c, ok := relSegura(rel)
	if !ok {
		return errors.New("Ruta no válida.")
	}
	completa := filepath.Join(base, filepath.FromSlash(c))
	st, err := os.Stat(completa)
	if err != nil {
		return errors.New("El archivo ya no está en la carpeta.")
	}
	if st.IsDir() {
		return abrirArchivo(completa)
	}
	if modo == "carpeta" || noAbrir[strings.ToLower(filepath.Ext(completa))] {
		return mostrarEnCarpeta(completa)
	}
	if r != nil {
		for _, a := range r.Archivos {
			if a.Rel == c {
				return abrirArchivo(completa)
			}
		}
	}
	return errors.New("El archivo no está en la lista. Actualiza y vuelve a intentarlo.")
}

type hallazgo struct {
	ID       string   `json:"id"`
	Proyecto string   `json:"proyecto"`
	Archivo  *Archivo `json:"archivo"`
}

func (s *servidor) buscar(q string) []hallazgo {
	out := []hallazgo{}
	ps := strings.Fields(sinTildes(q))
	if len(ps) == 0 {
		return out
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, r := range s.resultados {
		p := s.proyectos[id]
		if p == nil {
			continue
		}
		for _, a := range r.Archivos {
			t := sinTildes(p.Nombre + " " + p.Numero + " " + a.Nombre)
			todas := true
			for _, x := range ps {
				todas = todas && strings.Contains(t, x)
			}
			if todas {
				out = append(out, hallazgo{id, p.Nombre, a})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Archivo.Modificado.After(out[j].Archivo.Modificado) })
	if len(out) > 200 {
		out = out[:200]
	}
	return out
}

var quitaTildes = strings.NewReplacer("á", "a", "é", "e", "í", "i", "ó", "o", "ú", "u", "ü", "u", "ñ", "n")

func sinTildes(s string) string { return quitaTildes.Replace(strings.ToLower(s)) }

func usuario() string {
	u, err := user.Current()
	if err != nil {
		return ""
	}
	if u.Name != "" {
		return u.Name
	}
	return filepath.Base(strings.ReplaceAll(u.Username, `\`, "/"))
}
