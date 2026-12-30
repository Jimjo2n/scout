//go:build !windows

package main

import (
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
)

func soloNube(fs.FileInfo) bool { return false }
func ocultar(*exec.Cmd)         {}
func carpetasOneDrive() []string {
	return filepath.SplitList(os.Getenv("SCOUT_RAICES"))
}
func abrirArchivo(p string) error     { return exec.Command("xdg-open", p).Start() }
func mostrarEnCarpeta(p string) error { return exec.Command("xdg-open", filepath.Dir(p)).Start() }
func abrirVentana(url string) error   { println(url); return nil }
func mensaje(s string)                { println(s) }
func instalar(string) (string, error) { return "", nil }
func desinstalar()                    {}
func rutaInstalada() string           { return "" }
