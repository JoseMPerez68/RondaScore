/**
 * T07 – Partidas recibidas: la mesa compartida que se abre se guarda para volver a verla
 */
const { test, expect } = require('@playwright/test');
const { APP_URL, loadApp } = require('./helpers');

const CODE = 'ABC234';
test.use({ locale: 'es-ES' });

// Partida en formato de mesa (lo que sube quien anota)
const payload = JSON.stringify({
  g: { id: 'g1', date: new Date().toISOString(), gtId: 'carioca', status: 'active', pIds: ['p1', 'p2'], cIds: [],
       rounds: [{ roundNum: 1, cId: '', winner: 'p1', scores: { p1: 0, p2: 35 } }], round: 1, winner: null },
  p: [{ id: 'p1', name: 'Ana', color: '#e53935' }, { id: 'p2', name: 'Beto', color: '#1e88e5' }],
  c: [],
});

// Firebase simulado: 'live' responde con la mesa (y corta la conexión, por eso se ve "Reconectando");
// 'gone' responde como mesa caducada (401)
async function mockDb(page, mode) {
  await page.route(/firebasedatabase\.app\/m\//, route => {
    if (mode.v === 'gone') return route.fulfill({ status: 401, body: '{"error":"Permission denied"}' });
    const node = { v: 1, s: 'a', u: Date.now(), d: payload };
    if ((route.request().headers().accept || '').includes('event-stream')) {
      return route.fulfill({ status: 200, contentType: 'text/event-stream',
        body: 'event: put\ndata: ' + JSON.stringify({ path: '/', data: node }) + '\n\n' });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(node) });
  });
}

const received = page => page.evaluate(() => JSON.parse(localStorage.getItem('cartascore_recibidas') || '[]'));

test('T07.1 – Abrir un enlace guarda la partida una sola vez y aparece en Inicio', async ({ page }) => {
  const mode = { v: 'live' };
  await mockDb(page, mode);
  await loadApp(page);
  await page.goto(APP_URL + '?mesa=' + CODE);
  await expect.poll(async () => (await received(page)).length).toBe(1);
  // Abrir el mismo enlace otra vez no duplica
  await page.goto(APP_URL + '?mesa=' + CODE);
  await expect.poll(async () => (await received(page)).length).toBe(1);
  let list = await received(page);
  expect(list.length).toBe(1);
  expect(list[0].c).toBe(CODE);
  expect(list[0].d).toBe(payload);

  // Se "cierra la ventana": nueva pestaña sin el enlace
  const p2 = await page.context().newPage();
  await mockDb(p2, mode);
  await p2.goto(APP_URL);
  await expect(p2.getByRole('heading', { name: 'Partidas recibidas' })).toBeVisible();
  await expect(p2.locator('.rcv-item')).toHaveCount(1);
  await p2.locator('.rcv-item .mesa-recent').click();
  await expect(p2.locator('.mesa-status')).toBeVisible();
  await expect(p2.locator('body')).toContainText('Ana');
});

test('T07.2 – Si la mesa ya no se comparte, se ve la última copia guardada', async ({ page }) => {
  const mode = { v: 'live' };
  await mockDb(page, mode);
  await loadApp(page);
  await page.goto(APP_URL + '?mesa=' + CODE);
  await expect.poll(async () => (await received(page)).length).toBe(1);
  mode.v = 'gone';
  const p2 = await page.context().newPage();
  await mockDb(p2, mode);
  await p2.goto(APP_URL);
  await p2.locator('.rcv-item .mesa-recent').click();
  await expect(p2.locator('.mesa-status')).toContainText('Última copia guardada');
  await expect(p2.locator('body')).toContainText('Beto');
});

test('T07.3 – Quitar una partida recibida', async ({ page }) => {
  const mode = { v: 'live' };
  await mockDb(page, mode);
  await loadApp(page);
  await page.goto(APP_URL + '?mesa=' + CODE);
  await expect.poll(async () => (await received(page)).length).toBe(1);
  const p2 = await page.context().newPage();
  await mockDb(p2, mode);
  await p2.goto(APP_URL);
  await expect(p2.locator('.rcv-item')).toHaveCount(1);
  await p2.locator('.rcv-del').click();
  await p2.locator('button:has-text("Confirmar")').click();
  await expect(p2.locator('.rcv-item')).toHaveCount(0);
  expect((await received(p2)).length).toBe(0);
});
