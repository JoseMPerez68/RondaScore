/**
 * T11 – Corregir un puntaje puede terminar la partida (M-06).
 */
const { test, expect } = require('@playwright/test');
const { loadApp, reopen, start, round, join, state } = require('./helpers');

test.beforeEach(async ({ page }) => { await loadApp(page); });

const btn = (page, name) => page.getByRole('button', { name, exact: true });
const msg = page => page.locator('.confirm-msg');
/** Corrige con el diálogo el puntaje de un jugador en una ronda (desde 1) */
const fix = async (page, name, r, pts) => {
  await page.evaluate(([name, r]) => { const v = cartaVm; v.nav('game'); v.openEditScore(v.game, r - 1, v.players.find(p => p.name === name).id); }, [name, r]);
  await page.evaluate(pts => { cartaVm.editScoreDlg.value = pts; cartaVm.saveEditedScore(); }, pts);
};

test('Corregir a más del límite ofrece terminar, y termina con el ganador correcto', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 12, Bob: 30 });
  await fix(page, 'Ana', 1, 120);
  await expect(msg(page)).toContainText('Gana Bob');
  await btn(page, 'Confirmar').click();
  await expect(page.locator('.winner-name')).toHaveText('Bob');
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: false, winner: 'Bob', final: { Ana: 120, Bob: 30 } });
});

test('Cancelar permite corregir otro puntaje; si ya no se pasa, la partida sigue', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 40, Bob: 70 });
  await round(page, { Ana: 40, Bob: 5 });
  await fix(page, 'Ana', 1, 70);
  await btn(page, 'Cancelar').click();
  await fix(page, 'Ana', 2, 5);
  await expect(msg(page)).toHaveCount(0);
  await reopen(page);
  expect(await state(page)).toMatchObject({ active: true, rounds: 2, totals: { Ana: 75, Bob: 75 } });
});

test('Si se cancela y se sigue pasado del límite, termina al guardar la próxima ronda', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 12, Bob: 30 });
  await fix(page, 'Ana', 1, 120);
  await btn(page, 'Cancelar').click();
  await round(page, { Ana: 0, Bob: 5 });
  expect(await state(page)).toMatchObject({ active: false, winner: 'Bob' });
});

test('Con empate avisa y deja elegir cómo resolverlo', async ({ page }) => {
  await start(page, 'llega_pierde', ['Ana', 'Bob', 'Cruz'], { targetScore: 100 });
  await round(page, { Ana: 12, Bob: 30, Cruz: 30 });
  await fix(page, 'Ana', 1, 100);
  await expect(msg(page)).toContainText('empate entre Bob y Cruz');
  await btn(page, 'Confirmar').click();
  await expect(page.getByRole('dialog', { name: /Hay empate/ })).toBeVisible();
});

test('También en Vidas y al corregir el puntaje de incorporación', async ({ page }) => {
  await start(page, 'vidas', ['Ana', 'Bob'], { livesStart: 1, targetScore: 50 });
  await round(page, { Ana: 5, Bob: 10 });
  await fix(page, 'Bob', 1, 50);
  await expect(msg(page)).toContainText('Gana Ana');
  await btn(page, 'Confirmar').click();
  await page.evaluate(() => { cartaVm.winnerModal = null; });

  await start(page, 'llega_pierde', ['Ana', 'Bob'], { targetScore: 100 });
  await round(page, { Ana: 5, Bob: 10 });
  await join(page, 'Cruz', 20);
  await page.evaluate(() => { const v = cartaVm; v.openEditStartScore(v.players.find(p => p.name === 'Cruz').id); v.editStartScoreDlg.value = 100; v.saveEditedStartScore(); });
  await expect(msg(page)).toContainText('Gana Ana');
});

test('Una corrección normal no pregunta nada', async ({ page }) => {
  for (const [gt, cfg] of [['llega_pierde', { targetScore: 100 }], ['carioca', {}], ['libre', {}]]) {
    await start(page, gt, ['Ana', 'Bob'], cfg);
    await round(page, { Ana: 0, Bob: 10 });
    await fix(page, 'Bob', 1, 20);
    await expect(msg(page)).toHaveCount(0);
    expect(await state(page)).toMatchObject({ active: true, totals: { Ana: 0, Bob: 20 } });
  }
});
