// Política de seguridad (CSP), marcos y preparación de index.html
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const { build } = require('../build');
const ROOT = path.resolve(__dirname, '..', '..');

test('index.html y privacy.html están preparados (npm run build)', async () => {
  for (const f of ['index.html', 'privacy.html']) {
    const now = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
    expect(await build(f) === now, f + ': falta ejecutar "npm run build"').toBe(true);
  }
});

test('la página no permite scripts en línea, eval ni otros servidores', async () => {
  for (const f of ['index.html', 'privacy.html']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').match(/script-src([^;"]*)/)[1];
    expect(src).not.toMatch(/unsafe|cdnjs|\*/);
  }
});

test('un script inyectado no se ejecuta y la app no provoca bloqueos', async ({ page }) => {
  const blocked = [];
  page.on('console', m => { if (/Content Security Policy/.test(m.text())) blocked.push(m.text()); });
  await page.goto('http://localhost:7777/app.html');
  await page.waitForFunction(() => window.cartaVm);
  await page.evaluate(() => { const v = window.cartaVm; v.openSetup(); v.nav('settings'); });
  await page.goto('http://localhost:7777/privacy.html');
  await expect(page.locator('main:visible, [lang]:visible').first()).toBeVisible();
  await page.goto('http://localhost:7777/app.html');
  await page.waitForFunction(() => window.cartaVm);
  expect(blocked).toEqual([]);
  await page.evaluate(() => {
    const s = document.createElement('script'); s.textContent = 'window.colado=1'; document.body.append(s);
    const d = document.createElement('div'); d.innerHTML = '<img src="x:" onerror="window.colado=2">'; document.body.append(d);
    const e = document.createElement('script'); e.src = 'https://cdnjs.cloudflare.com/x.js'; document.body.append(e);
  });
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.colado)).toBeUndefined();
  expect(blocked.length).toBeGreaterThanOrEqual(3);
});

test('dentro de un marco de otra página, la app queda vacía', async ({ page }) => {
  await page.goto('http://127.0.0.1:7777/manifest.json');
  await page.evaluate(() => { const f = document.createElement('iframe'); f.src = 'http://localhost:7777/app.html'; document.body.append(f); });
  await page.waitForTimeout(1500);
  const f = page.frames().find(x => x !== page.mainFrame());
  expect(f.url()).toContain('localhost');
  expect(await f.evaluate(() => [document.body ? document.body.children.length : 0, !!window.cartaVm])).toEqual([0, false]);
});
