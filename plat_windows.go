//go:build windows

package main

import (
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

var (
	shell32       = syscall.NewLazyDLL("shell32.dll")
	user32        = syscall.NewLazyDLL("user32.dll")
	shellExecuteW = shell32.NewProc("ShellExecuteW")
	messageBoxW   = user32.NewProc("MessageBoxW")
)

func soloNube(i fs.FileInfo) bool {
	d, ok := i.Sys().(*syscall.Win32FileAttributeData)
	// OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS
	return ok && d.FileAttributes&(0x1000|0x40000|0x400000) != 0
}

func ocultar(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

func ptr(s string) uintptr {
	p, _ := syscall.UTF16PtrFromString(s)
	return uintptr(unsafe.Pointer(p))
}

func abrirArchivo(p string) error {
	r, _, _ := shellExecuteW.Call(0, ptr("open"), ptr(p), 0, ptr(filepath.Dir(p)), 1)
	if r == 31 {
		return fmt.Errorf("Windows no tiene un programa asociado para abrir %s.", filepath.Ext(p))
	}
	if r <= 32 {
		return fmt.Errorf("Windows no pudo abrir el archivo (código %d).", r)
	}
	return nil
}

func mostrarEnCarpeta(p string) error {
	c := exec.Command("explorer.exe")
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `explorer.exe /select,"` + p + `"`}
	return c.Start()
}

func abrirVentana(url string) error {
	for _, v := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		e := filepath.Join(os.Getenv(v), "Microsoft", "Edge", "Application", "msedge.exe")
		if _, err := os.Stat(e); err == nil && os.Getenv(v) != "" {
			if exec.Command(e, "--app="+url, "--window-size=1280,860").Start() == nil {
				return nil
			}
		}
	}
	return abrirURL(url)
}

func abrirURL(url string) error {
	r, _, _ := shellExecuteW.Call(0, ptr("open"), ptr(url), 0, 0, 1)
	if r <= 32 {
		return fmt.Errorf("código %d", r)
	}
	return nil
}

func mensaje(s string) {
	messageBoxW.Call(0, ptr(s), ptr(nombreApp), 0x40)
}

// carpetasOneDrive lee del registro las bibliotecas que OneDrive sincroniza.
func carpetasOneDrive() []string {
	var out []string
	c := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
		`[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-ItemProperty 'HKCU:\Software\SyncEngines\Providers\OneDrive\*' -ErrorAction SilentlyContinue | ForEach-Object { $_.MountPoint }`)
	ocultar(c)
	b, _ := c.Output()
	for _, l := range strings.Split(string(b), "\n") {
		l = strings.TrimSpace(strings.TrimPrefix(l, "\ufeff"))
		if st, err := os.Stat(l); l != "" && err == nil && st.IsDir() {
			out = append(out, l)
		}
	}
	for _, v := range []string{"OneDriveCommercial", "OneDrive"} {
		if d := os.Getenv(v); d != "" {
			out = append(out, d)
		}
	}
	return out
}

func rutaInstalada() string {
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", nombreApp, nombreExe)
}

func psTexto(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

func instalar(exe string) (string, error) {
	dest := rutaInstalada()
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return "", err
	}
	o, err := os.Open(exe)
	if err != nil {
		return "", err
	}
	defer o.Close()
	tmp := filepath.Join(filepath.Dir(dest), "nuevo-instalacion.exe")
	d, err := os.Create(tmp)
	if err != nil {
		return "", err
	}
	_, err = io.Copy(d, o)
	if e := d.Close(); err == nil {
		err = e
	}
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(dest); err == nil {
		viejo := filepath.Join(filepath.Dir(dest), fmt.Sprintf("anterior-%d.exe", os.Getpid()))
		if err := os.Rename(dest, viejo); err != nil {
			return "", err
		}
	}
	if err := os.Rename(tmp, dest); err != nil {
		return "", err
	}
	s := `$w=New-Object -ComObject WScript.Shell; foreach($d in 'Desktop','Programs'){ $l=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath($d)) ` + psTexto(nombreApp+".lnk") + `)); $l.TargetPath=` + psTexto(dest) + `; $l.WorkingDirectory=` + psTexto(filepath.Dir(dest)) + `; $l.Save() }`
	c := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", s)
	ocultar(c)
	c.Run() // sin accesos directos la aplicación igual funciona
	return dest, nil
}

// desinstalar quita los accesos directos y el programa. No toca la lista compartida.
func desinstalar() {
	s := `foreach($d in 'Desktop','Programs'){ Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath($d)) ` + psTexto(nombreApp+".lnk") + `) -ErrorAction SilentlyContinue }; Start-Sleep 3; Remove-Item -LiteralPath ` + psTexto(filepath.Dir(rutaInstalada())) + ` -Recurse -Force -ErrorAction SilentlyContinue`
	c := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-Command", s)
	ocultar(c)
	c.Start()
}
