# Maintaining Scout

Every change that reaches `main` is tested on Windows and published as a new version. Installed copies look for it when they open and every 6 hours, verify its SHA-256 checksum and test it before replacing the previous one. It is used from the next start.

**Anyone who can write to `main` decides what runs on the team's computers.** Protect the account with two-step verification.

- **Changing the owner:** on GitHub, Settings › Transfer ownership. Installed copies follow the redirect, as long as nobody creates another repository at the old address.
- **Private or deleted repository:** the program keeps working but stops updating.
- **Going back:** revert the change in `main`. A new version is published with the previous code.
- **Changing only documents:** add `[skip ci]` to the commit message so no version is published.
- **Do not rename** `Scout.exe`, `version.json`, `_SCOUT` or `web/`. Installed copies depend on them.

## Working on the code

The current version needs Go 1.25 or later:

```
go test .
go run . --portatil
```

| File | Contents |
| --- | --- |
| `escaneo.go` | Reads folders, sheets and warnings |
| `pdffecha.go` | Export date of the PDFs |
| `datos.go` | Shared list and settings of each computer |
| `actualizar.go` | Automatic updates |
| `servidor.go`, `web/` | App window |
| `miniaturas.go`, `pdfjs/` | PDF preview |
| `plat_windows.go` | Installation and Windows functions |
| `marca.go` | App name |

## Changing the animations

Every scene is code, in `assets/motion-source/scenes.js`. To preview one, open `index.html#check` from that folder in Chrome. Exporting needs Node, Playwright, Chrome and ffmpeg:

```
node assets/motion-source/render.mjs check
```
