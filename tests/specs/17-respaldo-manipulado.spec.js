/**
 * T17 – Un respaldo dañado o manipulado no deja la app en blanco
 */
const { test, expect } = require('@playwright/test');
const { APP_URL, loadApp } = require('./helpers');

const game = extra => ({ id: 'g1', date: '2026-12-30T10:00:00.000Z', gtId: 'carioca', status: 'active', pIds: ['p1', 'p2'], cIds: ['c1'],
  rounds: [{ roundNum: 1, cId: 'c1', winner: 'p1', scores: { p1: 0, p2: 35 } }], round: 1, winner: null, ...extra });
const store = (g, h) => ({
  players: [{ id: 'p1', name: 'Ana', color: '#1e88e5' }, { id: 'p2', name: 'Beto', color: '#e53935' }],
  games: [{ ...game(), id: 'h1', status: 'finished', winner: 'p1', final: { p1: 0, p2: 35 }, ...h }], game: g,
});

async function restore(page, data, prefs) {
  await page.evaluate(() => cartaVm.nav('settings'));
  const file = { app: 'CartaScore', data: { cartascore_v1: JSON.stringify(data), cartascore_prefs: JSON.stringify(prefs) } };
  const reloaded = page.waitForEvent('load');
  await page.locator('input[type=file]').first().setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await reloaded;
}

const cases = {
  'idioma "__proto__"': [store(game()), { lang: '__proto__' }],
  'idioma "constructor"': [store(game()), { lang: 'constructor' }],
  'idioma que no es texto': [store(game()), { lang: ['es'] }],
  'combinaciones que no son listas': [store(game({ doneMap: { p1: 5, p2: {} } })), { lang: 'es' }],
  'combinaciones que no son listas (Libre)': [store(game({ gtId: 'libre', libreEnd: 'first', doneMap: { p1: 5 } })), { lang: 'es' }],
  'totales finales con otra forma': [store(game(), { final: { p1: { a: 1 }, p2: 'x' }, doneMap: 7 }), { lang: 'es' }],
};
for (const [name, [data, prefs]] of Object.entries(cases)) {
  test('T17.1 – Respaldo con ' + name + ': todas las pantallas se abren', async ({ page }) => {
    const errors = [];
    page.on('console', m => { if (m.type() === 'error' && /Error:/.test(m.text())) errors.push(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await loadApp(page);
    await restore(page, data, prefs);
    for (const view of ['home', 'game', 'history', 'stats', 'settings']) {
      await page.goto(APP_URL);
      await page.waitForFunction(() => window.cartaVm);
      await page.evaluate(v => cartaVm.nav(v), view);
      await expect.poll(() => page.evaluate(() => document.body.innerText.trim().length)).toBeGreaterThan(150);
    }
    expect(await page.evaluate(() => cartaVm.lang)).toBe('es');
    expect(await page.evaluate(() => cartaVm.game.rounds[0].scores)).toEqual({ p1: 0, p2: 35 });
    expect(errors).toEqual([]);
  });
}

test('T17.2 – Un respaldo correcto conserva combinaciones, totales e idioma', async ({ page }) => {
  await loadApp(page);
  await restore(page, store(game({ gtId: 'libre', doneMap: { p1: ['c1'], p2: [] } })), { lang: 'ca' });
  await page.waitForFunction(() => window.cartaVm);
  expect(await page.evaluate(() => JSON.parse(JSON.stringify([cartaVm.game.doneMap, cartaVm.games[0].final, cartaVm.lang]))))
    .toEqual([{ p1: ['c1'], p2: [] }, { p1: 0, p2: 35 }, 'ca']);
});
