package main

import (
	"bytes"
	"compress/zlib"
	"encoding/hex"
	"io"
	"os"
	"regexp"
	"strconv"
	"time"
	"unicode/utf16"
)

var (
	reInfoFecha = regexp.MustCompile(`/CreationDate\s*(\((?s:.{0,80}?)\)|<[0-9A-Fa-f\s]{0,200}>)`)
	reXMPFecha  = regexp.MustCompile(`(?:<xmp:CreateDate>|xmp:CreateDate=["'])\s*([0-9T:+\-.Z]{10,35})`)
	reObjStm    = regexp.MustCompile(`/Type\s*/ObjStm`)
	reFechaPDF  = regexp.MustCompile(`(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?\s*([Zz+\-])?(\d{2})?'?(\d{2})?`)
)

const maxPDF = 120 << 20

// fechaPDF devuelve la fecha de creación guardada dentro del PDF, que es el
// momento en que se exportó. Con completo=false solo lee el inicio y el final.
func fechaPDF(ruta string, completo bool) (time.Time, bool) {
	f, err := os.Open(ruta)
	if err != nil {
		return time.Time{}, false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.Size() == 0 {
		return time.Time{}, false
	}
	const trozo = 512 << 10
	if st.Size() > 2*trozo {
		b := make([]byte, 2*trozo)
		n1, _ := f.ReadAt(b[:trozo], 0)
		n2, _ := f.ReadAt(b[trozo:], st.Size()-trozo)
		if t, ok := buscarFecha(append(b[:n1:n1], b[trozo:trozo+n2]...)); ok {
			return t, true
		}
		if !completo || st.Size() > maxPDF {
			return time.Time{}, false
		}
	}
	b, err := io.ReadAll(io.NewSectionReader(f, 0, st.Size()))
	if err != nil {
		return time.Time{}, false
	}
	return buscarFecha(b)
}

func buscarFecha(b []byte) (time.Time, bool) {
	if t, ok := fechaInfo(b); ok {
		return t, true
	}
	// Desde PDF 1.5 la ficha del documento puede ir comprimida en un ObjStm.
	for _, m := range reObjStm.FindAllIndex(b, 400) {
		resto := b[m[1]:]
		i := bytes.Index(resto, []byte("stream"))
		if i < 0 || i > 2000 {
			continue
		}
		datos := bytes.TrimLeft(resto[i+6:], "\r\n")
		z, err := zlib.NewReader(bytes.NewReader(datos))
		if err != nil {
			continue
		}
		out, _ := io.ReadAll(io.LimitReader(z, 4<<20))
		z.Close()
		if t, ok := fechaInfo(out); ok {
			return t, true
		}
	}
	if ms := reXMPFecha.FindAllSubmatch(b, -1); len(ms) > 0 {
		s := string(ms[len(ms)-1][1])
		for _, f := range []string{time.RFC3339, "2006-01-02T15:04:05", "2006-01-02T15:04Z07:00"} {
			if t, err := time.ParseInLocation(f, s, time.Local); err == nil {
				return validar(t)
			}
		}
	}
	return time.Time{}, false
}

func fechaInfo(b []byte) (time.Time, bool) {
	ms := reInfoFecha.FindAllSubmatch(b, -1)
	for i := len(ms) - 1; i >= 0; i-- {
		v := ms[i][1]
		crudo := v[1 : len(v)-1]
		if v[0] == '<' {
			d, err := hex.DecodeString(string(bytes.Join(bytes.Fields(crudo), nil)))
			if err != nil {
				continue
			}
			crudo = d
		}
		if len(crudo) > 2 && crudo[0] == 0xfe && crudo[1] == 0xff {
			var u []uint16
			for j := 2; j+1 < len(crudo); j += 2 {
				u = append(u, uint16(crudo[j])<<8|uint16(crudo[j+1]))
			}
			crudo = []byte(string(utf16.Decode(u)))
		}
		if t, ok := leerFechaPDF(string(crudo)); ok {
			return t, true
		}
	}
	return time.Time{}, false
}

func leerFechaPDF(s string) (time.Time, bool) {
	m := reFechaPDF.FindStringSubmatch(s)
	if m == nil {
		return time.Time{}, false
	}
	n := func(i int) int { v, _ := strconv.Atoi(m[i]); return v }
	loc := time.Local
	switch m[7] {
	case "Z", "z":
		loc = time.UTC
	case "+", "-":
		seg := n(8)*3600 + n(9)*60
		if m[7] == "-" {
			seg = -seg
		}
		loc = time.FixedZone("", seg)
	}
	mes, dia := n(2), n(3)
	if mes < 1 || mes > 12 || dia < 1 || dia > 31 {
		return time.Time{}, false
	}
	return validar(time.Date(n(1), time.Month(mes), dia, n(4), n(5), n(6), 0, loc))
}

func validar(t time.Time) (time.Time, bool) {
	if t.Year() < 1995 || t.After(time.Now().Add(48*time.Hour)) {
		return time.Time{}, false
	}
	return t, true
}
