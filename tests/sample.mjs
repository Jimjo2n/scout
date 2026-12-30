// Creates an invented shared folder to try Scout with: node tests/sample.mjs <folder>
import { pathToFileURL } from 'node:url';
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const HOUR = 3_600_000;
const pdfDate = (d) => `D:${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;

/** A drawing sheet with a floor plan. `change` moves a wall and adds two outlets. */
export function sheet({ code, name, date, change = false, pages = 1 }) {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold>>'];
  const kids = [];
  for (let p = 0; p < pages; p++) {
    let s = '2 w 40 40 1144 712 re S 40 130 m 1184 130 l S 900 40 m 900 130 l S 4 w 160 220 760 440 re S 2 w ';
    s += `${change ? 520 : 460} 220 m ${change ? 520 : 460} 660 l S 160 440 m 920 440 l S 700 440 m 700 660 l S 1 w `;
    for (let i = 0; i < 26; i++) s += `${190 + (i % 9) * 82} ${270 + Math.floor(i / 9) * 130} 14 14 re S `;
    if (change) s += '0 0 1 RG 960 300 40 40 re S 960 400 40 40 re S 0 0 0 RG ';
    s += `BT /F1 40 Tf 920 72 Td (${code}) Tj ET BT /F1 20 Tf 60 76 Td (${name}${pages > 1 ? ` ${p + 1}` : ''}) Tj ET`;
    objects.push(`<</Length ${s.length}>>stream\n${s}\nendstream`);
    let annots = '';
    if (code === 'E03' && p === 0) {
      objects.push('<</Type/Annot/Subtype/Polygon/Rect[600 480 780 640]/Vertices[610 490 770 490 770 630 610 630]/C[1 0 0]/BE<</S/C/I 1>>/NM(cloud1)/T(M. Rojas)/M(D:20261215160000Z)/Contents(Confirm the height of these outlets)/Subj(Cloud)>>');
      annots = `/Annots[${objects.length} 0 R]`;
    }
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 1224 792]/Resources<</Font<</F1 3 0 R>>>>/Contents ${objects.length - (annots ? 1 : 0)} 0 R${annots}>>`);
    kids.push(`${objects.length} 0 R`);
  }
  objects[1] = `<</Type/Pages/Kids[${kids.join(' ')}]/Count ${pages}>>`;
  objects.push(`<</CreationDate(${pdfDate(date)})/Producer(Sample)>>`);
  let out = '%PDF-1.7\n';
  const at = objects.map((o, i) => { const here = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return here; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${out}trailer\n<</Size ${objects.length + 1}/Root 1 0 R/Info ${objects.length} 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
}

export function createSample(root) {
  const now = Date.now();
  const put = (path, content, hoursAgo) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content, 'latin1');
    const date = new Date(now - hoursAgo * HOUR);
    utimesSync(file, date, date);
  };
  const names = ['COVER', 'SINGLE LINE DIAGRAM', 'LIGHTING PLAN', 'POWER PLAN', 'PANEL SCHEDULES', 'DETAILS'];
  const projects = [
    ['101. NORTH CLINIC', [0, 1, 2, 3, 4, 5], { behind: 3, missing: 4 }],
    ['102. RIVER OFFICES', [0, 1, 2, 3], {}],
    ['103. HARBOR WAREHOUSE', [0, 1, 2], { behind: 1 }],
  ];
  for (const [folder, sheets, { behind, missing }] of projects) {
    for (const n of sheets) {
      const code = `E0${n}`;
      const base = `${folder}/03. DRAWINGS/02. ELECTRICAL`;
      const date = new Date(now - 30 * HOUR);
      if (n !== missing) put(`${base}/PDF/${code} - ${names[n]}.pdf`, sheet({ code, name: names[n], date, pages: n === 5 ? 3 : 1 }), 30);
      put(`${base}/DWG/${code} - ${names[n]}.dwg`, 'AC1032 sample', n === behind ? 1 : 30);
    }
    put(`${folder}/01. MODEL/${folder.slice(5)}.rvt`, 'sample model', 5);
    put(`${folder}/02. RECEIVED/Fixture schedule.xlsx`, 'sample', 50);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) createSample(process.argv[2]);
