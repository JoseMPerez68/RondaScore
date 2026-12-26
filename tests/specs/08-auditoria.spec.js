/**
 * T08 – Hallazgos bloqueantes y críticos de la auditoría del 24-12-2026.
 * Los resultados esperados están calculados a mano. La partida se maneja con la instancia de la app
 * (window.cartaVm) y las comprobaciones se hacen sobre lo que queda guardado y lo que se ve.
 */
const { test, expect } = require('@playwright/test');
const { APP_URL, loadApp } = require('./helpers');

test.beforeEach(async ({ page }) => { await loadApp(page); });

const reopen = async page => {
  await page.reload();
  await page.waitForFunction(() => window.cartaVm);
};

/** Crea los jugadores y arranca una partida pasando por los pasos del asistente */
const start = (page, gtId, names, set = {}) => page.evaluate(([gtId, names, set]) => {
  const v = cartaVm;
  for (const name of names) {
    if (v.players.some(p => p.name === name)) continue;
    v.openNewPlayerModal(); v.pModal.name = name; v.savePlayer();
  }
  v.openSetup();
  v.setup.gameTypeId = gtId; v.onSetupGameTypeChange(); v.setupNext();
  v.setup.pIds = names.map(n => v.players.find(p => p.name === n).id);
  v.setupNext();
  Object.assign(v.setup, set);
  v.startGame();
}, [gtId, names, set]);

/** Anota una ronda: { Ana: 10, Bob: 20 } */
const round = (page, scores) => page.evaluate(scores => {
  const v = cartaVm;
  v.openRound();
  for (const [n, pts] of Object.entries(scores)) {
    const id = v.players.find(p => p.name === n).id;
    if (v.isEscoba) v.escobaRound[id].escobas = pts; else v.roundScores[id] = pts;
  }
  v.saveRound();
}, scores);

const join = (page, name, startScore) => page.evaluate(([name, startScore]) => {
  const v = cartaVm;
  v.openAddPlayer(); v.addPlayerModal.newName = name; v.addPlayerCreateAndPick();
  const proposed = v.addPlayerModal.startScore;
  if (startScore !== null) v.addPlayerModal.startScore = startScore;
  v.confirmAddPlayer();
  return proposed;
}, [name, startScore ?? null]);

const state = page => page.evaluate(() => {
  const v = cartaVm;
  const byName = o => o && Object.fromEntries(Object.entries(o).map(([id, x]) => [v.pName(id), x]));
  const last = v.games.filter(g => g.status === 'finished').pop();
  return {
    active: v.hasGame, totals: byName(v.totals), rounds: v.game && v.game.rounds.length,
    lives: byName(v.livesState && v.livesState.livesLeft), cycle: byName(v.livesState && v.livesState.cycleScores),
    winner: last && v.pName(last.winner), final: last && byName(last.final), games: v.games.length, msg: v.confirmDlg && v.confirmDlg.msg,
  };
});

// ── B-01 ──
/** Llena el historial con `n` partidas terminadas de Carioca de 10 rondas */
const fillHistory = (page, n) => page.evaluate(n => {
  const v = cartaVm;
  const [a, b] = v.players.map(p => p.id);
  for (let i = 0; i < n; i++) {
    const rounds = Array.from({ length: 10 }, (_, r) => ({ roundNum: r + 1, cId: 'c1', winner: a, scores: { [a]: 0, [b]: 10 } }));
    v.games.push({ id: 'h' + i, date: '2026-01-01T00:00:00.000Z', gtId: 'carioca', status: 'finished', pIds: [a, b], cIds: [], rounds, round: 9, winner: a, final: { [a]: 0, [b]: 100 }, doneMap: {} });
  }
  v.save();
  return localStorage.getItem('cartascore_v1').length;
}, n);

test('B-01 – Un historial de más de 500.000 caracteres y 500 partidas se conserva', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 10, Bob: 20 });
  expect(await fillHistory(page, 700)).toBeGreaterThan(500000);
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: true, games: 700, totals: { Ana: 10, Bob: 20 } });
  await round(page, { Ana: 1, Bob: 1 });
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: true, games: 700, totals: { Ana: 11, Bob: 21 } });
});

test('B-01 – Un backup grande se exporta y se importa completo', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob']);
  await fillHistory(page, 700);
  const backup = await page.evaluate(() => JSON.stringify({ app: 'CartaScore', version: 1, data: { cartascore_v1: localStorage.getItem('cartascore_v1') } }));
  await loadApp(page);
  expect((await state(page)).games).toBe(0);
  const reloaded = page.waitForEvent('load');
  await page.evaluate(b => cartaVm.importData({ target: { files: [new File([b], 'b.json')] } }), backup).catch(() => {});
  await reloaded;
  await page.waitForFunction(() => window.cartaVm);
  expect((await state(page)).games).toBe(700);
});

test('B-01 – Un backup dañado no toca los datos actuales', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob']);
  const before = await page.evaluate(() => localStorage.getItem('cartascore_v1'));
  const backup = JSON.stringify({ app: 'CartaScore', data: { cartascore_v1: '{"players":[' } });
  await page.evaluate(b => {
    cartaVm.importData({ target: { files: [new File([b], 'b.json')] } });
  }, backup);
  await page.waitForFunction(() => cartaVm.importStatus);
  expect(await page.evaluate(() => cartaVm.importStatus.ok)).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('cartascore_v1'))).toBe(before);
});

test('B-01 – Si no se puede guardar, la app avisa y no dice que guardó', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob']);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('lleno', 'QuotaExceededError'); }; });
  await round(page, { Ana: 10, Bob: 20 });
  await expect(page.locator('.confirm-msg')).toContainText('No se pudo guardar');
  await expect(page.locator('body')).not.toContainText('Ronda 1 guardada');
});

test('B-01 – Los datos ilegibles se apartan antes de sobrescribirlos', async ({ page }) => {
  await page.evaluate(() => { cartaVm._noSave = true; localStorage.setItem('cartascore_v1', '{"players":[{"id":"x"'); });
  await reopen(page);
  await expect(page.locator('.confirm-msg')).toContainText('No se pudieron leer');
  await start(page, 'llega_pierde', ['Ana', 'Bob']);
  expect(await page.evaluate(() => localStorage.getItem('cartascore_rescate'))).toBe('{"players":[{"id":"x"');
});

// ── C-01 ──
const repeat = async page => {
  await page.evaluate(() => { cartaVm.pauseGame(); });
  await page.getByRole('button', { name: /Repetir última configuración/ }).click();
};

test('C-01 – Repetir configuración: la Escoba termina en su objetivo', async ({ page }) => {
  await start(page, 'escoba', ['Ana', 'Bob'], { targetScore: 15 });
  await repeat(page);
  await round(page, { Ana: 14, Bob: 3 });
  expect((await state(page)).active).toBe(true);
  await round(page, { Ana: 1, Bob: 0 });
  expect(await state(page)).toMatchObject({ active: false, winner: 'Ana', final: { Ana: 15, Bob: 3 } });
});

test('C-01 – Repetir configuración: Rondas fijas conserva número de rondas y quién gana', async ({ page }) => {
  await start(page, 'rondas_fijas', ['Ana', 'Bob'], { totalRounds: 2, roundsWinner: 'high', gameName: 'Mi juego' });
  await repeat(page);
  expect(await page.evaluate(() => cartaVm.game.gameName)).toBe('Mi juego');
  await round(page, { Ana: 10, Bob: 5 });
  await round(page, { Ana: 10, Bob: 5 });
  expect(await state(page)).toMatchObject({ active: false, winner: 'Ana', final: { Ana: 20, Bob: 10 } });
});

test('C-01 – Repetir configuración: Vidas conserva vidas y límite', async ({ page }) => {
  await start(page, 'vidas', ['Ana', 'Bob'], { livesStart: 2, targetScore: 50 });
  await repeat(page);
  await round(page, { Ana: 0, Bob: 50 });
  expect(await state(page)).toMatchObject({ active: true, lives: { Ana: 2, Bob: 1 } });
  await round(page, { Ana: 0, Bob: 50 });
  expect(await state(page)).toMatchObject({ active: false, winner: 'Ana' });
});

test('C-01 – Repetir configuración: Carioca conserva las combinaciones elegidas', async ({ page }) => {
  await start(page, 'carioca', ['Ana', 'Bob']);
  await page.evaluate(() => { cartaVm.game.cIds.splice(2); cartaVm.lastCfg.cIds.splice(2); });
  await repeat(page);
  expect(await page.evaluate(() => cartaVm.game.cIds.length)).toBe(2);
});

// ── C-02 ──
test('C-02 – El puntaje de inicio cuenta para terminar "Llega a X — pierde"', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 10, Bob: 20 });
  await join(page, 'Cruz', 80);
  await round(page, { Ana: 5, Bob: 0, Cruz: 19 });
  expect(await state(page)).toMatchObject({ active: true, totals: { Ana: 15, Bob: 20, Cruz: 99 } });
  await round(page, { Ana: 0, Bob: 0, Cruz: 1 });
  expect(await state(page)).toMatchObject({ active: false, winner: 'Ana', final: { Ana: 15, Bob: 20, Cruz: 100 } });
});

test('C-02 – El puntaje de inicio cuenta en "Llega a X — gana" y en Escoba', async ({ page }) => {
  for (const [gt, target] of [['llega_gana', 100], ['escoba', 15]]) {
    await start(page, gt, ['Ana', 'Bob'], { targetScore: target });
    await round(page, { Ana: 1, Bob: 2 });
    await join(page, 'Cruz ' + target, target - 5);
    await round(page, { Ana: 1, Bob: 1, ['Cruz ' + target]: 5 });
    expect(await state(page)).toMatchObject({ active: false, winner: 'Cruz ' + target });
    await page.evaluate(() => { cartaVm.winnerModal = null; });
  }
});

test('C-02 – En Vidas el puntaje de inicio cuenta en el ciclo y 💔 sale solo donde se perdió la vida', async ({ page }) => {
  await start(page, 'vidas', ['Ana', 'Bob'], { livesStart: 3, targetScore: 100 });
  await round(page, { Ana: 20, Bob: 100 });
  await round(page, { Ana: 20, Bob: 10 });
  // Se propone el peor ciclo actual (Ana 40), no el total acumulado (Bob 110)
  expect(await join(page, 'Cruz', 30)).toBe(40);
  await round(page, { Ana: 0, Bob: 0, Cruz: 25 });
  expect(await state(page)).toMatchObject({ lives: { Ana: 3, Bob: 2, Cruz: 3 }, cycle: { Ana: 40, Bob: 10, Cruz: 55 } });
  await round(page, { Ana: 0, Bob: 0, Cruz: 45 });
  expect(await state(page)).toMatchObject({ lives: { Ana: 3, Bob: 2, Cruz: 2 }, cycle: { Cruz: 0 } });
  const lost = await page.evaluate(() => cartaVm.game.pIds.map(pid => [0, 1, 2, 3].filter(i => cartaVm.roundLostLife(i, pid))));
  expect(lost).toEqual([[], [0], [3]]);
});

test('C-02 – En Vidas no se admite un inicio igual o mayor que el límite', async ({ page }) => {
  await start(page, 'vidas', ['Ana', 'Bob'], { livesStart: 3, targetScore: 100 });
  await join(page, 'Cruz', 100);
  const s = await state(page);
  expect(s.msg).toContain('menor que el límite de 100');
  expect(s.totals).toEqual({ Ana: 0, Bob: 0 });
});

// ── C-03 ──
test('C-03 – Un Continental después de una Carioca usa sus propias combinaciones', async ({ page }) => {
  await start(page, 'carioca', ['Ana', 'Bob']);
  expect(await page.evaluate(() => cartaVm.game.cIds.length)).toBe(10);
  await start(page, 'continental', ['Ana', 'Bob']);
  const ok = await page.evaluate(() => {
    const own = cartaVm.activeContinentalCombos.map(c => c.id);
    return JSON.stringify(cartaVm.game.cIds) === JSON.stringify(own) && own.length === 7;
  });
  expect(ok).toBe(true);
});

test('C-03 – Si se repite el mismo juego se mantienen las combinaciones elegidas', async ({ page }) => {
  await start(page, 'carioca', ['Ana', 'Bob']);
  await page.evaluate(() => { cartaVm.lastCfg.cIds.splice(3); });
  await start(page, 'carioca', ['Ana', 'Bob']);
  expect(await page.evaluate(() => cartaVm.game.cIds.length)).toBe(3);
});

// ── C-04 ──
test('C-04 – Un puntaje negativo o mayor que 9.999 no cambia al recargar', async ({ page }) => {
  await start(page, 'llega_gana', ['Ana', 'Bob'], { targetScore: 50000 });
  await round(page, { Ana: 30, Bob: 12000 });
  // Se escribe -10 en el campo, como lo haría una persona
  await page.evaluate(() => { cartaVm.roundInputMode = 'number'; cartaVm.nav('game'); cartaVm.openRound(); });
  await page.locator('.score-inp').first().click();
  await page.keyboard.type('-10');
  await page.getByRole('button', { name: 'Guardar ronda' }).click();
  expect((await state(page)).totals).toEqual({ Ana: 20, Bob: 12000 });
  await reopen(page);
  expect((await state(page)).totals).toEqual({ Ana: 20, Bob: 12000 });
});

test('C-04 – Corregir un puntaje admite negativos', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob']);
  await round(page, { Ana: 30, Bob: 5 });
  await page.evaluate(() => { const v = cartaVm; v.openEditScore(v.game, 0, v.game.pIds[0]); v.editScoreDlg.value = -10; v.saveEditedScore(); });
  await reopen(page);
  expect((await state(page)).totals).toEqual({ Ana: -10, Bob: 5 });
});

// ── C-05 ──
test('C-05 – Cambiar algo en una segunda pestaña no borra rondas de la primera', async ({ page, context }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 1000 });
  const other = await context.newPage();
  await other.goto(APP_URL);
  await other.waitForFunction(() => window.cartaVm);
  for (let i = 0; i < 3; i++) await round(page, { Ana: 10, Bob: 20 });
  // La segunda pestaña se pone al día sola
  await expect.poll(() => other.evaluate(() => cartaVm.game.rounds.length)).toBe(3);
  await other.evaluate(() => cartaVm.setLang('ca'));
  await reopen(page);
  expect(await state(page)).toMatchObject({ rounds: 3, totals: { Ana: 30, Bob: 60 } });
});

test('C-05 – Una pestaña que no se enteró del cambio no sobrescribe y avisa', async ({ page, context }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 1000 });
  const other = await context.newPage();
  // Pestaña congelada en segundo plano: no recibe los avisos del navegador
  await other.addInitScript(() => window.addEventListener('storage', e => e.stopImmediatePropagation(), true));
  await other.goto(APP_URL);
  await other.waitForFunction(() => window.cartaVm);
  await round(page, { Ana: 10, Bob: 20 });
  expect((await state(other)).rounds).toBe(0);
  await round(other, { Ana: 99, Bob: 99 });
  await expect(other.locator('.confirm-msg')).toContainText('otra pestaña');
  expect(await state(other)).toMatchObject({ rounds: 1, totals: { Ana: 10, Bob: 20 } });
  await reopen(page);
  expect(await state(page)).toMatchObject({ rounds: 1, totals: { Ana: 10, Bob: 20 } });
  // Repetido el cambio, se guarda
  await round(other, { Ana: 1, Bob: 1 });
  await expect.poll(async () => (await state(page)).rounds).toBe(2);
});

test('C-05 – Borrar todos los datos en una pestaña no los hace reaparecer desde otra', async ({ page, context }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob']);
  const other = await context.newPage();
  await other.goto(APP_URL);
  await other.waitForFunction(() => window.cartaVm);
  await page.evaluate(() => cartaVm.clearAllData());
  await expect.poll(() => other.evaluate(() => window.cartaVm ? cartaVm.players.length : -1).catch(() => -1)).toBe(0);
});

// ── C-06 ──
test('C-06 – El historial de Escoba da el oro a quien tiene más puntos', async ({ page }) => {
  await start(page, 'escoba', ['Bob', 'Ana'], { targetScore: 11 });
  await round(page, { Ana: 11, Bob: 2 });
  await page.evaluate(() => { cartaVm.winnerModal = null; cartaVm.viewGame(cartaVm.games[0]); });
  const order = await page.evaluate(() => cartaVm.sortedPlayersOfGame(cartaVm.detailGame).map(p => p.name));
  expect(order).toEqual(['Ana', 'Bob']);
});
