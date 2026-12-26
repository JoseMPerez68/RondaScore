/**
 * T10 – Carioca Libre: elegir cuándo termina la partida (M-05).
 */
const { test, expect } = require('@playwright/test');
const { loadApp, reopen, start, round, state } = require('./helpers');

test.beforeEach(async ({ page }) => { await loadApp(page); });

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const dialog = page => page.getByRole('dialog', { name: /Combinaciones completas/ });
const END = 'Terminar la partida', ALL = 'Seguir hasta que todos completen', LATER = 'Todavía no: falta marcar o anotar';
const medals = page => page.evaluate(() => {
  const g = cartaVm.games.filter(x => x.status === 'finished').pop();
  return cartaVm.sortedPlayersOfGame(g).map((p, i) => cartaVm.medal(g, p.id, i) + p.name);
});
/** Marca (o desmarca) combinaciones de un jugador; sin `n`, todas */
const mark = (page, name, n = 99) => page.evaluate(([name, n]) => {
  const v = cartaVm, id = v.players.find(p => p.name === name).id;
  for (const c of v.game.cIds.slice(0, n)) v.toggleComboDone(id, c);
}, [name, n]);
const libre = async (page, names = ['Ana', 'Bob', 'Cruz']) => {
  await start(page, 'libre', names);
  await page.evaluate(() => { cartaVm.game.cIds.splice(2); cartaVm.gtab = 'combos'; });
};

test('Terminar con el primero: gana quien completó y las medallas coinciden', async ({ page }) => {
  await libre(page);
  await round(page, { Ana: 200, Bob: 0, Cruz: 5 });
  await mark(page, 'Ana');
  await expect(dialog(page)).toContainText('Ana ya las completó. ¿La partida');
  await expect(dialog(page)).toContainText('Gana Ana.');
  await btn(page, END).click();
  await expect(page.locator('.winner-name')).toHaveText('Ana');
  await expect(page.locator('.winner-score-row').first()).toContainText('Ana');
  await reopen(page);
  expect((await state(page)).winner).toBe('Ana');
  expect(await medals(page)).toEqual(['🥇Ana', '🥈Bob', '🥉Cruz']);
});

test('Seguir: no termina al anotar más rondas y al completar todos gana quien tiene menos puntos', async ({ page }) => {
  await libre(page);
  await round(page, { Ana: 50, Bob: 0, Cruz: 9 });
  await mark(page, 'Ana');
  await btn(page, ALL).click();
  await expect(dialog(page)).toHaveCount(0);
  await reopen(page);
  await page.evaluate(() => cartaVm.nav('game'));
  await expect(dialog(page)).toHaveCount(0);
  await round(page, { Ana: 0, Bob: 4, Cruz: 9 });
  await mark(page, 'Bob');
  expect(await state(page)).toMatchObject({ active: true, rounds: 2 });
  await expect(dialog(page)).toHaveCount(0);
  await mark(page, 'Cruz');
  await expect(dialog(page)).toContainText('Todos completaron');
  await expect(btn(page, ALL)).toHaveCount(0);
  await btn(page, END).click();
  await expect(page.locator('.winner-name')).toHaveText('Bob');
  expect(await medals(page)).toEqual(['🥇Bob', '🥈Cruz', '🥉Ana']);
});

test('La pregunta sobrevive a recargar y a guardar una ronda', async ({ page }) => {
  await libre(page);
  await mark(page, 'Ana');
  await reopen(page);
  await page.evaluate(() => cartaVm.nav('game'));
  await expect(dialog(page)).toBeVisible();
  await btn(page, LATER).click();
  await expect(dialog(page)).toHaveCount(0);
  await round(page, { Ana: 0, Bob: 3, Cruz: 4 });
  expect(await state(page)).toMatchObject({ active: true, rounds: 1 });
  await expect(dialog(page)).toBeVisible();
});

test('Dos completan en la misma ronda: gana el de menos puntos, y si empatan se pregunta', async ({ page }) => {
  await libre(page);
  await round(page, { Ana: 30, Bob: 30, Cruz: 0 });
  await mark(page, 'Ana');
  await btn(page, LATER).click();
  await mark(page, 'Bob');
  await expect(dialog(page)).toContainText('Ana y Bob ya las completaron.');
  await expect(dialog(page)).toContainText('Gana quien tenga menos puntos entre Ana y Bob.');
  await btn(page, END).click();
  await expect(page.getByRole('dialog', { name: /Hay empate/ })).toContainText('Ana y Bob terminaron igualados');
  await btn(page, 'Victoria compartida').click();
  expect(await medals(page)).toEqual(['🥇Ana', '🥇Bob', '🥉Cruz']);
});

test('Marcar por error: al desmarcar se cierra la pregunta y se olvida la elección', async ({ page }) => {
  await libre(page);
  await mark(page, 'Ana');
  await btn(page, ALL).click();
  await mark(page, 'Ana', 1);
  await expect(dialog(page)).toHaveCount(0);
  await mark(page, 'Ana', 1);
  await expect(btn(page, ALL)).toBeVisible();
});

test('Si se retira quien faltaba, avisa que ya completaron todos', async ({ page }) => {
  await libre(page);
  await round(page, { Ana: 8, Bob: 0, Cruz: 1 });
  await mark(page, 'Ana');
  await btn(page, ALL).click();
  await mark(page, 'Bob');
  await page.evaluate(() => { cartaVm.confirmRetirePlayer(cartaVm.players.find(p => p.name === 'Cruz').id); cartaVm.doRetirePlayer(); });
  await expect(dialog(page)).toContainText('Todos completaron');
});

test('Corregir la última ronda respeta la elección, también en partidas anteriores', async ({ page }) => {
  for (const old of [false, true]) {
    await libre(page);
    await round(page, { Ana: 20, Bob: 0, Cruz: 5 });
    await mark(page, 'Ana');
    await btn(page, END).click();
    if (old) await page.evaluate(() => { const g = cartaVm.games.at(-1); delete g.libreEnd; cartaVm.winnerModal = null; cartaVm.viewGame(g); });
    await btn(page, 'Corregir última ronda').click();
    await page.locator('.score-inp').first().fill('70');
    await btn(page, 'Guardar ronda').click();
    expect(await state(page)).toMatchObject({ active: false, winner: 'Ana', final: { Ana: 70, Bob: 0, Cruz: 5 } });
    await page.evaluate(() => { cartaVm.winnerModal = null; });
  }
});

test('Las reglas explican que se elige, y los textos existen en los tres idiomas', async ({ page }) => {
  await page.evaluate(() => { cartaVm.rulesModal = 'libre'; });
  await expect(page.locator('.rules-body')).toContainText('la app pregunta si la partida termina ahí o sigue');
  await page.evaluate(() => { cartaVm.rulesModal = null; });
  await libre(page);
  await mark(page, 'Ana');
  for (const [lang, text] of [['ca', 'Continuar fins que tothom completi'], ['en', 'Keep playing until everyone completes']]) {
    await page.evaluate(l => { cartaVm.lang = l; }, lang);
    await expect(btn(page, text)).toBeVisible();
  }
});
