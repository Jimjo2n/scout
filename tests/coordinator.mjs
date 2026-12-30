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
  await page.click('h1', { button: 'right' });
  assert(
    await page
      .locator('h1')
      .evaluate((el) => !el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))),
  );
  await page.click('[data-act="project:0"]', { button: 'right' });
  await page.waitForSelector('[data-act="project-notes"]');
  await click('close');
  await step('set', async () => {
    await click('project:0');
    await click('newSet');
    await page.fill('#name', 'Coordination');
    await page.click('#scope');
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
  await step('revit-link',async()=>{
    const directory=join(data,'Coordinator','revit');
    mkdirSync(directory,{recursive:true});
    writeFileSync(join(directory,'test.json'),JSON.stringify({
      project:JSON.parse(readFileSync(join(data,'Coordinator','projects.json'),'utf8'))[0].id,
      id:'test',name:'Courtyard',kind:'Synced',at:Date.now()+1000,indexed:Date.now(),
      sheets:[{id:'demo',number:'A01',name:'Plan'}]
    }));
    await click('close');
    await click('file:0');
    await click('revit');
    await page.click('#sheets button');
    await page.waitForSelector('#dialog p:has-text("Verify export")');
    await click('unrevit');
    await page.waitForSelector('#dialog [data-act="revit"]');
  });
  await step('notes', async () => {
    await click('close');
    await click('options');
    await click('set-notes');
    await page.fill('textarea', '# Field review\n- [ ] Check @');
    await page.click('#mentions button:nth-child(2)');
    await page.click('#sheetnotes input');
    await page.click('#done');
    await click('options');
    await click('set-notes');
    assert(await page.isChecked('#sheetnotes input'));
    await page.click('#sheetnotes button');
  });
  await step('calibration', async () => {
    await click('measure');
    await page.waitForSelector('#sheet canvas');
    await page.waitForTimeout(600);
    const box = await page.locator('#sheet').boundingBox();
    const x = box.x + box.width * 0.2,
      y = box.y + box.height * 0.4;
    await page.mouse.click(x, y);
    await page.mouse.click(x + 120, y);
    await page.fill('input[name=length]', '4.5');
    await page.click('#dialog button[type=submit]');
    await page.mouse.move(x, y + 40);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 40, { steps: 10 });
    await page.mouse.up();
    assert.match(await page.innerText('#value'), /4[.,]5/);
  });
  await step('markup', async () => {
    await page.click('[data-do="mode:markup"]');
    await page.click('[data-do="tool:note"]');
    await page.locator('#sheet').click();
    await page.fill('#dialog textarea', 'Review this detail');
    await page.click('#dialog button[type=submit]');
    await page.click('[data-do="save-pdf"]');
    await page.waitForSelector('text=Saved in the same PDF.');
    await page.waitForSelector('.comment:has-text("Review this detail")');
    assert.equal(await page.locator('.comment:has-text("4.50 m")').count(), 1);
  });
  assert.deepEqual(problems, []);
} catch (error) {
  await page.screenshot({ path: join(shots, 'error.png') }).catch(() => {});
  console.error(error, problems, await page.innerText('body').catch(String));
  process.exitCode = 1;
} finally {
  app.kill();
}
process.exit();
