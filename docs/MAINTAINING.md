# Maintaining Scout

Every change that reaches `main` is tested on Windows and published as a new version. Installed copies look for it when they open and every 6 hours, verify its SHA-256 checksum and test it before replacing the previous one. It is used from the next start.

**Anyone who can write to `main` decides what runs on the team's computers.** Protect the account with two-step verification.

- **Changing the owner:** on GitHub, Settings › Transfer ownership. Installed copies follow the redirect, as long as nobody creates another repository at the old address.
- **Private or deleted repository:** the program keeps working but stops updating.
- **Going back:** revert the change in `main`. A new version is published with the previous code.
- **Changing only documents:** add `[skip ci]` to the commit message so no version is published.
- **Do not rename** `Scout.exe`, `version.json`, `_SCOUT` or the `--autoprueba` option. Installed copies depend on them, including those of Scout 1.0.

## Working on the code

You need Node 22, Rust and, on Windows, the C++ build tools of Visual Studio.

```
npm ci
npx tauri dev
```

To try it without touching real projects, create invented ones with `node tests/sample.mjs <folder>` and set `SCOUT_DATA` to an empty folder, so your own settings stay as they are.

| Where | Contents |
| --- | --- |
| `src-tauri/src/scan.rs`, `pdf_date.rs` | Reads folders, sheets, warnings and the export date of the PDFs |
| `src-tauri/src/store.rs` | What the team shares, in `_SCOUT` |
| `src-tauri/src/legacy.rs` | Reads the projects of Scout 1.0 |
| `src-tauri/src/local.rs` | Settings, last visit, previews and backups of each computer |
| `src-tauri/src/update.rs`, `platform.rs` | Updates, installation and Windows functions |
| `src-tauri/src/commands.rs` | What the window can ask for |
| `src/home.ts`, `project.ts`, `viewer.ts` | The three screens |
| `src/card.ts` | The project card: ready-made fields, what each project shows and the team's own fields. Shared in `_SCOUT/card.json` |
| `src/pdf.worker.ts`, `marks.ts`, `compare.ts` | PDF engine, comments and comparison |
| `src/motion.ts` | Animations, and how they are turned off |

Tests: `npm test` for the PDF engine and `cargo test` inside `src-tauri` for the rest. On every change, GitHub also installs Scout on Windows and walks through it with `tests/window.mjs`; the screenshots are kept with the run.

## Changing the animations

Every scene is code, in `assets/motion-source/scenes.js`. To preview one, open `index.html#check` from that folder in Chrome. Exporting needs Node, Playwright, Chrome and ffmpeg:

```
node assets/motion-source/render.mjs check
```
