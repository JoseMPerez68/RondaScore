/**
 * T13 – Funcionamiento sin conexión (M-11, M-12, m-05, m-06, m-13) y privacidad (M-13, S-05).
 */
const { test, expect } = require('@playwright/test');
const http = require('http'), fs = require('fs'), path = require('path');
const { loadApp, reopen, start, round } = require('./helpers');

const ROOT = path.resolve(__dirname, '../..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };

/** Servidor propio, para poder colgar la red (`hang`) y publicar otra versión de un archivo (`files`) */
async function site(run) {
  const mode = { hang: false, files: {} };
  const server = http.createServer((req, res) => {
    let p = new URL(req.url, 'http://x').pathname.replace(/^\/app\//, '');
    if (!p) p = 'index.html';
    if (mode.hang) return; // nunca responde
    const file = path.join(ROOT, p);
    if (!(p in mode.files) && !(fs.existsSync(file) && fs.statSync(file).isFile())) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'text/plain', 'Cache-Control': 'no-store' });
    res.end(p in mode.files ? mode.files[p] : fs.readFileSync(file));
  });
  await new Promise(ok => server.listen(0, ok));
  try { await run(`http://localhost:${server.address().port}/app/`, mode); } finally { server.closeAllConnections(); server.close(); }
}
const installed = async (page, url) => {
  await page.goto(url);
  await page.waitForFunction(() => window.cartaVm);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
};
const cachedPaths = page => page.evaluate(async () => {
  const key = (await caches.keys()).find(k => k.startsWith('cartascore-'));
  return (await (await caches.open(key)).keys()).map(r => new URL(r.url).pathname + new URL(r.url).search);
});

test('La versión de Ajustes y la del service worker coinciden, y todo lo que precarga existe', async () => {
  const app = read('index.html').match(/APP_VERSION='(\d+)'/)[1];
  const sw = read('sw.js');
  expect(sw).toContain(`CACHE_PREFIX + 'v${app}'`);
  for (const [, f] of sw.match(/ASSETS = \[([\s\S]*?)\]/)[1].matchAll(/'\.\/(.+?)'/g)) expect(fs.existsSync(path.join(ROOT, f)), f).toBe(true);
  // Vue lleva su versión en el nombre, porque se guarda para siempre
  expect(read('index.html')).toMatch(/src="vue-\d+\.\d+\.\d+\./);
});

test('M-12 – Con la red colgada la app abre con la copia guardada en pocos segundos', async ({ page }) => {
  await site(async (url, mode) => {
    await installed(page, url);
    mode.hang = true;
    const t = Date.now();
    await page.goto(url + '?mesa=');
    await page.waitForFunction(() => window.cartaVm);
    expect(Date.now() - t).toBeLessThan(6000);
  });
});

test('Con conexión se abre la versión nueva, y sin conexión abre también la política', async ({ page, context }) => {
  await site(async (url, mode) => {
    await installed(page, url);
    mode.files['index.html'] = read('index.html').replace('<title>CartaScore', '<title>CartaScore nueva');
    await page.goto(url);
    await expect(page).toHaveTitle('CartaScore nueva');
    await page.waitForFunction(() => window.cartaVm);
    await context.setOffline(true);
    await page.goto(url);
    await page.waitForFunction(() => window.cartaVm);
    await expect(page).toHaveTitle('CartaScore nueva');
    await page.goto(url + 'privacy.html?lang=en');
    await expect(page.locator('#en h1')).toBeVisible();
    await context.setOffline(false);
  });
});

test('m-05 – Una sola copia por página y no se borran cachés de otras webs', async ({ page }) => {
  await site(async (url, mode) => {
    await page.goto(url + 'manifest.json');
    await page.evaluate(() => Promise.all([caches.open('otra-web'), caches.open('cartascore-v1')]));
    await installed(page, url);
    await page.goto(url + '?x=1');
    await page.goto(url + '?x=2');
    await page.waitForFunction(() => window.cartaVm);
    const paths = await cachedPaths(page);
    expect(paths.filter(p => p.includes('?'))).toEqual([]);
    expect(new Set(paths).size).toBe(paths.length);
    expect((await page.evaluate(() => caches.keys())).sort()).toEqual(['cartascore-v' + read('index.html').match(/APP_VERSION='(\d+)'/)[1], 'otra-web']);
  });
});

test('m-13 – La política está en los tres idiomas', async ({ page }) => {
  for (const [lang, text] of [['es', 'Conservación'], ['ca', 'Conservació'], ['en', 'Retention']]) {
    await page.goto('http://localhost:7777/privacy.html?lang=' + lang);
    await expect(page.locator('h2:visible', { hasText: text })).toBeVisible();
    await expect(page.locator('main:visible h2')).toHaveCount(11);
  }
});

// ── Mesas compartidas: Firebase simulado ──
const H = 3600e3;
async function fakeFirebase(page) {
  const log = [], db = {};
  await page.route(/identitytoolkit|securetoken/, r => r.fulfill({ json: { idToken: 't', id_token: 't', refreshToken: 'r', refresh_token: 'r', localId: 'u1', user_id: 'u1', expiresIn: '3600', expires_in: '3600' } }));
  await page.route(/firebasedatabase\.app\/m\//, r => {
    const code = r.request().url().match(/\/m\/(\w{6})/)[1], m = r.request().method();
    log.push(m);
    if (m === 'PUT') db[code] = r.request().postDataJSON();
    if (m === 'DELETE') delete db[code];
    return r.fulfill({ json: null });
  });
  return { log, db };
}
const share = async page => {
  if (!await page.evaluate(() => !!window.cartaVm).catch(() => false)) await loadApp(page);
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await page.evaluate(() => cartaVm.mesaStartShare());
  return page.evaluate(() => { cartaVm.mesaShare = null; return cartaVm.mesaCode; });
};
/** Vuelve a abrir la app como si hubieran pasado `h` horas */
const later = async (page, h) => {
  await page.evaluate(ms => {
    const s = JSON.parse(localStorage.getItem('cartascore_mesa'));
    for (const p of Object.values(s.pub)) p.t -= ms;
    localStorage.setItem('cartascore_mesa', JSON.stringify(s));
  }, h * H);
  await reopen(page);
  await page.evaluate(() => cartaVm.mesaFlush());
};

test('M-13 – Una mesa sin cambios no se renueva y se borra del servidor al vencer; al anotar vuelve con el mismo código', async ({ page }) => {
  const fb = await fakeFirebase(page);
  const code = await share(page);
  expect(Object.keys(fb.db)).toEqual([code]);
  await later(page, 23);
  expect(fb.log).toEqual(['PUT']);
  await later(page, 2);
  expect(fb.log).toEqual(['PUT', 'DELETE']);
  expect(await page.evaluate(() => cartaVm.mesaCode)).toBe(null);
  await round(page, { Ana: 5, Bob: 3 });
  await expect.poll(() => Object.keys(fb.db)).toEqual([code]);
  expect(await page.evaluate(() => cartaVm.mesaCode)).toBe(code);
});

test('M-13 – La mesa en pausa se borra a los 7 días y la terminada a las 2 horas', async ({ page }) => {
  const fb = await fakeFirebase(page);
  await share(page);
  await page.evaluate(() => { cartaVm.pauseGame(); return cartaVm.mesaFlush(); });
  await later(page, 6 * 24);
  expect(Object.keys(fb.db).length).toBe(1);
  await later(page, 25);
  expect(Object.keys(fb.db).length).toBe(0);

  await share(page);
  await round(page, { Ana: 100, Bob: 3 });
  await page.evaluate(() => cartaVm.mesaFlush());
  expect(Object.values(fb.db).map(x => x.s)).toEqual(['f']);
  await page.evaluate(() => { const g = cartaVm.games.at(-1); g.endDate = new Date(Date.now() - 3 * 3600e3).toISOString(); return cartaVm.mesaFlush(); });
  expect(fb.db).toEqual({});
});

test('M-13 – Borrar todos los datos borra la mesa y no deja la identidad en el teléfono', async ({ page }) => {
  const fb = await fakeFirebase(page);
  await share(page);
  await page.evaluate(() => { window.__old = 1; cartaVm.clearAllData(); });
  await page.waitForFunction(() => !window.__old && window.cartaVm);
  expect(fb.db).toEqual({});
  expect(await page.evaluate(() => localStorage.getItem('cartascore_mesa'))).toBe(null);
});

test('M-13 – Ningún texto promete que la mesa se borra sola ni que los datos nunca salen', async () => {
  const all = read('index.html') + read('privacy.html');
  expect(all).not.toMatch(/borra sola|esborra sola|deletes itself|nunca salen|mai no en surten|never leave it/);
});

test('S-05 – Sin consentimiento no se registran eventos, y retirarlo los detiene en el acto', async ({ page }) => {
  await page.route(/googletagmanager/, r => r.fulfill({ contentType: 'text/javascript', body: '' }));
  await loadApp(page);
  const events = () => page.evaluate(() => { gtag('event', 'x'); return dataLayer.filter(a => a[0] === 'event').length; });
  expect(await events()).toBe(0);
  await page.evaluate(() => cartaVm.acceptCookies());
  expect(await events()).toBe(1);
  await page.evaluate(() => cartaVm.rejectCookies());
  expect(await events()).toBe(1);
  expect(await page.evaluate(() => window['ga-disable-G-EYZJ48R2RV'])).toBe(true);
});
