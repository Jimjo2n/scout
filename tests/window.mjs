// Walks through the installed app on Windows, with a real window and invented projects.
//   node tests/window.mjs <Scout.exe> <folder for screenshots>
// SCOUT_SAMPLE is where the shared folder goes. In GitHub it is the usual place of Dropbox, to
// check that Scout finds a cloud on its own and notices that its program is closed.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createSample, sheet } from './sample.mjs';

const [exe, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const base = mkdtempSync(join(tmpdir(), 'scout-'));
const cloud = process.env.SCOUT_SAMPLE;
const [root, data] = [cloud ?? join(base, 'shared'), join(base, 'data')];
createSample(root);
mkdirSync(data);
if (!cloud) writeFileSync(join(data, 'settings.json'), JSON.stringify({ root, animations: true }));

const app = spawn(exe, ['--portable'], {
  // Its own browser folder: one that another copy just used would ignore the port.
  env: { ...process.env, SCOUT_DATA: data, WEBVIEW2_USER_DATA_FOLDER: join(base, 'browser'), SCOUT_TEST_PORT: '9222' },
  stdio: 'inherit',
});
app.on('exit', (code) => console.log('Scout ended with', code));
let browser, reason;
for (let i = 0; i < 60 && !browser; i++) {
  await sleep(1000);
  browser = await chromium.connectOverCDP('http://127.0.0.1:9222').catch((e) => void (reason = e));
}
if (!browser) {
  console.log(reason);
  const look = `Get-CimInstance Win32_Process -Filter "Name like '%scout%' or Name like '%webview%'" | ForEach-Object { $_.CommandLine }
    Get-NetTCPConnection -State Listen -LocalPort 9222
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $s = [Windows.Forms.Screen]::PrimaryScreen.Bounds
    $b = New-Object Drawing.Bitmap $s.Width, $s.Height
    [Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size)
    $b.Save((Join-Path (Resolve-Path '${shots}') 'desktop.png'))`;
  spawnSync('powershell.exe', ['-NoProfile', '-Command', look], { stdio: 'inherit' });
  app.kill();
}
assert(browser, 'the window did not open');
const context = browser.contexts()[0];
const page = context.pages()[0] ?? (await context.waitForEvent('page', { timeout: 30_000 }));
page.setDefaultTimeout(20_000);
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));

let count = 0;
async function step(name, run) {
  await run();
  await sleep(900);
  count++;
  await page.screenshot({ path: join(shots, `${String(count).padStart(2, '0')}-${name}.png`) });
  assert.equal(await page.locator('#toast.bad:not(:empty)').count(), 0, `${name} showed an error`);
  console.log('ok', name);
}
const drag = async (from, to) => {
  const box = await page.locator('#sheet').boundingBox();
  const at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 4 });
  await page.mouse.up();
};

try {
  if (cloud) {
    await step('setup', () => page.waitForSelector('.choices .line:has-text("Dropbox")'));
    // The extra drive that the workflow creates, like the one Egnyte adds.
    if (process.env.SCOUT_DRIVE) await page.waitForSelector(`.choices .line:has-text("${process.env.SCOUT_DRIVE}")`);
    await page.click('.choices .line:has-text("Dropbox")');
    await page.waitForSelector('.trust.bad:has-text("Dropbox is closed")', { timeout: 40_000 });
  }
  await step('add', async () => {
    await page.click('[data-do=add-project]');
    // The window that chooses folders belongs to Windows, so the test writes its answer.
    // Windows does not tell capital letters apart, and neither should Scout.
    await page.evaluate((path) => {
      for (const id of ['f-folder', 'f-path']) document.getElementById(id).value = path;
    }, join(root, '101. NORTH CLINIC').toUpperCase());
    await page.fill('dialog [name=name]', 'NORTH CLINIC');
    await page.click('fieldset label:has-text("Client")');
    await page.fill('dialog [name="value:client"]', 'Client one');
    await page.click('dialog .main');
    await page.waitForSelector('.stack .alert:has-text("behind")');
  });
  await step('check', async () => {
    await page.click('.stack:has-text("NORTH")');
    await page.waitForSelector('.sheet .paper img');
    assert.equal(await page.locator('.sheet').count(), 6);
  });
  await step('version', async () => {
    await page.click('[data-code=E02]');
    await page.fill('#f-note', 'Before moving the panel');
    await page.click('.panel form .main');
    await page.waitForSelector('#saved:has-text("Before moving")');
  });
  await step('set', async () => {
    await page.click('[data-do="tab:gather"]');
    for (const i of [0, 1, 2]) await page.locator('.file').nth(i).click({ position: { x: 200, y: 20 } });
    await page.fill('#f-name', 'Client delivery');
    await page.click('.panel form .main');
    await page.waitForSelector('.set[aria-pressed=true]');
  });
  await step('delivery', async () => {
    await page.click('[data-do^="deliver-set"]');
    await page.click('.panel form .main');
    await page.waitForSelector('[data-delivery]');
  });
  await step('markup', async () => {
    await page.click('[data-do="tab:check"]');
    await page.click('[data-code=E03]');
    await page.click('.panel [data-do^="markup"]');
    await page.waitForSelector('.comment:has-text("Confirm the height")');
    await page.click('[data-do="tool:cloud"]');
    await sleep(600);
    await drag([0.2, 0.3], [0.35, 0.5]);
    await page.waitForSelector('.comment:has-text("Cloud")');
  });
  await step('saved', async () => {
    await page.click('[data-do="save-pdf"]');
    await page.waitForSelector('#toast:has-text("Saved in the same PDF")');
    await page.waitForSelector('.comment >> nth=1');
  });
  await step('compare', async () => {
    await page.click('[data-do="leave-viewer"]');
    const pdf = join(root, '101. NORTH CLINIC/03. DRAWINGS/02. ELECTRICAL/PDF/E02 - LIGHTING PLAN.pdf');
    writeFileSync(pdf, sheet({ code: 'E02', name: 'LIGHTING PLAN', date: new Date(), change: true }), 'latin1');
    await page.waitForSelector('[data-do="tab:compare"] em', { timeout: 40_000 });
    await page.click('[data-do="tab:compare"]');
    await page.click('.history [data-do^="compare:"]');
    await page.waitForSelector('#after');
    assert((await page.locator('.dock button').count()) >= 3);
  });
  await step('history', async () => {
    await page.click('[data-do="leave-viewer"]');
    // What the Revit extension leaves after an export.
    const shared = join(root, '_SCOUT', 'projects');
    const project = readdirSync(shared).find((p) => existsSync(join(shared, p, 'deliveries')));
    mkdirSync(join(shared, project, 'exports'), { recursive: true });
    writeFileSync(join(shared, project, 'exports', '0123456789ab.json'), JSON.stringify({ id: '0123456789ab', setName: 'Power set', complete: true, files: [{ rel: 'E03.pdf', number: 'E03', error: null }], at: Date.now(), by: 'Ana' }));
    await page.click('[data-do="tab:resume"]');
    await page.waitForSelector('.event:has-text("delivered")');
    await page.waitForSelector('.event:has-text("Power set exported from Revit: 1 file")', { timeout: 40_000 });
  });
  await step('settings', async () => {
    await page.click('[data-do=home]');
    await page.waitForSelector('.stack');
    await page.click('[data-do=settings]');
    await page.click('.switch');
    await sleep(500);
    assert(await page.evaluate(() => document.documentElement.hasAttribute('data-still')));
    assert.equal(JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')).animations, false);
  });
  await step('outside', async () => {
    const outside = join(base, 'elsewhere', '205. LAKE HOUSE');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'PROPOSAL.pdf'), 'not a PDF');
    writeFileSync(join(outside, 'E01 - PLAN.pdf'), sheet({ code: 'E01', name: 'PLAN', date: new Date() }), 'latin1');
    await page.keyboard.press('Escape');
    await page.click('[data-do=add-project]');
    await page.evaluate((path) => {
      for (const id of ['f-folder', 'f-path']) document.getElementById(id).value = path;
    }, outside);
    await page.fill('dialog [name=name]', 'LAKE HOUSE');
    await page.click('dialog .main');
    await page.click('.stack:has-text("LAKE HOUSE")');
    await page.waitForSelector('.sheet .paper img');
    assert.equal(await page.locator('.notes').count(), 0);
    await page.click('[data-do="view:PROPOSAL.pdf"]');
    await page.waitForSelector('[data-do="open:PROPOSAL.pdf"]:has-text("Open in your PDF program")');
  });
  const projects = join(root, '_SCOUT', 'projects');
  assert(readdirSync(projects).some((p) => existsSync(join(projects, p, 'deliveries'))), 'the delivery was not shared');
  assert.deepEqual(problems, []);
} catch (error) {
  await page.screenshot({ path: join(shots, 'failed.png') }).catch(() => {});
  console.log(await page.innerText('body').catch(String));
  console.log(problems);
  console.error(error);
  process.exitCode = 1;
} finally {
  app.kill();
}
process.exit();
