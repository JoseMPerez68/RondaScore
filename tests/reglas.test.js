// Reglas de puntaje, probadas solas: sin navegador ni pantalla.  node --test reglas.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

// Se usa el mismo código que publica la app: el bloque que va de los datos estáticos a la mesa compartida
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const from = html.indexOf('const DEF_COMBOS = ['), to = html.indexOf('// ── MESA COMPARTIDA ──\n// Quien anota');
assert.ok(from > 0 && to > from, 'no se encuentra el bloque de reglas');
const R = vm.runInNewContext('(()=>{' + html.slice(from, to) + '\nreturn {roundResult,gameTotals,gameProgress,gameLives,gameLeaders,gameResult,libreDone,nextSeat,clampScore,sanitizeGameData,SCORE_MAX,MAX_PLAYERS};})()', {});
const plain = x => JSON.parse(JSON.stringify(x ?? null));
const eq = (a, b) => assert.deepEqual(plain(a), b);
const game = (gtId, rounds, more = {}) => ({ gtId, pIds: ['a', 'b', 'c'], cIds: [], rounds: rounds.map(([a, b, c]) => ({ scores: { a, b, c } })), ...more });
const all = ['a', 'b', 'c'];

test('ronda de Carioca: el que queda en 0 gana y no suma', () => {
  eq(R.roundResult('fixed', null, all, { a: 0, b: 12, c: 7 }, null), { winner: 'a', scores: { a: 0, b: 12, c: 7 } });
  eq(R.roundResult('fixed', null, all, { a: 5, b: 0, c: 0 }, 'b'), { winner: 'b', scores: { a: 5, b: 0, c: 0 } });
  eq(R.roundResult('fixed', null, all, { a: 5, b: 12, c: 7 }, 'b'), { winner: 'b', scores: { a: 5, b: 0, c: 7 } });
  eq(R.roundResult('fixed', null, all, { a: 0, b: 0, c: 7 }, null), { error: 'err_many_zero' });
  eq(R.roundResult('libre', null, all, { a: 1, b: 2, c: 7 }, null), { error: 'err_no_zero' });
});

test('ronda en los modos de puntos: gana el más bajo o el más alto', () => {
  const s = { a: 5, b: '12', c: -3 };
  eq(R.roundResult('score_low', null, all, s, null), { scores: { a: 5, b: 12, c: -3 }, winner: 'c' });
  eq(R.roundResult('score_high', null, all, s, null).winner, 'b');
  eq(R.roundResult('rounds', 'high', all, s, null).winner, 'b');
  eq(R.roundResult('rounds', 'low', all, s, null).winner, 'c');
  eq(R.roundResult('score_low', null, all, { a: 1e9, b: 'x' }, null).scores, { a: R.SCORE_MAX, b: 0, c: 0 });
});

test('mano de Escoba: un punto por logro y uno por escoba', () => {
  const e = { a: { cartas: true, primera: true, escobas: 1 }, b: { oros: true, settebello: true, escobas: 2 }, c: {} };
  eq(R.roundResult('escoba', null, all, e, null), { scores: { a: 3, b: 4, c: 0 }, winner: 'b' });
});

test('totales y evolución con un jugador que entra a mitad de partida', () => {
  const g = game('llega_pierde', [[10, 0, 0], [5, 20, 3]], { joinedPIds: [{ pid: 'c', startScore: 8 }] });
  eq(R.gameTotals(g), { a: 15, b: 20, c: 11 });
  eq(R.gameProgress(g, 'c'), [8, 8, 11]);
});

test('Llega a X: termina al alcanzar el límite y admite empate', () => {
  const opt = { targetScore: 100 };
  eq(R.gameResult(game('llega_pierde', [[99, 10, 20]], opt), all), null);
  eq(R.gameResult(game('llega_pierde', [[100, 10, 20]], opt), all), ['b']);
  eq(R.gameResult(game('llega_pierde', [[100, 20, 20]], opt), all), ['b', 'c']);
  eq(R.gameResult(game('llega_gana', [[100, 10, 20]], opt), all), ['a']);
  eq(R.gameResult(game('escoba', [[11, 11, 2]], { targetScore: 11 }), all), ['a', 'b']);
});

test('Carioca y rondas fijas: terminan en la última ronda', () => {
  eq(R.gameResult(game('carioca', [[0, 5, 9]], { cIds: ['c1', 'c2'] }), all), null);
  eq(R.gameResult(game('carioca', [[0, 5, 9], [30, 0, 9]], { cIds: ['c1', 'c2'] }), all), ['b']);
  eq(R.gameResult(game('rondas_fijas', [[1, 2, 3]], { totalRounds: 1, roundsWinner: 'high' }), all), ['c']);
});

test('Vidas: se pierde al llegar al límite y queda uno en pie', () => {
  const opt = { targetScore: 50, livesStart: 2 };
  const g = game('vidas', [[50, 10, 0], [49, 45, 0]], opt);
  eq(R.gameLives(g), { livesLeft: { a: 1, b: 1, c: 2 }, cycleScores: { a: 49, b: 0, c: 0 }, lost: { b: true } });
  eq(R.gameLives(g, 0).livesLeft, { a: 1, b: 2, c: 2 });
  eq(R.gameResult(g, all), null);
  eq(R.gameResult(game('vidas', [[50, 50, 0], [50, 50, 0]], opt), all), ['c']);
  // Caen todos a la vez: el empate es entre quienes cayeron en la última ronda
  eq(R.gameResult(game('vidas', [[50, 50, 50], [50, 0, 0], [0, 50, 50]], opt), all), ['b', 'c']);
});

test('Carioca Libre: termina con el primero o cuando completan todos', () => {
  const g = game('libre', [[30, 0, 5]], { cIds: ['c1', 'c2'], doneMap: { a: ['c1', 'c2'], b: ['c1'] } });
  eq(R.libreDone(g, all), ['a']);
  eq(R.gameResult(g, all), null);
  eq(R.gameResult({ ...g, libreEnd: 'first' }, all), ['a']);
  eq(R.gameResult({ ...g, libreEnd: 'all' }, all), null);
  eq(R.gameResult({ ...g, libreEnd: 'all', doneMap: { a: g.cIds, b: g.cIds, c: g.cIds } }, all), ['b']);
});

test('reparto: sigue el orden de la mesa y salta a los retirados', () => {
  eq(R.nextSeat(all, all, 'c'), 'a');
  eq(R.nextSeat(all, ['a', 'c'], 'a'), 'c');
  eq(R.nextSeat(all, ['a', 'c'], 'b'), 'c');
});

test('datos recibidos: se acotan y no se cuelan claves peligrosas', () => {
  const g = R.sanitizeGameData({ id: 'x'.repeat(99), gtId: 'escoba', pIds: Array(50).fill('p'), rounds: [{ scores: { a: 1e12 } }, null, 3], status: 'raro', targetScore: -4 });
  assert.equal(g.id.length, 20);
  assert.equal(g.pIds.length, R.MAX_PLAYERS);
  assert.equal(g.rounds.length, 1);
  assert.equal(g.rounds[0].scores.a, R.SCORE_MAX);
  assert.equal(g.status, 'active');
  assert.equal(g.targetScore, null);
  R.sanitizeGameData(JSON.parse('{"__proto__":{"roto":1},"rounds":[{"scores":{"__proto__":{"roto":1}}}]}'));
  assert.equal({}.roto, undefined);
  assert.equal(R.sanitizeGameData(null), null);
});
