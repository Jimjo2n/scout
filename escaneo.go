package main

import (
	"io/fs"
	"math"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Archivo struct {
	Nombre     string    `json:"nombre"`
	Rel        string    `json:"rel"` // relativo a la carpeta del proyecto, con "/"
	Tam        int64     `json:"tam"`
	Modificado time.Time `json:"modificado"`
	Exportado  time.Time `json:"exportado"`
	Fuente     string    `json:"fuente"` // "pdf": fecha interna; "archivo": fecha del archivo
	SoloNube   bool      `json:"soloNube"`
}

type Aviso struct {
	Tipo  string `json:"tipo"`
	Texto string `json:"texto"`
}

type Lamina struct {
	Codigo string   `json:"codigo"`
	Nombre string   `json:"nombre"`
	PDF    *Archivo `json:"pdf"`
	DWG    *Archivo `json:"dwg"`
	Avisos []Aviso  `json:"avisos"`
}

type Conjunto struct {
	Clave        string     `json:"clave"`
	Nombre       string     `json:"nombre"`
	Ubicacion    string     `json:"ubicacion"`
	Laminas      []*Lamina  `json:"laminas"`
	Avisos       []Aviso    `json:"avisos"`
	Esperadas    []string   `json:"esperadas"`
	CambioModelo *time.Time `json:"cambioModelo"`
	CambioPor    string     `json:"cambioPor"`
	Total        int        `json:"total"`
}

type Resultado struct {
	Error     string      `json:"error"`
	Ultima    time.Time   `json:"ultima"`
	UltimoArc string      `json:"ultimoArchivo"`
	Conjuntos []*Conjunto `json:"conjuntos"`
	Archivos  []*Archivo  `json:"archivos"`
	Avisos    int         `json:"avisos"`
	Laminas   int         `json:"laminas"`
	AlDia     int         `json:"alDia"`
	Truncado  bool        `json:"truncado"`
}

const maxArchivos = 60000

var (
	reCodigo = regexp.MustCompile(`^((?:[A-Z]{1,4}-)?[A-Z]{1,4}-?\d{1,3}(?:\.\d{1,3})?[A-Z]?)(?:\s*[-–_]\s*|\s+)(\S.*)$`)
	reSoloCo = regexp.MustCompile(`^(?:[A-Z]{1,4}-)?[A-Z]{1,4}-?\d{2,3}[A-Z]?$`)
	reNumDir = regexp.MustCompile(`^(\d{2,4})\s*[.\-_]\s*(.+)$`)
	rePrefNu = regexp.MustCompile(`^\d{1,3}\s*[.\-_]\s*`)
	reRango  = regexp.MustCompile(`^((?:[A-Z]{1,4}-)?[A-Z]{1,4}-?)(\d{1,3})\s*(?:-|–|\bA\b)\s*((?:[A-Z]{1,4}-)?[A-Z]{1,4}-?)?(\d{1,3})$`)
)

func separarCodigo(base string) (string, string) {
	b := strings.TrimSpace(base)
	if m := reCodigo.FindStringSubmatch(strings.ToUpper(b)); m != nil {
		// Se recorta del original para conservar mayúsculas y tildes.
		nombre := strings.TrimLeft(b[len(m[1]):], " -–_")
		return m[1], nombre
	}
	if reSoloCo.MatchString(strings.ToUpper(b)) {
		return strings.ToUpper(b), ""
	}
	return "", b
}

// leerEsperadas entiende listas como "E00-E07, T-E02, T-E03".
func leerEsperadas(s string) []string {
	var out []string
	visto := map[string]bool{}
	add := func(c string) {
		if c != "" && !visto[c] && len(out) < 500 {
			visto[c] = true
			out = append(out, c)
		}
	}
	for _, p := range strings.FieldsFunc(strings.ToUpper(s), func(r rune) bool { return r == ',' || r == ';' || r == '\n' }) {
		p = strings.TrimSpace(p)
		if m := reRango.FindStringSubmatch(p); m != nil && (m[3] == "" || m[3] == m[1]) {
			a, _ := strconv.Atoi(m[2])
			b, _ := strconv.Atoi(m[4])
			if b >= a {
				for i := a; i <= b; i++ {
					n := strconv.Itoa(i)
					for len(n) < len(m[2]) {
						n = "0" + n
					}
					add(m[1] + n)
				}
				continue
			}
		}
		add(p)
	}
	return out
}

func ignorado(nombre string) bool {
	n := strings.ToLower(nombre)
	if strings.HasPrefix(n, "~$") || strings.HasPrefix(n, ".") || n == "desktop.ini" || n == "thumbs.db" {
		return true
	}
	switch filepath.Ext(n) {
	case ".tmp", ".dwl", ".dwl2", ".bak", ".sv$", ".log", ".pcp":
		return true
	}
	return false
}

func tipoCarpeta(nombre string) string {
	switch strings.ToUpper(strings.TrimSpace(rePrefNu.ReplaceAllString(nombre, ""))) {
	case "PDF", "PDFS":
		return ".pdf"
	case "DWG", "DWGS":
		return ".dwg"
	}
	return ""
}

type claveFecha struct {
	ruta string
	tam  int64
	mod  int64
}

type cacheFechas struct {
	mu sync.Mutex
	m  map[claveFecha]time.Time // cero = el PDF no trae fecha
}

func (c *cacheFechas) obtener(ruta string, tam int64, mod time.Time, completo bool) (time.Time, bool) {
	k := claveFecha{ruta, tam, mod.UnixNano()}
	c.mu.Lock()
	t, ok := c.m[k]
	c.mu.Unlock()
	if !ok {
		t, _ = fechaPDF(ruta, completo)
		c.mu.Lock()
		c.m[k] = t
		c.mu.Unlock()
	}
	return t, !t.IsZero()
}

var fechas = &cacheFechas{m: map[claveFecha]time.Time{}}

func escanear(base string, ajustes map[string]Ajuste) *Resultado {
	r := &Resultado{Conjuntos: []*Conjunto{}, Archivos: []*Archivo{}}
	if st, err := os.Stat(base); err != nil || !st.IsDir() {
		r.Error = "No se encuentra la carpeta en esta computadora. Revisa que OneDrive la tenga sincronizada."
		return r
	}
	porDir := map[string][]*Archivo{}
	dirs := map[string]bool{".": true}
	ilegibles := 0
	filepath.WalkDir(base, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			ilegibles++
			if d != nil && d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		rel, e := filepath.Rel(base, p)
		if e != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if rel != "." && (strings.HasPrefix(d.Name(), ".") || d.Name() == carpetaDatos) {
				return fs.SkipDir
			}
			dirs[rel] = true
			return nil
		}
		if ignorado(d.Name()) {
			return nil
		}
		info, e := d.Info()
		if e != nil {
			return nil
		}
		if len(r.Archivos) >= maxArchivos {
			r.Truncado = true
			return fs.SkipAll
		}
		a := &Archivo{Nombre: d.Name(), Rel: rel, Tam: info.Size(), Modificado: info.ModTime(), Exportado: info.ModTime(), Fuente: "archivo", SoloNube: soloNube(info)}
		r.Archivos = append(r.Archivos, a)
		porDir[path.Dir(rel)] = append(porDir[path.Dir(rel)], a)
		if a.Modificado.After(r.Ultima) {
			r.Ultima, r.UltimoArc = a.Modificado, a.Rel
		}
		return nil
	})
	if ilegibles > 0 && len(r.Archivos) == 0 {
		r.Error = "No se pudo leer la carpeta."
	}

	// Un conjunto es una carpeta que contiene PDF y/o DWG.
	type par struct{ pdf, dwg string }
	pares := map[string]*par{}
	for d := range dirs {
		if t := tipoCarpeta(path.Base(d)); t != "" && d != "." {
			padre := path.Dir(d)
			if pares[padre] == nil {
				pares[padre] = &par{}
			}
			if t == ".pdf" {
				pares[padre].pdf = d
			} else {
				pares[padre].dwg = d
			}
		}
	}
	for d, as := range porDir {
		if pares[d] != nil || dentroDeTipo(d) {
			continue
		}
		for _, a := range as {
			ext := strings.ToLower(path.Ext(a.Nombre))
			cod, _ := separarCodigo(strings.TrimSuffix(a.Nombre, path.Ext(a.Nombre)))
			if cod != "" && (ext == ".pdf" || ext == ".dwg") {
				pares[d] = &par{pdf: d, dwg: d}
				break
			}
		}
	}
	for clave, p := range pares {
		aj := ajustes[clave]
		c := &Conjunto{Clave: clave, Nombre: aj.Nombre, Laminas: []*Lamina{}, Avisos: []Aviso{}, Esperadas: aj.Esperadas, CambioModelo: aj.CambioModelo, CambioPor: aj.CambioPor}
		if c.Esperadas == nil {
			c.Esperadas = []string{}
		}
		if c.Nombre == "" {
			n := path.Base(clave)
			if clave == "." {
				n = filepath.Base(base)
			}
			c.Nombre = ponerTildes.Replace(strings.TrimSpace(rePrefNu.ReplaceAllString(n, "")))
		}
		if clave != "." && path.Dir(clave) != "." {
			c.Ubicacion = strings.ReplaceAll(path.Dir(clave), "/", " / ")
		}
		var as []*Archivo
		if p.pdf == p.dwg {
			as = porDir[p.pdf]
		} else {
			for _, x := range []struct{ dir, ext, otra string }{{p.pdf, ".pdf", "DWG"}, {p.dwg, ".dwg", "PDF"}} {
				if x.dir == "" {
					continue
				}
				for _, a := range porDir[x.dir] {
					ext := strings.ToLower(path.Ext(a.Nombre))
					if (ext == ".pdf" || ext == ".dwg") && ext != x.ext {
						c.Avisos = append(c.Avisos, Aviso{"lugar", a.Nombre + " está en la carpeta " + strings.ToUpper(x.ext[1:]) + "; debería estar en " + x.otra + "."})
						continue // no cuenta como exportación vigente
					}
					as = append(as, a)
				}
			}
		}
		armarLaminas(base, c, as, p.pdf != "" && p.dwg != "")
		r.Conjuntos = append(r.Conjuntos, c)
		r.Laminas += len(c.Laminas)
		r.Avisos += c.Total
		for _, l := range c.Laminas {
			if len(l.Avisos) == 0 {
				r.AlDia++
			}
		}
	}
	sort.Slice(r.Conjuntos, func(i, j int) bool { return r.Conjuntos[i].Clave < r.Conjuntos[j].Clave })
	sort.Slice(r.Archivos, func(i, j int) bool { return r.Archivos[i].Modificado.After(r.Archivos[j].Modificado) })
	return r
}

// Las carpetas suelen escribirse sin tildes; en pantalla se muestran con ellas.
var ponerTildes = func() *strings.Replacer {
	var r []string
	for _, p := range strings.Fields("ELÉCTRIC MECÁNIC HIDRÁULIC TELEMÁTIC ARQUITECTÓNIC COORDINACIÓN ILUMINACIÓN DETECCIÓN SUPRESIÓN CLIMATIZACIÓN PLOMERÍA") {
		sin := strings.ToUpper(sinTildes(p))
		ti := func(s string) string {
			x := []rune(strings.ToLower(s))
			return strings.ToUpper(string(x[:1])) + string(x[1:])
		}
		r = append(r, sin, p, ti(sin), ti(p), strings.ToLower(sin), strings.ToLower(p))
	}
	return strings.NewReplacer(r...)
}()

func dentroDeTipo(d string) bool {
	for d != "." && d != "/" {
		if tipoCarpeta(path.Base(d)) != "" {
			return true
		}
		d = path.Dir(d)
	}
	return false
}

func armarLaminas(base string, c *Conjunto, as []*Archivo, ambos bool) {
	por := map[string]*Lamina{}
	pdfs := map[string][]*Archivo{}
	dwgs := map[string][]*Archivo{}
	for _, a := range as {
		ext := strings.ToLower(path.Ext(a.Nombre))
		if ext != ".pdf" && ext != ".dwg" {
			continue
		}
		cod, nom := separarCodigo(strings.TrimSuffix(a.Nombre, path.Ext(a.Nombre)))
		if cod == "" {
			cod, nom = "", a.Nombre
			c.Avisos = append(c.Avisos, Aviso{"nombre", a.Nombre + " no empieza con un código de lámina, como E03."})
			continue
		}
		if ext == ".pdf" {
			if !a.SoloNube {
				if t, ok := fechas.obtener(filepath.Join(base, filepath.FromSlash(a.Rel)), a.Tam, a.Modificado, true); ok {
					a.Exportado, a.Fuente = t, "pdf"
				}
			}
			pdfs[cod] = append(pdfs[cod], a)
		} else {
			dwgs[cod] = append(dwgs[cod], a)
		}
		if por[cod] == nil {
			por[cod] = &Lamina{Codigo: cod, Nombre: nom, Avisos: []Aviso{}}
		}
	}
	for cod, l := range por {
		ps := pdfs[cod]
		sort.Slice(ps, func(i, j int) bool { return ps[i].Exportado.After(ps[j].Exportado) })
		if len(ps) > 0 {
			l.PDF = ps[0]
			_, l.Nombre = separarCodigo(strings.TrimSuffix(ps[0].Nombre, path.Ext(ps[0].Nombre)))
		}
		if len(ps) > 1 {
			l.Avisos = append(l.Avisos, Aviso{"repetida", "Hay " + strconv.Itoa(len(ps)) + " PDF con el código " + cod + ". Se usa el más reciente."})
		}
		// Revit puede exportar vistas auxiliares junto a la lámina con el mismo
		// inicio de nombre; la lámina es el DWG de nombre más corto.
		ds := dwgs[cod]
		sort.Slice(ds, func(i, j int) bool {
			if len(ds[i].Nombre) != len(ds[j].Nombre) {
				return len(ds[i].Nombre) < len(ds[j].Nombre)
			}
			return ds[i].Modificado.After(ds[j].Modificado)
		})
		if len(ds) > 0 {
			l.DWG = ds[0]
			if l.PDF == nil {
				_, l.Nombre = separarCodigo(strings.TrimSuffix(ds[0].Nombre, path.Ext(ds[0].Nombre)))
			}
		}
	}
	for _, e := range c.Esperadas {
		if por[e] == nil {
			por[e] = &Lamina{Codigo: e, Avisos: []Aviso{{"falta", "Falta la lámina."}}}
		}
	}
	for _, l := range por {
		if l.PDF != nil || l.DWG != nil {
			if ambos && l.PDF == nil {
				l.Avisos = append(l.Avisos, Aviso{"falta", "Falta el PDF."})
			}
			if ambos && l.DWG == nil {
				l.Avisos = append(l.Avisos, Aviso{"falta", "Falta el DWG."})
			}
			if l.PDF != nil && l.DWG != nil {
				d := l.PDF.Exportado.Sub(l.DWG.Exportado)
				if d > 24*time.Hour {
					l.Avisos = append(l.Avisos, Aviso{"fecha", "El DWG quedó " + dias(d) + " atrás del PDF."})
				} else if d < -24*time.Hour {
					l.Avisos = append(l.Avisos, Aviso{"fecha", "El PDF quedó " + dias(-d) + " atrás del DWG."})
				}
			}
			if c.CambioModelo != nil {
				var viejos []string
				if l.PDF != nil && l.PDF.Exportado.Before(*c.CambioModelo) {
					viejos = append(viejos, "PDF")
				}
				if l.DWG != nil && l.DWG.Exportado.Before(*c.CambioModelo) {
					viejos = append(viejos, "DWG")
				}
				if len(viejos) > 0 {
					l.Avisos = append(l.Avisos, Aviso{"fecha", map[bool]string{true: "El PDF y el DWG son anteriores", false: "El " + viejos[0] + " es anterior"}[len(viejos) > 1] + " al último cambio del modelo."})
				}
			}
		}
		c.Laminas = append(c.Laminas, l)
		if len(l.Avisos) > 0 {
			c.Total++
		}
	}
	c.Total += len(c.Avisos)
	sort.Slice(c.Laminas, func(i, j int) bool { return c.Laminas[i].Codigo < c.Laminas[j].Codigo })
}

type Detectado struct {
	Numero  string `json:"numero"`
	Nombre  string `json:"nombre"`
	Cliente string `json:"cliente"`
	Carpeta string `json:"carpeta"` // relativa a la raíz
}

// detectar busca carpetas tipo "101. EDIFICIO NORTE" que tengan una carpeta de planos.
func detectar(raiz string) []Detectado {
	out := []Detectado{}
	var ir func(rel string, nivel int)
	ir = func(rel string, nivel int) {
		if nivel > 6 || len(out) >= 1000 {
			return
		}
		es, err := os.ReadDir(filepath.Join(raiz, filepath.FromSlash(rel)))
		if err != nil {
			return
		}
		if m := reNumDir.FindStringSubmatch(path.Base(rel)); m != nil {
			for _, e := range es {
				if e.IsDir() && strings.Contains(strings.ToUpper(e.Name()), "PLANOS") {
					cl := path.Base(path.Dir(rel))
					if cl == "." {
						cl = ""
					}
					out = append(out, Detectado{m[1], strings.TrimSpace(m[2]), cl, rel})
					return
				}
			}
		}
		for _, e := range es {
			if e.IsDir() && !strings.HasPrefix(e.Name(), ".") && e.Name() != carpetaDatos {
				ir(path.Join(rel, e.Name()), nivel+1)
			}
		}
	}
	ir(".", 0)
	return out
}

func dias(d time.Duration) string {
	n := int(math.Round(d.Hours() / 24))
	if n == 1 {
		return "1 día"
	}
	return strconv.Itoa(n) + " días"
}
