// Accesibilidad: diálogos, teclado, orden sin arrastrar y pantallas de 320 px
const { test, expect } = require('@playwright/test');
const { loadApp } = require('./helpers');

const focusIn = (page, sel) => page.evaluate(s => !!document.activeElement.closest(s), sel);
async function withPlayers(page, names = ['Ana', 'Bob', 'Cruz']) {
  await loadApp(page);
  await page.evaluate(ns => {
    const v = window.cartaVm;
    v.cookieConsent = 'rejected';
    for (const n of ns) { v.openNewPlayerModal(); v.pModal.name = n; v.savePlayer(); }
  }, names);
}
async function startGame(page) {
  await page.evaluate(() => {
    const v = window.cartaVm;
    v.openSetup(); v.setup.gameTypeId = 'llega_pierde'; v.onSetupGameTypeChange();
    v.setupNext(); v.setup.pIds = v.players.map(p => p.id); v.setupNext(); v.startGame();
  });
}

test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 320, height: 740 }); });

test('todos los diálogos tienen papel, nombre, foco y dejan el fondo inactivo', async ({ page }) => {
  await withPlayers(page);
  await startGame(page);
  const open = {
    confirmDlg: v => v.manualFinish(),
    retirar: v => { v.confirmDlg = null; v.confirmRetirePlayer(v.game.pIds[0]); },
    incorporar: v => { v.retirePlayerDlg = null; v.openAddPlayer(); },
    ronda: v => { v.addPlayerModal = null; v.openRound(); },
    corregir: v => { v.game.pIds.forEach((x, i) => { v.roundScores[x] = i; }); v.saveRound(); v.openEditScore(v.game, 0, v.game.pIds[0]); },
    jugador: v => { v.editScoreDlg = null; v.openNewPlayerModal(); },
    combinacion: v => { v.pModal.open = false; v.openAddCombo(); },
    juego: v => { v.cModal.open = false; v.openAddCustomGame(); },
    privacidad: v => { v.cgModal.show = false; v.privacyModal = true; },
    reglas: v => { v.privacyModal = false; v.rulesModal = 'carioca'; },
    ganador: v => { v.rulesModal = null; v.endGame(v.game.pIds[0]); },
  };
  for (const [name, fn] of Object.entries(open)) {
    await page.evaluate(`(${fn})(window.cartaVm)`);
    const dlg = page.getByRole('dialog');
    await expect(dlg, name).toHaveCount(1);
    await expect(dlg, name).toHaveAccessibleName(/\S/);
    expect(await focusIn(page, '[role=dialog]'), name).toBe(true);
    expect(await page.evaluate(() => document.querySelector('#app main').inert), name).toBe(true);
  }
  await page.evaluate(() => { window.cartaVm.winnerModal = null; });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('#app > *')].some(e => e.inert))).toBe(false);
});

test('Tab no sale del diálogo y al cerrar el foco vuelve al botón que lo abrió', async ({ page }) => {
  await withPlayers(page);
  await page.evaluate(() => window.cartaVm.nav('settings'));
  const add = page.getByRole('button', { name: /Añadir jugador/ });
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Nuevo jugador' })).toBeVisible();
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Tab'); expect(await focusIn(page, '[role=dialog]')).toBe(true); }
  for (let i = 0; i < 14; i++) { await page.keyboard.press('Shift+Tab'); expect(await focusIn(page, '[role=dialog]')).toBe(true); }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(add).toBeFocused();
});

test('un diálogo sobre otro: al cerrar las reglas se vuelve a la tarjeta del juego', async ({ page }) => {
  await withPlayers(page);
  await page.getByRole('button', { name: /Nueva partida/ }).click();
  const info = page.getByRole('button', { name: 'Ver reglas: Continental' });
  await info.click();
  await expect(page.getByRole('dialog', { name: /Continental/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(info).toBeFocused();
  expect(await page.evaluate(() => window.cartaVm.setup.step)).toBe(1);
});

test('Escape no cierra el resultado ni cambia de pantalla', async ({ page }) => {
  await withPlayers(page);
  await startGame(page);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.cartaVm.view)).toBe('game');
  await page.evaluate(() => { const v = window.cartaVm; v.endGame(v.game.pIds[0]); });
  await page.keyboard.press('Escape');
  await expect(page.locator('.winner-card')).toBeVisible();
});

test('elegir combinaciones y color solo con el teclado', async ({ page }) => {
  await withPlayers(page);
  await page.evaluate(() => {
    const v = window.cartaVm;
    v.openSetup(); v.setup.gameTypeId = 'libre'; v.onSetupGameTypeChange(); v.setupNext(); v.setup.pIds = v.players.map(p => p.id); v.setupNext();
  });
  const combo = page.getByRole('checkbox', { name: /Dos tríos/ }).first();
  await expect(combo).toHaveAttribute('aria-checked', 'true');
  await combo.focus();
  await page.keyboard.press('Space');
  await expect(combo).toHaveAttribute('aria-checked', 'false');
  await page.evaluate(() => { const v = window.cartaVm; v.closeSetup(); v.openNewPlayerModal(); });
  const blue = page.getByRole('button', { name: 'Azul', exact: true });
  await blue.focus();
  await page.keyboard.press('Enter');
  await expect(blue).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.cartaVm.pModal.color)).toBe('#3498db');
});

test('reordenar sin arrastrar: reparto, jugadores, combinaciones y jugador nuevo', async ({ page }) => {
  await withPlayers(page);
  // Orden de reparto
  await page.evaluate(() => {
    const v = window.cartaVm;
    v.openSetup(); v.setup.gameTypeId = 'llega_pierde'; v.onSetupGameTypeChange(); v.setupNext(); v.setup.pIds = v.players.map(p => p.id);
  });
  await page.getByRole('button', { name: 'Subir a Cruz' }).click();
  await expect(page.getByRole('button', { name: 'Subir a Cruz' })).toBeFocused();
  await page.keyboard.press('Enter');
  const names = "ids => ids.map(id => window.cartaVm.pName(id))";
  expect(await page.evaluate(`(${names})(window.cartaVm.setup.pIds)`)).toEqual(['Cruz', 'Ana', 'Bob']);
  await expect(page.locator('.sr-only[role=status]')).toHaveText('Cruz, posición 1 de 3');
  await expect(page.getByRole('button', { name: 'Bajar a Cruz' })).toBeFocused();
  // Jugador nuevo en una partida empezada
  await page.evaluate(() => {
    const v = window.cartaVm;
    v.setupNext(); v.startGame(); v.openAddPlayer(); v.addPlayerModal.step = 'new'; v.addPlayerModal.newName = 'Dani'; v.addPlayerCreateAndPick();
  });
  await page.getByRole('button', { name: 'Subir a Dani' }).click();
  await page.getByRole('button', { name: /Incorporar/ }).click();
  expect(await page.evaluate(`(${names})(window.cartaVm.game.pIds)`)).toEqual(['Cruz', 'Ana', 'Dani', 'Bob']);
  // Ajustes
  await page.evaluate(() => { const v = window.cartaVm; v.nav('settings'); v.stab = 'players'; });
  await page.getByRole('button', { name: 'Bajar a Ana' }).click();
  expect(await page.evaluate(() => window.cartaVm.activePlayers.map(p => p.name))).toEqual(['Bob', 'Ana', 'Cruz', 'Dani']);
  await page.evaluate(() => { window.cartaVm.stab = 'combos'; });
  const second = await page.evaluate(() => window.cartaVm.tabCombos[1].name);
  await page.getByRole('button', { name: 'Subir a ' + second, exact: true }).click();
  await page.reload();
  await page.waitForFunction(() => window.cartaVm);
  expect(await page.evaluate(() => window.cartaVm.tabCombos[0].name)).toBe(second);
  expect(await page.evaluate(() => window.cartaVm.activePlayers.map(p => p.name))).toEqual(['Bob', 'Ana', 'Cruz', 'Dani']);
});

test('sin botones dentro de botones, y borrar del historial no abre la partida', async ({ page }) => {
  await withPlayers(page);
  await startGame(page);
  await page.evaluate(() => {
    const v = window.cartaVm;
    v.openRound(); v.game.pIds.forEach((x, i) => { v.roundScores[x] = i; }); v.saveRound(); v.endGame(v.game.pIds[0]); v.winnerModal = null; v.nav('history');
  });
  await page.getByRole('button', { name: /Eliminar partida del/ }).click();
  await expect(page.locator('.confirm-msg')).toBeVisible();
  expect(await page.evaluate(() => window.cartaVm.detailGame)).toBeNull();
  await page.keyboard.press('Escape');
  await page.evaluate(() => { window.cartaVm.openSetup(); window.cartaVm.installPrompt = true; });
  const nested = await page.evaluate(() => document.querySelectorAll('button button,[role=button] button,button [role=button],[role=button] [role=button]').length);
  expect(nested).toBe(0);
});

for (const lang of ['es', 'ca', 'en']) {
  test(`Ajustes cabe en 320 px (${lang})`, async ({ page }) => {
    await withPlayers(page);
    await page.evaluate(l => { const v = window.cartaVm; v.setLang(l); v.nav('settings'); }, lang);
    for (const tab of ['players', 'combos', 'games']) {
      await page.evaluate(t => { window.cartaVm.stab = t; }, tab);
      const out = await page.evaluate(() => [...document.querySelectorAll('main .card')].filter(c => c.offsetParent).flatMap(c => {
        const R = c.getBoundingClientRect().right;
        return [...c.querySelectorAll('button,input,.list-title')].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > R).map(e => e.className + ':' + e.textContent.trim());
      }));
      expect(out, tab).toEqual([]);
    }
  });
}

test('el aviso de consentimiento se puede responder con un diálogo abierto', async ({ page }) => {
  await page.goto('http://localhost:7777/app.html');
  await page.waitForFunction(() => window.cartaVm);
  await page.getByRole('button', { name: /Nueva partida/ }).click();
  await expect(page.getByRole('dialog', { name: 'Tipo de juego' })).toBeVisible();
  const seen = new Set();
  for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); seen.add(await page.evaluate(() => document.activeElement.textContent.trim())); }
  expect([...seen]).toContain('Solo necesarias');
  await page.getByRole('button', { name: 'Solo necesarias' }).click();
  await expect(page.locator('.consent')).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Tipo de juego' })).toBeVisible();
});

test('la partida cabe en 320 px, también el menú de la cabecera', async ({ page }) => {
  await withPlayers(page);
  await startGame(page);
  const menu = await page.getByRole('button', { name: 'Menú de partida' }).boundingBox();
  expect(menu.x + menu.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('el fondo claro llega hasta el final de una pantalla larga', async ({ page }) => {
  await withPlayers(page);
  await page.evaluate(() => window.cartaVm.nav('settings'));
  const { body, app } = await page.evaluate(() => ({ body: document.body.getBoundingClientRect().height, app: document.getElementById('app').getBoundingClientRect().height }));
  expect(app).toBeGreaterThan(1000);
  expect(body).toBeGreaterThanOrEqual(app);
});

test('los tamaños de texto salen de la escala común', async ({ page }) => {
  await loadApp(page);
  const html = await page.evaluate(() => fetch(location.pathname).then(r => r.text()));
  const loose = [...html.matchAll(/font-size:\s*(\d+)px/g)].map(m => +m[1]).filter(n => n < 36);
  // Por encima de 36 px solo hay cifras y dibujos grandes
  expect(loose).toEqual([]);
});
