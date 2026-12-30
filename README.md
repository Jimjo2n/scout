<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-motion-dark.svg"><img src="assets/brand/logo-motion.svg" width="300" alt="Scout"></picture></p>

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/cover.png"><img src="assets/motion/cover.webp" width="1280" alt="Animation: a viewfinder moves across a table full of sheets, finds the one with a red corner and, as it frames it, the sheet turns into the Scout logo: a lookout peeking over a drawing sheet"></picture>

# Find what is missing before you deliver

Scout is a Windows app for teams that work with drawings. It reads the folders you already share and shows which sheets are ready, which fell behind and which are missing. It needs no server, no new accounts and no administrator rights.

The full idea is a very simple GitHub for project files: save versions, see what changed, keep tasks in one place and record what was delivered, without learning any new words.

> [!IMPORTANT]
> The animations are illustrations, not screen recordings. PDF tools have not been tested yet with files marked up in Bluebeam Revu or Acrobat, so keep a copy of important documents.

| | What it answers | Status |
| --- | --- | --- |
| [**Check**](#check) | What is not exported yet, and what is out of date? | **Available** |
| [**Gather**](#gather) | Which files belong together? | **Available** |
| [**Compare**](#compare) | What changed between two versions? | **Available** |
| [**Redline**](#redline) | What needs fixing, and who is on it? | **Available** |
| [**Deliver**](#deliver) | What was sent, and when? | **Available** |
| [**Resume**](#resume) | Where did the project stop? | **Available** |

## Check

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/check.png"><img src="assets/motion/check.webp" width="1280" alt="Animation: the viewfinder goes over eight sheets and points out a DWG that is two days behind its PDF and a sheet that was never exported; once both are fixed, the counter goes from 6 to 8 of 8 up to date"></picture>

### Missing sheets show up right away

`Available`

- **PDF and DWG side by side.** Every sheet shows the export date of both files and opens either one with a click.
- **What is missing.** Write what the set should contain, such as `E00-E07`, and Scout points out what is not there.
- **What fell behind.** It warns you when the DWG and the PDF do not match, or when a sheet is older than the last model change you logged.
- **What is in the wrong place.** It finds files saved in the wrong folder.
- **Search across projects.** Find a sheet without remembering which folder it is in.

Scout never moves or deletes your project files, and it only changes a PDF when you press **Save** in the viewer. It does not read the Revit model either: when someone changes it, you log the change by hand.

## Gather

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/gather.png"><img src="assets/motion/gather.webp" width="1280" alt="Animation: a PDF, a Revit model, a DWG and a ZIP from two folders are linked to the same set; when the model changes in its folder, the set says so"></picture>

### Any file, even if it lives in another folder

`Available`

A set groups what belongs together: PDF, DWG, RVT, ZIP or any other format, from any cloud folder on your computer or from a server. Nothing is moved or copied. Choose files one by one or include everything that arrives in a folder. When a file changes, the set shows it.

## Compare

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/compare.png"><img src="assets/motion/compare.webp" width="1280" alt="Animation: a new version is saved with the note Moved the panel; then two versions overlap, with removed items in red and added items in blue"></picture>

### Two versions, one look

`Available`

- **Save a version** and write one line about what changed.
- **Overlay two PDFs.** Removed items appear in red and added items in blue.
- **Jump to each change.** Scout frames the places that are different.
- **Go back to an earlier version:** open it or save it as a copy.

## Redline

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/redline.png"><img src="assets/motion/redline.webp" width="1280" alt="Animation: a cloud, a dimension and a highlight are drawn on a sheet; each mark becomes a task with an owner, and one of them is resolved"></picture>

### Every mark can be a task

`Available`

- **Mark up the PDF** with notes, text, clouds, arrows, rectangles, highlights, pen and stamps. They are saved as standard PDF comments, so other programs can read them.
- **Measure** lengths and areas at the scale of the sheet, and count symbols.
- **Read and answer comments** that are already in the PDF, and resolve them.
- **Give it an owner.** Any mark can join the to-do list and is closed once it is resolved.
- **Organize pages.** Rotate, move, remove, extract and merge.
- **Save to the same file or to another folder.** You decide when a PDF is changed.

Planned: fill in and sign, redact, watermark, recognize text and edit the original text.

## Deliver

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/deliver.png"><img src="assets/motion/deliver.webp" width="1280" alt="Animation: eight sheets go into a box, the box is closed and dated Dec 23 and, after a confirmation, it moves to the deliveries folder in ACC"></picture>

### What you sent stays as you sent it

`Available`

Pick a set and Scout freezes it in a dated ZIP. To send it through ACC, save a copy in its Desktop Connector folder. Every delivery is kept on record.

## Resume

<picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/motion/resume.png"><img src="assets/motion/resume.webp" width="1280" alt="Animation: the viewfinder moves from Monday to Friday and finds an exported sheet, a resolved task and a delivered set; then the project card appears"></picture>

### Come back without asking where things stand

`Available`

The history shows what changed since your last visit. The project card holds the status, the contacts and the next step, so someone else can carry on with the work.

## Install

1. Download `Scout.exe` from the [latest release](../../releases/latest).
2. Open it. If Windows says it protected your PC, choose **More info** and then **Run anyway**. The message appears because the program is not digitally signed.
3. Choose the shared folder. **Everyone on the team must choose the same one.** If a teammate already uses Scout, that folder is marked as having the team's list.

You get a shortcut on the desktop and in the Start menu, and Scout keeps itself up to date. Copies of Scout 1.0 move to this version by themselves. To uninstall it, run `Scout.exe --uninstall`; the team's list is not deleted.

Animations can be turned off in **Settings**. Scout also follows the Windows setting that reduces them.

<details>
<summary><b>How it recognizes projects and sheets</b></summary>

- **Projects:** choose the folder of each one and give it a name. Everything else on its card is optional: each project shows only the information you mark, and Settings has the fields that the team starts with. A folder outside the shared one also works, and each teammate chooses it on their computer.
- **Sheets:** they must be in folders called `PDF` and `DWG`, with names like `E03 - POWER PLAN`. Subfolders of `PDF` and `DWG` are ignored.
- **PDF date:** the creation date stored inside the file, even if it was copied later. If there is none, or the file is only in the cloud, Scout uses the file date.
- **DWG date:** the file date, which changes when someone edits and saves it.
- **Preview:** it shows the first page of each PDF. Files that are only in the cloud appear with their code, because showing them would mean downloading them.
- **Where the list is kept:** in `_SCOUT`, its own folder inside the shared library, together with to-dos, sets, saved versions and deliveries. Paths are stored without the Windows user name. Versions are full copies, so they take up space in the cloud.

**Which clouds work:** any that shows its files as a folder or as an extra drive in Windows, such as OneDrive, Dropbox, Google Drive, Box, Egnyte, Nextcloud or Desktop Connector for ACC, and also a server. The drive can have another letter on each computer. Scout suggests the ones it finds; for the rest, choose the folder by hand. There is nothing to sign in to.

The information depends on that program: while it is closed or paused, new files from other people do not show up. Scout warns you when OneDrive, Dropbox, Google Drive, Box, Nextcloud or Egnyte is closed; with the others it cannot tell.

</details>

## Code

Scout is written in Rust, with Tauri and TypeScript. To build it, publish it or hand it over, see [Maintaining Scout](docs/MAINTAINING.md).

## License

[GPL v3](LICENSE). The Archivo typeface uses the [SIL Open Font License](licenses/Archivo-OFL.txt). PDFs are read and written with [PDFium](licenses/PDFium.txt) and [EmbedPDF](licenses/EmbedPDF-MIT.txt).
