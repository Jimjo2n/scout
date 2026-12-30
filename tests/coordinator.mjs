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
const data = join(base, 'data'),
  roots = ['Architecture', 'Structure'].map((s) => join(base, s));
for (const r of [...roots, join(data, 'Coordinator')]) mkdirSync(r, { recursive: true });
const pdf = (change) => sheet({ code: 'A01', name: 'Plan', date: new Date(), change });
for (const r of roots) writeFileSync(join(r, 'Plan.pdf'), pdf(false));
writeFileSync(
  join(data, 'Coordinator', 'projects.json'),
  JSON.stringify([{ name: 'Courtyard', roots, sets: [], files: [] }]),
);
const app = spawn(exe, ['--portable'], {
  // Its own browser folder: one that another copy just used would ignore the port.
  env: {
    ...process.env,
    SCOUT_DATA: data,
    WEBVIEW2_USER_DATA_FOLDER: join(base, 'browser'),
    SCOUT_TEST_PORT: '9222',
  },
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
const click = (key) =>
  page
    .locator('[data-act="' + key + '"]')
    .first()
    .click();
try {
  await step('home', () => page.waitForSelector('[data-act="project:0"]'));
  await step('set', async () => {
    await click('project:0');
    await click('newSet');
    await page.fill('#name', 'Coordination');
    await page.waitForSelector('#choices label:nth-child(2)');
    for (const box of await page.locator('#choices input').all()) await box.check();
    await page.click('form button.main');
    await page.waitForSelector('[data-act="file:1"]');
  });
  await step('change', async () => {
    await click('file:0');
    await click('version');
    await click('copy');
    await page.waitForSelector('text=Version saved');
    const saved = JSON.parse(readFileSync(join(data, 'Coordinator', 'projects.json'), 'utf8'));
    const original = saved[0].files.find((f) => f.versions.length);
    assert(original);
    writeFileSync(original.path, pdf(true));
    await page.reload();
    await click('project:0');
    await click('set:0');
    await page.waitForSelector('.record .marked');
  });
  await step('compare', async () => {
    await page.locator('.record:has(.marked)').click();
    await click('compare:0');
    await page.waitForSelector('#comparison canvas');
  });
  for (const r of roots) assert.deepEqual(readdirSync(r), ['Plan.pdf']);
  assert.deepEqual(problems, []);
} catch (error) {
  await page.screenshot({ path: join(shots, 'error.png') }).catch(() => {});
  console.error(error, problems, await page.innerText('body').catch(String));
  process.exitCode = 1;
} finally {
  app.kill();
}
process.exit();
