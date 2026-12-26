const path = require('path');
const APP_URL = 'http://localhost:7777/app.html';

async function loadApp(page) {
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.cartaVm);
  // Cerrar cookie banner si aparece
  const cookieBtn = page.locator('button:has-text("Solo necesarias")');
  if (await cookieBtn.count() > 0) await cookieBtn.click();
  await page.waitForTimeout(300);
}

/** Navega a una pestaña por índice (0=Inicio,1=Partida,2=Historial,3=Ajustes) */
async function navTo(page, idx) {
  await page.locator('.nav-item').nth(idx).click();
  await page.waitForTimeout(300);
}

/** Crea un jugador desde Ajustes > Jugadores */
async function crearJugador(page, nombre) {
  await navTo(page, 3); // Ajustes
  // Subtab Jugadores
  const jugadoresTab = page.locator('text=Jugadores').first();
  await jugadoresTab.click();
  await page.waitForTimeout(200);
  // Botón agregar
  await page.locator('button:has-text("Añadir jugador")').click();
  await page.waitForTimeout(200);
  await page.locator('.inp').first().fill(nombre);
  await page.locator('button:has-text("Guardar")').click();
  await page.waitForTimeout(300);
}

/** Inicia una partida Carioca con los jugadores indicados (deben existir) */
async function iniciarPartidaCarioca(page, nombresJugadores) {
  await navTo(page, 0); // Inicio
  await page.locator('button:has-text("Nueva partida")').first().click();
  await page.waitForSelector('.modal', { timeout: 5000 });
  await page.waitForTimeout(300);

  // Paso 1: seleccionar tipo Carioca (primera tarjeta)
  await page.locator('.gt-card').first().click();
  await page.waitForTimeout(400);

  // Paso 2: seleccionar jugadores
  for (const nombre of nombresJugadores) {
    const chip = page.locator('.player-chip').filter({ hasText: nombre });
    if (await chip.count() > 0) {
      await chip.first().click();
    }
    await page.waitForTimeout(200);
  }

  // Siguiente / Iniciar
  let nextBtn = page.locator('button:has-text("Siguiente")');
  if (await nextBtn.count() > 0) await nextBtn.click();
  await page.waitForTimeout(300);

  let iniciarBtn = page.locator('button:has-text("Iniciar partida")');
  if (await iniciarBtn.count() > 0) await iniciarBtn.first().click();
  await page.waitForTimeout(500);
}

// ── Partidas manejadas con la instancia de la app (window.cartaVm) ──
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

module.exports = { APP_URL, loadApp, navTo, crearJugador, iniciarPartidaCarioca, reopen, start, round, join, state };
