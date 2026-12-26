/**
 * T12 – Datos dañados, muchos jugadores, reparto, revancha y teclado de cartas (M-02, M-08, M-09, M-18, m-01 a m-04, m-14).
 */
const { test, expect } = require('@playwright/test');
const { loadApp, reopen, start, round, join, state } = require('./helpers');

test.beforeEach(async ({ page }) => { await loadApp(page); });

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const dealer = page => page.evaluate(() => cartaVm.currentDealerName);
const names = n => Array.from({ length: n }, (_, i) => 'J' + (i + 1));
const retire = (page, name) => page.evaluate(n => { const v = cartaVm; v.confirmRetirePlayer(v.players.find(p => p.name === n).id); v.doRetirePlayer(); }, name);
/** Cambia lo guardado y vuelve a abrir la app */
const damage = async (page, change) => {
  await page.evaluate(src => {
    const d = JSON.parse(localStorage.getItem('cartascore_v1'));
    new Function('d', src)(d);
    localStorage.setItem('cartascore_v1', JSON.stringify(d));
  }, change);
  await reopen(page);
};

test('M-09 – Con 11 jugadores no se pierde ninguno al recargar', async ({ page }) => {
  await start(page, 'llega_pierde', names(11), { targetScore: 100 });
  await round(page, Object.fromEntries(names(11).map((n, i) => [n, i + 1])));
  await reopen(page);
  expect((await state(page)).totals).toEqual(Object.fromEntries(names(11).map((n, i) => [n, i + 1])));
});

test('M-09 – A partir de 20 jugadores avisa en vez de perderlos', async ({ page }) => {
  await start(page, 'llega_pierde', names(20), { targetScore: 100 });
  await page.evaluate(() => cartaVm.openAddPlayer());
  await expect(page.locator('.confirm-msg')).toHaveText('Una partida admite hasta 20 jugadores.');
  await reopen(page);
  expect(await page.evaluate(() => cartaVm.game.pIds.length)).toBe(20);
});

test('M-08 – Retirar a alguien anterior no cambia quién reparte', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob', 'Cruz', 'Dani'], { targetScore: 100 });
  await round(page, { Ana: 1 }); await round(page, { Ana: 1 });
  expect(await dealer(page)).toBe('Cruz');
  await retire(page, 'Ana');
  expect(await dealer(page)).toBe('Cruz');
  await reopen(page);
  expect(await dealer(page)).toBe('Cruz');
  await retire(page, 'Cruz'); // le tocaba: reparte el siguiente
  expect(await dealer(page)).toBe('Dani');
  await round(page, { Bob: 1 });
  expect(await dealer(page)).toBe('Bob');
});

test('M-08 – Incorporar a alguien antes y deshacer conservan a quien reparte', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob', 'Cruz'], { targetScore: 100 });
  await round(page, { Ana: 1 });
  await page.evaluate(() => {
    const v = cartaVm;
    v.openAddPlayer(); v.addPlayerModal.newName = 'Dani'; v.addPlayerCreateAndPick();
    const pid = v.addPlayerModal.pid;
    v.addPlayerModal.pIds = [pid, ...v.addPlayerModal.pIds.filter(x => x !== pid)];
    v.confirmAddPlayer();
  });
  expect(await dealer(page)).toBe('Bob');
  await round(page, { Ana: 1 });
  expect(await dealer(page)).toBe('Cruz');
  await page.evaluate(() => { cartaVm.undoLastRound(); cartaVm.undoLastRound(); });
  expect(await dealer(page)).toBe('Ana');
});

test('M-08 – Las partidas guardadas con el formato anterior siguen con el mismo reparto', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob', 'Cruz'], { targetScore: 100 });
  await round(page, { Ana: 1 }); await round(page, { Ana: 1 });
  await damage(page, 'delete d.game.dealerPid; d.game.dealerIdx=2; d.game.rounds.forEach((r,i)=>{ delete r.dealerPid; r.dealerIdx=i; });');
  expect(await dealer(page)).toBe('Cruz');
  await page.evaluate(() => cartaVm.undoLastRound());
  expect(await dealer(page)).toBe('Bob');
});

test('M-18 – La revancha usa las mismas combinaciones', async ({ page }) => {
  await start(page, 'carioca', ['Ana', 'Bob']);
  const cIds = await page.evaluate(() => { cartaVm.game.cIds = ['c2', 'c5']; return cartaVm.game.cIds; });
  await round(page, { Ana: 0, Bob: 10 });
  await round(page, { Ana: 0, Bob: 10 });
  await page.getByRole('button', { name: /Revancha/ }).click();
  expect(await page.evaluate(() => [...cartaVm.game.cIds])).toEqual(cIds);
  await reopen(page);
  expect(await page.evaluate(() => [...cartaVm.game.cIds])).toEqual(cIds);
  expect(await dealer(page)).toBe('Ana');
});

test('M-02 – Una ronda, una partida o una combinación dañadas no impiden recuperar el resto, y se avisa una vez', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 100, Bob: 5 });
  await page.evaluate(() => { cartaVm.winnerModal = null; });
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 7, Bob: 8 });
  await damage(page, 'd.game.rounds.push(null); d.games.push(null); d.combos.push(null); d.customGames.push(3);');
  await expect(page.locator('.confirm-msg')).toContainText('Recuperamos el resto');
  expect(await state(page)).toMatchObject({ active: true, totals: { Ana: 7, Bob: 8 }, games: 1, winner: 'Bob' });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('cartascore_rescate')).games.length)).toBe(2);
  await reopen(page);
  await expect(page.locator('.confirm-msg')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ active: true, totals: { Ana: 7, Bob: 8 }, games: 1 });
});

test('Los datos sanos no muestran avisos ni crean copias apartadas', async ({ page }) => {
  await start(page, 'escoba', ['Ana', 'Bob'], { targetScore: 11 });
  await round(page, { Ana: 2, Bob: 1 });
  await reopen(page);
  await expect(page.locator('.confirm-msg')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('cartascore_rescate'))).toBe(null);
});

test('m-01 y m-03 – El teclado de cartas conserva lo escrito y muestra la corona', async ({ page }) => {
  await start(page, 'carioca', ['Ana', 'Bob']);
  await page.evaluate(() => cartaVm.openRound());
  await page.locator('.score-inp').nth(1).fill('35');
  await page.locator('.mode-btn').nth(1).click();
  await expect(page.locator('.crown-btn')).toHaveText('👑');
  const scores = () => page.evaluate(() => cartaVm.activePIds.map(p => cartaVm.roundScores[p]));
  expect(await scores()).toEqual([0, 35]);
  await page.locator('.chip-add-zone').first().click();
  await page.locator('.mode-btn').nth(0).click();
  await page.locator('.mode-btn').nth(1).click();
  expect(await scores()).toEqual([30, 35]);
  expect(await page.evaluate(() => cartaVm.activePIds.map(p => cartaVm.chipCounts[p].joker))).toEqual([1, 0]);
});

test('m-02 – Las reglas muestran los valores que usa el teclado de cartas', async ({ page }) => {
  await page.evaluate(() => { cartaVm.chipValues.joker = 50; cartaVm.rulesModal = 'carioca'; });
  await expect(page.locator('.rules-note')).toContainText('Comodín 50 · As 20');
  await page.evaluate(() => { cartaVm.rulesModal = 'continental'; });
  await expect(page.locator('.rules-note')).toContainText('Comodín 30 · As 20');
});

test('m-03 – En Rondas fijas donde gana más, la ronda la gana el puntaje más alto', async ({ page }) => {
  await start(page, 'rondas_fijas', ['Ana', 'Bob'], { totalRounds: 5, roundsWinner: 'high' });
  await round(page, { Ana: 3, Bob: 9 });
  expect(await page.evaluate(() => cartaVm.pName(cartaVm.game.rounds[0].winner))).toBe('Bob');
});

test('m-04 – El gráfico termina en el total de quien se incorporó con puntos', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 10, Bob: 10 });
  await join(page, 'Cruz', 40);
  await round(page, { Ana: 100, Bob: 5, Cruz: 6 });
  const ends = await page.evaluate(() => {
    const v = cartaVm; v.winnerModal = null; v.viewGame(v.games[0]);
    const top = v.detailChart.yTicks.at(-1), zero = v.detailChart.yTicks[0];
    const val = y => Math.round(zero.label + (zero.y - y) / (zero.y - top.y) * (top.label - zero.label));
    return Object.fromEntries(v.detailChart.series.map(s => [s.name, val(s.svgDots.at(-1).y)]));
  });
  expect(ends).toEqual({ Ana: 110, Bob: 15, Cruz: 46 });
});

test('m-14 – El backup incluye las partidas recibidas', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('cartascore_recibidas', JSON.stringify([{ c: 'ABC234', n: 'Mesa de Ana', t: 1, s: 'f', u: 1, d: null }])));
  await page.evaluate(() => { cartaVm.nav('settings'); cartaVm.save(); });
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => cartaVm.exportData())]);
  const file = await download.path();
  await page.evaluate(() => localStorage.removeItem('cartascore_recibidas'));
  await page.evaluate(() => { cartaVm.stab = 'privacy'; });
  await page.evaluate(async text => {
    cartaVm.$refs.importFile = cartaVm.$refs.importFile || {};
    cartaVm.importData({ target: { files: [new File([text], 'b.json')] } });
  }, require('fs').readFileSync(file, 'utf8'));
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cartascore_recibidas') || '')).toContain('Mesa de Ana');
});

test('Botifarra propone 101 puntos y se puede cambiar', async ({ page }) => {
  await start(page, 'llega_gana', ['Ana', 'Bob'], { targetScore: 100 });
  const pick = name => page.evaluate(n => {
    const v = cartaVm, g = v.customGames.find(x => x.name === n);
    v.selectSetupGame(g ? g.id : 'otro', g ? g.name : ''); return v.setup.targetScore;
  }, name);
  await page.evaluate(() => { const v = cartaVm; v.openSetup(); v.setup.gameTypeId = 'llega_gana'; v.onSetupGameTypeChange(); v.setupNext(); v.setupNext(); });
  expect(await pick('Botifarra')).toBe(101);
  expect(await pick('Canasta')).toBe(100);
  await pick('Botifarra');
  await page.getByLabel('Puntos límite').fill('151');
  await btn(page, 'Iniciar partida').click();
  expect(await page.evaluate(() => [cartaVm.game.gameName, cartaVm.game.targetScore])).toEqual(['Botifarra', 151]);
});

test('El historial deja a los retirados al final y sin medalla', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob', 'Cruz'], { targetScore: 100 });
  await round(page, { Ana: 1, Bob: 20, Cruz: 30 });
  await retire(page, 'Ana');
  await round(page, { Bob: 5, Cruz: 80 });
  expect(await page.evaluate(() => { const g = cartaVm.games[0]; return cartaVm.sortedPlayersOfGame(g).map((p, i) => cartaVm.medal(g, p.id, i) + p.name); })).toEqual(['🥇Bob', '🥈Cruz', 'Ana']);
});
