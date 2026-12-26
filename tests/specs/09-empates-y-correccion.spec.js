/**
 * T09 – Empates (M-03), corregir la última ronda (M-04) y ronda a medio escribir (M-10).
 */
const { test, expect } = require('@playwright/test');
const { loadApp, reopen, start, round, state } = require('./helpers');

test.beforeEach(async ({ page }) => { await loadApp(page); });

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const tieDialog = page => page.getByRole('dialog', { name: /Hay empate/ });
const winners = page => page.evaluate(() => cartaVm.gameWinnerDisplay(cartaVm.games.filter(g => g.status === 'finished').pop()));
const medals = page => page.evaluate(() => {
  const g = cartaVm.games.filter(x => x.status === 'finished').pop();
  return cartaVm.sortedPlayersOfGame(g).map((p, i) => cartaVm.medal(g, p.id, i) + p.name);
});
const tie = async (page, gt = 'llega_pierde') => {
  await start(page, gt, ['Ana', 'Bob', 'Cruz'], { targetScore: 100 });
  await round(page, { Ana: 100, Bob: 20, Cruz: 20 });
};

// ── M-03 ──
test('M-03 – Victoria compartida: ganan los dos, en el resultado, el historial y las estadísticas', async ({ page }) => {
  await tie(page);
  await expect(tieDialog(page)).toContainText('Bob y Cruz terminaron igualados');
  await btn(page, 'Victoria compartida').click();
  await expect(page.locator('.winner-name')).toHaveText('Bob y Cruz');
  await reopen(page);
  expect(await winners(page)).toBe('Bob y Cruz');
  expect(await medals(page)).toEqual(['🥇Bob', '🥇Cruz', '🥉Ana']);
  expect(await page.evaluate(() => cartaVm.players.map(p => cartaVm.playerStats[p.id].wins))).toEqual([0, 1, 1]);
});

test('M-03 – Ronda de desempate: decide el ganador sin cambiar los totales', async ({ page }) => {
  await tie(page);
  await btn(page, 'Ronda de desempate').click();
  await expect(page.locator('.tie-inp')).toHaveCount(2);
  await page.locator('.tie-inp').nth(0).fill('15');
  await page.locator('.tie-inp').nth(1).fill('5');
  await btn(page, 'Guardar desempate').click();
  await expect(page.locator('.winner-name')).toHaveText('Cruz');
  await expect(page.locator('.winner-card')).toContainText('Desempate: Bob 15 · Cruz 5');
  await reopen(page);
  expect(await state(page)).toMatchObject({ winner: 'Cruz', final: { Ana: 100, Bob: 20, Cruz: 20 } });
  expect(await medals(page)).toEqual(['🥇Cruz', '🥈Bob', '🥉Ana']);
});

test('M-03 – Si el desempate también termina igualado, vuelve a preguntar', async ({ page }) => {
  await tie(page);
  await btn(page, 'Ronda de desempate').click();
  await page.locator('.tie-inp').nth(0).fill('7');
  await page.locator('.tie-inp').nth(1).fill('7');
  await btn(page, 'Guardar desempate').click();
  await expect(btn(page, 'Victoria compartida')).toBeVisible();
});

test('M-03 – El empate sin resolver no se pierde al recargar', async ({ page }) => {
  await tie(page);
  await reopen(page);
  expect((await state(page)).active).toBe(true);
  await page.evaluate(() => cartaVm.nav('game'));
  await expect(tieDialog(page)).toBeVisible();
});

test('M-03 – En Escoba el desempate lo gana quien tiene más puntos', async ({ page }) => {
  await start(page, 'escoba', ['Ana', 'Bob'], { targetScore: 11 });
  await round(page, { Ana: 11, Bob: 11 });
  await btn(page, 'Ronda de desempate').click();
  await page.locator('.tie-inp').nth(1).fill('3');
  await btn(page, 'Guardar desempate').click();
  await expect(page.locator('.winner-name')).toHaveText('Bob');
});

test('M-03 – En Vidas empatan solo quienes cayeron en la última ronda', async ({ page }) => {
  await start(page, 'vidas', ['Ana', 'Bob', 'Cruz'], { livesStart: 1, targetScore: 50 });
  await round(page, { Ana: 50, Bob: 0, Cruz: 0 });
  await round(page, { Ana: 0, Bob: 50, Cruz: 50 });
  await expect(tieDialog(page)).toContainText('Bob y Cruz terminaron igualados');
});

test('M-03 – Carioca empatada y terminar a mano también preguntan; sin empate no', async ({ page }) => {
  await start(page, 'carioca', ['Ana', 'Bob']);
  await page.evaluate(() => { cartaVm.game.cIds.splice(2); });
  await round(page, { Ana: 0, Bob: 10 });
  await round(page, { Ana: 10, Bob: 0 });
  await expect(tieDialog(page)).toBeVisible();
  await btn(page, 'Victoria compartida').click();
  await page.evaluate(() => { cartaVm.winnerModal = null; });

  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 5, Bob: 5 });
  await page.evaluate(() => cartaVm.manualFinish());
  await expect(page.locator('.confirm-msg')).toContainText('Hay empate entre Ana y Bob');
  await btn(page, 'Confirmar').click();
  await expect(tieDialog(page)).toBeVisible();
  await btn(page, 'Victoria compartida').click();
  await page.evaluate(() => { cartaVm.winnerModal = null; });

  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 100, Bob: 5 });
  await expect(tieDialog(page)).toHaveCount(0);
  await expect(page.locator('.winner-name')).toHaveText('Bob');
});

// ── M-04 ──
const finished = async page => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 40, Bob: 30 });
  await round(page, { Ana: 60, Bob: 10 });
};

test('M-04 – Corregir la última ronda reabre la partida si ya no se llega al límite', async ({ page }) => {
  await finished(page);
  await btn(page, 'Corregir última ronda').click();
  await expect(page.locator('.score-inp').first()).toHaveValue('60');
  await page.locator('.score-inp').first().fill('6');
  await btn(page, 'Guardar ronda').click();
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: true, rounds: 2, games: 0, totals: { Ana: 46, Bob: 40 } });
});

test('M-04 – Desde el historial: cambia el ganador y la partida sigue terminada', async ({ page }) => {
  await finished(page);
  await page.evaluate(() => { cartaVm.winnerModal = null; cartaVm.viewGame(cartaVm.games[0]); });
  await btn(page, 'Corregir última ronda').click();
  await page.locator('.score-inp').nth(0).fill('10');
  await page.locator('.score-inp').nth(1).fill('80');
  await btn(page, 'Guardar ronda').click();
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: false, games: 1, winner: 'Ana', final: { Ana: 50, Bob: 110 } });
});

test('M-04 – Cancelar o recargar a mitad de la corrección no cambia nada', async ({ page }) => {
  await finished(page);
  const saved = () => page.evaluate(() => localStorage.getItem('cartascore_v1'));
  const before = await saved();
  await btn(page, 'Corregir última ronda').click();
  await page.locator('.score-inp').first().fill('1');
  await btn(page, 'Cancelar').click();
  await expect(page.locator('.winner-name')).toHaveText('Bob');
  expect(await saved()).toBe(before);
  await btn(page, 'Corregir última ronda').click();
  await page.locator('.score-inp').first().fill('1');
  await reopen(page);
  expect(await saved()).toBe(before);
  expect(await state(page)).toMatchObject({ active: false, winner: 'Bob', final: { Ana: 100, Bob: 40 } });
});

test('M-04 – Si hay otra partida en curso, queda en pausa y no se pierde', async ({ page }) => {
  await finished(page);
  await page.evaluate(() => { cartaVm.winnerModal = null; });
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 500 });
  await round(page, { Ana: 7, Bob: 8 });
  await page.evaluate(() => cartaVm.correctLastRound(cartaVm.games.find(g => g.status === 'finished')));
  await btn(page, 'Cancelar').click();
  expect(await state(page)).toMatchObject({ active: true, totals: { Ana: 7, Bob: 8 } });
  await page.evaluate(() => cartaVm.correctLastRound(cartaVm.games.find(g => g.status === 'finished')));
  await page.locator('.score-inp').first().fill('1');
  await btn(page, 'Guardar ronda').click();
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: true, totals: { Ana: 41, Bob: 40 } });
  expect(await page.evaluate(() => cartaVm.pausedGames.map(g => Object.values(g.rounds[0].scores)))).toEqual([[7, 8]]);
});

test('M-04 – Una partida terminada a mano sigue terminada después de corregir', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 4, Bob: 3 });
  await page.evaluate(() => { cartaVm.manualFinish(); cartaVm.confirmDlg.ok(); });
  await btn(page, 'Corregir última ronda').click();
  await page.locator('.score-inp').first().fill('1');
  await btn(page, 'Guardar ronda').click();
  expect(await state(page)).toMatchObject({ active: false, winner: 'Ana', final: { Ana: 1, Bob: 3 } });
});

test('M-04 – La última ronda de Escoba y de Carioca se abre con lo anotado', async ({ page }) => {
  await start(page, 'escoba', ['Ana', 'Bob'], { targetScore: 11 });
  await round(page, { Ana: 11, Bob: 2 });
  await btn(page, 'Corregir última ronda').click();
  expect(await page.evaluate(() => cartaVm.activePIds.map(p => cartaVm.escobaRound[p].escobas))).toEqual([11, 2]);
  await btn(page, 'Cancelar').click();
  await page.evaluate(() => { cartaVm.winnerModal = null; });

  await start(page, 'carioca', ['Ana', 'Bob']);
  await page.evaluate(() => { cartaVm.game.cIds.splice(2); });
  await round(page, { Ana: 0, Bob: 10 });
  await round(page, { Ana: 0, Bob: 25 });
  await btn(page, 'Corregir última ronda').click();
  expect(await page.evaluate(() => [cartaVm.pName(cartaVm.roundWinner), cartaVm.game.round, cartaVm.currentDealerName])).toEqual(['Ana', 1, 'Bob']);
  await page.locator('.score-inp').first().fill('35');
  await btn(page, 'Guardar ronda').click();
  expect(await state(page)).toMatchObject({ winner: 'Ana', final: { Ana: 0, Bob: 45 } });
});

// ── M-10 ──
test('M-10 – Una ronda a medio escribir se recupera al recargar', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await page.evaluate(() => cartaVm.openRound());
  await page.locator('.score-inp').first().fill('37');
  await reopen(page);
  await expect(page.locator('.score-inp').first()).toHaveValue('37');
  await page.locator('.score-inp').nth(1).fill('5');
  await btn(page, 'Guardar ronda').click();
  await reopen(page);
  expect(await state(page)).toMatchObject({ rounds: 1, totals: { Ana: 37, Bob: 5 } });
  expect(await page.evaluate(() => cartaVm.showRound)).toBe(false);
});

test('M-10 – Se recuperan también la Escoba y el teclado de cartas; cancelar descarta', async ({ page }) => {
  await start(page, 'escoba', ['Ana', 'Bob'], { targetScore: 11 });
  await page.evaluate(() => { cartaVm.openRound(); cartaVm.escobaRound[cartaVm.activePIds[0]].cartas = true; });
  await reopen(page);
  expect(await page.evaluate(() => cartaVm.showRound && cartaVm.escobaRound[cartaVm.activePIds[0]].cartas)).toBe(true);
  await btn(page, 'Cancelar').click();
  await reopen(page);
  expect(await page.evaluate(() => cartaVm.showRound)).toBe(false);

  await start(page, 'carioca', ['Ana', 'Bob']);
  await page.evaluate(() => { const v = cartaVm; v.setRoundInputMode('chips'); v.openRound(); v.tapChip(v.activePIds[0], v.cardChips[0]); v.chipNext(); });
  await reopen(page);
  expect(await page.evaluate(() => { const v = cartaVm; return [v.showRound, v.roundScores[v.activePIds[0]], v.chipCounts[v.activePIds[0]].joker, v.chipPlayerIdx]; })).toEqual([true, 30, 1, 1]);
});

test('M-10 – La actualización automática espera a que se guarde la ronda y se cierre el resultado', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  const updated = () => page.evaluate(() => window.__skip || 0);
  await page.evaluate(() => { cartaVm.autoUpdate = true; cartaVm.openRound(); cartaVm.swUpdate = { postMessage() { window.__skip = 1; } }; });
  await page.waitForTimeout(300);
  expect(await updated()).toBe(0);
  await page.locator('.score-inp').first().fill('100');
  await page.locator('.score-inp').nth(1).fill('1');
  await btn(page, 'Guardar ronda').click();
  await expect(page.locator('.winner-name')).toHaveText('Bob');
  expect(await updated()).toBe(0);
  await btn(page, 'Historial').last().click();
  await expect.poll(updated).toBe(1);
});
