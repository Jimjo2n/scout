// Run after npm run build. Mock the native folder picker and filesystem only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1180, height: 760 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    let next = 0;
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        switch (cmd) {
          case 'workspace':
            return localStorage.data || '[]';
          case 'persist':
            localStorage.data = args.json;
            return;
          case 'pick_folder':
            return ['C:/Design', 'D:/Coordination'][next++];
          case 'inspect': {
            if (localStorage.offline && args.root.startsWith('D:')) throw Error('Offline');
            const stamp = { modified: 1700000000000 + Number(localStorage.delta || 0), size: 40 };
            return { files: (args.paths ?? [args.root + '/Plan.pdf']).map((path) => ({ path, stamp })) };
          }
          default:
            throw Error(cmd);
        }
      },
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  const action = (id) =>
    page
      .locator('[data-act="' + id + '"]')
      .first()
      .click();
  const shot = async (name) => {
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'dist/' + name + '.png' });
  };
  await page.waitForSelector('.intro');
  await shot('welcome');
  await action('add');
  await page.click('#more');
  assert.equal(await page.locator('.folder').count(), 2);
  await page.click('form button.main');
  await action('newSet');
  await page.fill('#name', 'Architecture');
  await page.click('#scope');
  await page.waitForSelector('#choices label:nth-child(2)');
  for (const checkbox of await page.locator('#choices input').all()) await checkbox.check();
  await shot('picker');
  await page.click('form button.main');
  await page.waitForSelector('[data-act="file:1"]');
  await page.evaluate(() => {
    localStorage.delta = '3600000';
    localStorage.offline = 'yes';
  });
  await page.reload();
  await page.waitForSelector('text=Folder offline', { state: 'attached' });
  await shot('home');
  await action('project:0');
  await action('set:0');
  await page.waitForSelector('.record .marked');
  await page.waitForSelector('.record .error');
  await shot('list');
  await page.locator('.record:has(.marked)').click();
  await action('review');
  await action('home');
  await page.locator('[data-act="project:0"]').click({ button: 'right' });
  await action('remove');
  await action('hide');
  await action('settings');
  await action('restore:0');
  await action('set:0');
  await page.waitForSelector('[data-act="file:1"]');
  assert.equal(await page.locator('.marked').count(), 0);
  assert.deepEqual(errors, []);
  console.log('First run, two folders, duplicate names, change review, offline state and restore passed');
} finally {
  await browser.close();
  await server.close();
}
