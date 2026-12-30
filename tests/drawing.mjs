// Pass an isolated DWG fixture to test local decoding and layout switching.
import { preview } from 'vite';
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const bytes = readFileSync(process.argv[2]).toString('base64');
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
page.setDefaultTimeout(12000);
page.on('pageerror', (e) => console.log(e.message));
try {
  await page.addInitScript((b) => {
    const path = 'C:/Test/Design.dwg',
      root = 'C:/Test',
      stamp = { modified: 1234, size: b.length };
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd) => {
        if (cmd === 'workspace')
          return JSON.stringify([
            {
              name: 'Test',
              roots: [root],
              sets: [{ name: 'Drawings', paths: [path] }],
              files: [
                {
                  root,
                  path,
                  last: stamp,
                  reviewed: stamp,
                  versions: [{ copy: path, at: 1234, stamp, note: 'Initial' }],
                },
              ],
            },
          ]);
        if (cmd === 'inspect') return { files: [{ path, stamp }] };
        if (cmd === 'revit_models') return [];
        if (cmd === 'document_bytes') return Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer;
      },
    };
  }, bytes);
  await page.goto(server.resolvedUrls.local[0]);
  for (const id of ['project:0', 'set:0', 'file:0', 'dwg']) await page.click('[data-act="' + id + '"]');
  await page.waitForSelector('#cadview canvas');
  const names = await page.locator('.cadbar option').allTextContents();
  console.log(names);
  assert(names.length > 1);
  await page.selectOption('.cadbar select', names[1]);
  await page.waitForSelector('.cadbar select:enabled');
  console.log(await page.innerText('#cadstatus'));
  await page.click('#dialog [data-act=close]');
  await page.click('[data-act="file:0"]');
  await page.click('[data-act="compare:0"]');
  await page.waitForSelector('#cadview canvas:nth-child(2)');
  console.log('Comparison rendered');
} catch (e) {
  console.error(await page.innerText('body'));
  throw e;
} finally {
  await browser.close();
  await server.close();
}
