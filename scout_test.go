package main

import (
	"bytes"
	"compress/zlib"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"time"
)

func pdf(fecha string) []byte { return []byte("%PDF-1.4\n<</CreationDate (" + fecha + ")>>\n%%EOF") }

func poner(t *testing.T, base, rel string, b []byte, m time.Time) {
	t.Helper()
	p := filepath.Join(base, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, b, 0o644); err != nil {
		t.Fatal(err)
	}
	os.Chtimes(p, m, m)
}

func TestFechaPDF(t *testing.T) {
	quiero := time.Date(2026, 3, 4, 16, 20, 5, 0, time.UTC)
	var z bytes.Buffer
	w := zlib.NewWriter(&z)
	w.Write([]byte("<</CreationDate(D:20260304102005-06'00')>>"))
	w.Close()
	casos := map[string][]byte{
		"zona":       pdf("D:20260304102005-06'00'"),
		"utc":        pdf("D:20260304162005Z"),
		"utf16":      []byte("/CreationDate <FEFF" + hexUTF16("D:20260304162005Z") + ">"),
		"comprimida": append([]byte("5 0 obj <</Type/ObjStm/Filter/FlateDecode>>stream\r\n"), z.Bytes()...),
		"xmp":        []byte("<xmp:CreateDate>2026-03-04T10:20:05-06:00</xmp:CreateDate>"),
		"grande":     append(append(bytes.Repeat([]byte("x"), 2<<20), pdf("D:20260304162005Z")...), bytes.Repeat([]byte("y"), 2<<20)...),
	}
	for n, b := range casos {
		p := filepath.Join(t.TempDir(), "a.pdf")
		os.WriteFile(p, b, 0o644)
		if g, ok := fechaPDF(p, true); !ok || !g.Equal(quiero) {
			t.Errorf("%s: %v %v", n, g, ok)
		}
	}
	for _, b := range [][]byte{pdf("D:20269904"), pdf(""), []byte("nada")} {
		if g, ok := buscarFecha(b); ok {
			t.Errorf("no debía leer %v", g)
		}
	}
}

func hexUTF16(s string) string {
	o := ""
	for _, c := range s {
		o += fmt.Sprintf("%04X", c)
	}
	return o
}

func TestCodigosYEsperadas(t *testing.T) {
	for in, q := range map[string][2]string{
		"E03 - PLANTA ELÉCTRICA": {"E03", "PLANTA ELÉCTRICA"}, "T-E02 - DETALLE": {"T-E02", "DETALLE"},
		"e01_Diagrama": {"E01", "Diagrama"}, "A-101 - NIVEL 1": {"A-101", "NIVEL 1"}, "E07": {"E07", ""},
		"Memoria de cálculo": {"", "Memoria de cálculo"}, "PLANTA 1": {"", "PLANTA 1"},
	} {
		if c, n := separarCodigo(in); c != q[0] || n != q[1] {
			t.Errorf("%q: %q %q", in, c, n)
		}
	}
	if g := leerEsperadas("e00-e03, T-E02\nT-E02; A-101 a A-103"); !reflect.DeepEqual(g, []string{"E00", "E01", "E02", "E03", "T-E02", "A-101", "A-102", "A-103"}) {
		t.Error(g)
	}
}

func tipos(as []Aviso) string {
	s := ""
	for _, a := range as {
		s += a.Tipo + " "
	}
	return strings.TrimSpace(s)
}

func TestEscaneo(t *testing.T) {
	b := t.TempDir()
	dia := time.Date(2026, 5, 10, 12, 0, 0, 0, time.UTC)
	e := "03. PLANOS/01. AVANCE/02. ELECTRICO/"
	poner(t, b, e+"PDF/E00 - PORTADA.pdf", pdf("D:20260510120000Z"), dia)
	poner(t, b, e+"DWG/E00 - PORTADA.dwg", nil, dia)
	poner(t, b, e+"DWG/E00 - PORTADA-Vista de dibujo.dwg", nil, dia.Add(time.Hour))
	poner(t, b, e+"PDF/E01 - DIAGRAMA.pdf", pdf("D:20260501120000Z"), dia) // copiado después de exportarse
	poner(t, b, e+"DWG/E01 - DIAGRAMA.dwg", nil, dia)
	poner(t, b, e+"PDF/E02 - LUCES.pdf", pdf("D:20260510120000Z"), dia)
	poner(t, b, e+"DWG/E02 - LUCES.pdf", nil, dia)
	poner(t, b, e+"PDF/ANTERIORES/E00 - PORTADA.pdf", nil, dia)
	poner(t, b, e+"PDF/~$x.pdf", nil, dia.Add(99*time.Hour))
	poner(t, b, "01. INFO/acta.docx", nil, dia.Add(2*time.Hour))
	clave := strings.TrimSuffix(e, "/")
	r := escanear(b, map[string]Ajuste{clave: {Esperadas: []string{"E00", "E03"}}})
	if len(r.Conjuntos) != 1 || r.Conjuntos[0].Nombre != "ELECTRICO" || r.UltimoArc != "01. INFO/acta.docx" {
		t.Fatalf("%+v", r)
	}
	c := r.Conjuntos[0]
	q := map[string]string{"E00": "", "E01": "fecha", "E02": "falta", "E03": "falta"}
	if len(c.Laminas) != 4 || tipos(c.Avisos) != "lugar" || c.Total != 4 {
		t.Fatalf("%d %v %d", len(c.Laminas), c.Avisos, c.Total)
	}
	for _, l := range c.Laminas {
		if tipos(l.Avisos) != q[l.Codigo] {
			t.Errorf("%s: %v", l.Codigo, l.Avisos)
		}
	}
	if l := c.Laminas[1]; l.PDF.Fuente != "pdf" || l.PDF.Exportado.Day() != 1 {
		t.Errorf("%+v", l.PDF)
	}
	cambio := dia.Add(time.Hour)
	r = escanear(b, map[string]Ajuste{clave: {CambioModelo: &cambio}})
	if tipos(r.Conjuntos[0].Laminas[0].Avisos) != "fecha" {
		t.Error("debía quedar anterior al modelo")
	}
	if escanear(filepath.Join(b, "no"), nil).Error == "" {
		t.Error("debía avisar que falta la carpeta")
	}
}

func TestDetectarYGuardar(t *testing.T) {
	r := t.TempDir()
	os.MkdirAll(filepath.Join(r, "CLIENTE UNO", "101. EDIFICIO NORTE", "03. PLANOS", "01. AVANCE"), 0o755)
	os.MkdirAll(filepath.Join(r, "CLIENTE UNO", "102. SIN NADA"), 0o755)
	d := detectar(r)
	if len(d) != 1 || d[0] != (Detectado{"101", "EDIFICIO NORTE", "CLIENTE UNO", "CLIENTE UNO/101. EDIFICIO NORTE"}) {
		t.Fatal(d)
	}
	p := &Proyecto{Nombre: "Norte", Carpeta: d[0].Carpeta}
	if err := guardarProyecto(r, p, "a"); err != nil {
		t.Fatal(err)
	}
	a, b := *leerProyectos(r)[p.ID], *leerProyectos(r)[p.ID]
	a.Notas = "uno"
	if err := guardarProyecto(r, &a, "a"); err != nil {
		t.Fatal(err)
	}
	b.Notas = "dos"
	if guardarProyecto(r, &b, "b") != errConflict {
		t.Error("debía detectar el conflicto")
	}
	for _, c := range []string{"../x", "C:/x", "/x", `..\x`, "", "a/../../x"} {
		if guardarProyecto(r, &Proyecto{Nombre: "x", Carpeta: c}, "") == nil {
			t.Error("aceptó", c)
		}
	}
	if guardarProyecto(r, &Proyecto{Nombre: "x", Carpeta: "a", ACC: "javascript:alert(1)"}, "") == nil {
		t.Error("aceptó un enlace peligroso")
	}
}

func TestServidorProtegido(t *testing.T) {
	t.Setenv("SCOUT_DATOS", t.TempDir())
	s := nuevoServidor("")
	s.puerto = 5000
	pedir := func(host, clave, origen string) int {
		q := httptest.NewRequest("GET", "/api/estado", nil)
		q.Host = host
		if clave != "" {
			q.AddCookie(&http.Cookie{Name: "clave", Value: clave})
		}
		if origen != "" {
			q.Header.Set("Origin", origen)
		}
		w := httptest.NewRecorder()
		s.rutas().ServeHTTP(w, q)
		return w.Code
	}
	h := "127.0.0.1:5000"
	if pedir(h, s.clave, "") != 200 || pedir(h, "", "") != 403 || pedir(h, "otra", "") != 403 || pedir("malo.com", s.clave, "") != 403 || pedir(h, s.clave, "https://malo.com") != 403 {
		t.Error("la protección no se comporta como debe")
	}
	if err := autoprueba(); err != nil {
		t.Error(err)
	}
}

func compilar(t *testing.T, dest, v string) {
	c := exec.Command("go", "build", "-o", dest, "-ldflags", "-X main.version="+v, ".")
	if o, err := c.CombinedOutput(); err != nil {
		t.Fatal(string(o))
	}
}

func TestActualizacion(t *testing.T) {
	t.Setenv("SCOUT_DATOS", t.TempDir())
	ext := ""
	if runtime.GOOS == "windows" {
		ext = ".exe"
	}
	d := t.TempDir()
	buena := filepath.Join(d, "buena"+ext)
	compilar(t, buena, "1.0.10")
	bb, _ := os.ReadFile(buena)
	var cuerpo []byte
	var m Manifiesto
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/a/b/releases/latest/download/version.json":
			json.NewEncoder(w).Encode(m)
		case "/a/b/releases/download/v" + m.Version + "/" + nombreExe:
			w.Write(cuerpo)
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	defer func(r, u string) { repositorio, urlBase = r, u }(repositorio, urlBase)
	repositorio, urlBase = "a/b", srv.URL
	exe := filepath.Join(d, "app"+ext)
	reset := func(c []byte, sum []byte, v string) {
		os.WriteFile(exe, []byte("actual"), 0o755)
		cuerpo = c
		h := sha256.Sum256(sum)
		m = Manifiesto{v, hex.EncodeToString(h[:]), int64(len(c))}
	}
	sigue := func() bool { b, _ := os.ReadFile(exe); return string(b) == "actual" }

	reset(bb, []byte("otra cosa"), "1.0.10")
	if _, err := buscarActualizacion(exe, "1.0.9"); err == nil || !sigue() {
		t.Error("aceptó una huella distinta")
	}
	rota := []byte("esto no es un programa")
	reset(rota, rota, "1.0.10")
	if _, err := buscarActualizacion(exe, "1.0.9"); err == nil || !sigue() {
		t.Error("instaló una versión que no arranca")
	}
	reset(bb, bb, "1.0.10")
	if v, err := buscarActualizacion(exe, "1.0.10"); v != "" || err != nil || !sigue() {
		t.Error("reinstaló la misma versión", v, err)
	}
	if v, err := buscarActualizacion(exe, "1.0.9"); v != "1.0.10" || err != nil {
		t.Fatal(v, err)
	}
	if o, _ := exec.Command(exe, "--version").Output(); strings.TrimSpace(string(o)) != "1.0.10" {
		t.Error("no quedó la versión nueva")
	}
	limpiarAnteriores(exe)
	if q, _ := filepath.Glob(filepath.Join(d, "anterior-*")); len(q) != 0 {
		t.Error("quedaron copias viejas")
	}
}
