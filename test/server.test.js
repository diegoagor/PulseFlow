/*
 * Pruebas del backend con los servicios de Apps Script simulados.
 * Ejecutar:  node test/server.test.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ctx = vm.createContext({ console, TextEncoder, TextDecoder, btoa, atob, Date, JSON, Math });
const root = path.join(__dirname, '..');
vm.runInContext(fs.readFileSync(path.join(__dirname, 'gas-mocks.js'), 'utf8'), ctx);
for (const f of fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.gs')).sort()) {
  vm.runInContext(fs.readFileSync(path.join(root, 'src', f), 'utf8'), ctx, { filename: f });
}
const G = ctx;

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok  -', name); } catch (e) { console.error('FAIL-', name, '\n', e); process.exitCode = 1; }
}
function throwsMsg(fn, re) {
  try { fn(); } catch (e) { assert.match(e.message, re); return; }
  assert.fail('Se esperaba un error ' + re);
}

let tokA, tokB, userA, sessA, sessB;

test('setup crea pestañas y carga el catálogo', () => {
  const r = G.setup();
  assert.ok(r.modalities === 4, 'modalidades: ' + r.modalities);
  assert.ok(r.exercises > 60, 'ejercicios: ' + r.exercises);
  assert.ok(G.__SS.getSheetByName('Series'));
  assert.ok(!G.__SS.getSheetByName('Hoja 1'), 'la hoja por defecto se borra');
  const again = G.setup();
  assert.strictEqual(again.exercises, 0, 'volver a ejecutar no duplica');
});

test('crear usuarios y login con PIN', () => {
  const a = G.apiCreateUser('Diego', '1234', '');
  tokA = a.token; userA = a.user;
  tokB = G.apiCreateUser('Amigo', '5678', '').token;
  throwsMsg(() => G.apiCreateUser('diego', '1111', ''), /Ya existe/);
  throwsMsg(() => G.apiCreateUser('X', '12', ''), /nombre|PIN/);
  assert.ok(G.apiLogin(userA.id, '1234').token);
  throwsMsg(() => G.apiLogin(userA.id, '0000'), /PIN incorrecto/);
  assert.deepStrictEqual([...G.apiPublicUsers().users.map((u) => u.nombre)], ['Diego', 'Amigo']);
  const row = G.readRows_('users')[0];
  assert.notStrictEqual(row.pin_hash, '1234', 'el PIN no se guarda en claro');
});

test('bloqueo tras 5 PIN incorrectos', () => {
  const id = G.apiPublicUsers().users[1].id;
  for (let i = 0; i < 5; i++) { try { G.apiLogin(id, '0000'); } catch (e) {} }
  throwsMsg(() => G.apiLogin(id, '5678'), /Demasiados intentos/);
  G.__cache['pinfail:' + id] = '0';
});

test('token alterado o caducado se rechaza', () => {
  throwsMsg(() => G.apiBootstrap(tokA.slice(0, -2) + 'xx'), /AUTH/);
  throwsMsg(() => G.apiBootstrap('basura'), /AUTH/);
});

test('código de invitación si SIGNUP_CODE está definido', () => {
  G.__props.SIGNUP_CODE = 'gym';
  throwsMsg(() => G.apiCreateUser('Otro', '1234', 'mal'), /invitación/);
  assert.ok(G.apiPublicUsers().needsCode);
  delete G.__props.SIGNUP_CODE;
});

test('bootstrap devuelve catálogo por modalidad', () => {
  const b = G.apiBootstrap(tokA);
  assert.deepStrictEqual([...b.modalities.map((m) => m.id)], ['gym', 'casa', 'crossfit', 'running']);
  assert.ok(b.exercises.some((e) => e.id === 'gym-press-de-pecho-en-maquina' && e.metrica === 'peso_reps'));
  assert.ok(b.exercises.some((e) => e.modalidad_id === 'running' && e.metrica === 'distancia_tiempo'));
  assert.strictEqual(b.session, null);
  assert.strictEqual(b.aiEnabled, false);
});

const EX = 'gym-press-de-pecho-en-maquina';
const set = (id, n, kg, reps, rir, ts) => ({ id, exercise_id: EX, n, peso_kg: kg, reps, rir, distancia_km: null, tiempo_s: null, ts });

test('sesión 1: guardar series (con reintento duplicado)', () => {
  sessA = G.apiStartSession(tokA, 'gym');
  const sets = [set('s1-aaaaaaaa', 1, 45, 8, 2, '2026-12-01T10:00:00Z'), set('s2-aaaaaaaa', 2, 50, 8, 2, '2026-12-01T10:05:00Z')];
  G.apiSaveSets(tokA, sessA.id, sets);
  G.apiSaveSets(tokA, sessA.id, sets); // reintento: no debe duplicar
  assert.strictEqual(G.readRows_('sets').length, 2);
  G.apiFinishSession(tokA, sessA.id);
});

test('última serie precargada por usuario y ejercicio', () => {
  sessB = G.apiStartSession(tokA, 'gym');
  const last = G.apiLastSets(tokA, EX, sessB.id);
  assert.strictEqual(last.sets.length, 2);
  assert.strictEqual(last.sets[1].peso_kg, 50);
  assert.strictEqual(G.apiLastSets(tokB, EX, '').sets.length, 0, 'el amigo no ve mis series');
});

test('la caché de última serie se invalida al guardar', () => {
  G.apiSaveSets(tokA, sessB.id, [set('s3-aaaaaaaa', 1, 52.5, 8, 1, new Date().toISOString())]);
  const fromOther = G.apiLastSets(tokA, EX, '');
  assert.strictEqual(fromOther.sets[0].peso_kg, 52.5, 'sin sesión excluida, la última es la de hoy');
});

test('no se puede escribir en la sesión de otro', () => {
  throwsMsg(() => G.apiSaveSets(tokB, sessB.id, [set('s9-aaaaaaaa', 1, 10, 1, 1)]), /Sesión no encontrada/);
  throwsMsg(() => G.apiDeleteSet(tokB, 's3-aaaaaaaa'), /otro usuario/);
});

test('validación de valores', () => {
  throwsMsg(() => G.apiSaveSets(tokA, sessB.id, [set('s4-aaaaaaaa', 1, -5, 8, 1)]), /fuera de rango/);
  throwsMsg(() => G.apiSaveSets(tokA, sessB.id, [Object.assign(set('s5-aaaaaaaa', 1, 5, 8, 1), { exercise_id: 'nope' })]), /Ejercicio no encontrado/);
  throwsMsg(() => G.apiSaveSets(tokA, sessB.id, [set('<script>', 1, 5, 8, 1)]), /Id de serie/);
});

test('borrar serie', () => {
  G.apiSaveSets(tokA, sessB.id, [set('s6-aaaaaaaa', 2, 52.5, 8, 1)]);
  G.apiDeleteSet(tokA, 's6-aaaaaaaa');
  assert.ok(!G.readRows_('sets').some((s) => s.id === 's6-aaaaaaaa'));
});

test('sesión abierta aparece en bootstrap con sus series', () => {
  const b = G.apiBootstrap(tokA);
  assert.strictEqual(b.session.id, sessB.id);
  assert.strictEqual(b.sets.length, 1);
});

test('empezar otra sesión cierra la abierta', () => {
  const s = G.apiStartSession(tokA, 'casa');
  const rows = G.readRows_('sessions').filter((x) => x.id === sessB.id);
  assert.ok(rows[0].fin, 'la anterior quedó cerrada');
  G.apiFinishSession(tokA, s.id);
});

test('agregar ejercicio detecta duplicados', () => {
  const r = G.apiAddExercise(tokA, { modalidad_id: 'gym', nombre: 'Press Pecho Máquina Hammer', grupo: 'Pecho', metrica: 'peso_reps', objetivo: '3 × 10' });
  assert.strictEqual(r.existed, false);
  const dup = G.apiAddExercise(tokB, { modalidad_id: 'gym', nombre: 'press pecho maquina hammer', grupo: 'Pecho', metrica: 'peso_reps' });
  assert.strictEqual(dup.existed, true);
  assert.strictEqual(dup.exercise.id, r.exercise.id);
  throwsMsg(() => G.apiAddExercise(tokA, { modalidad_id: 'gym', nombre: 'X1', metrica: 'otra' }), /medida/);
});

test('Claude: sin API key da error claro', () => {
  throwsMsg(() => G.apiSuggest(tokA, EX, '', false), /ANTHROPIC_API_KEY/);
});

test('Claude: petición compacta, esquema y caché', () => {
  G.__props.ANTHROPIC_API_KEY = 'test-key';
  const s = G.apiStartSession(tokA, 'gym');
  const r = G.apiSuggest(tokA, EX, s.id, false);
  assert.strictEqual(r.peso_kg, 52.5);
  assert.strictEqual(r.cached, false);
  const req = G.__claudeRequests.at(-1);
  assert.strictEqual(req.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(req.headers['x-api-key'], 'test-key');
  assert.strictEqual(req.headers['anthropic-version'], '2026-10-21');
  assert.strictEqual(req.body.model, 'claude-opus-5-5');
  assert.strictEqual(req.body.output_config.effort, 'low');
  assert.strictEqual(req.body.output_config.format.type, 'json_schema');
  assert.deepStrictEqual({ ...req.body.system[0].cache_control }, { type: 'ephemeral' });
  assert.ok(!('temperature' in req.body) && !('thinking' in req.body));
  const txt = req.body.messages[0].content;
  assert.match(txt, /45x8@2, 50x8@2/);
  assert.match(txt, /52.5x8@1/);
  assert.ok(txt.length < 600, 'contexto compacto: ' + txt.length + ' caracteres');
  const again = G.apiSuggest(tokA, EX, s.id, false);
  assert.strictEqual(again.cached, true);
  assert.strictEqual(G.__claudeRequests.length, 1, 'la segunda vez sale de caché');
  assert.strictEqual(G.readRows_('aiLog').length, 1);
});

test('Claude: límite diario', () => {
  G.__props.AI_DAILY_LIMIT = '1';
  throwsMsg(() => G.apiSuggest(tokA, EX, '', true), /límite diario/);
  delete G.__props.AI_DAILY_LIMIT;
});

test('Claude: análisis semanal', () => {
  const r = G.apiWeeklyReview(tokA);
  assert.strictEqual(r.resumen, 'Entrenaste 2 días.');
  const req = G.__claudeRequests.at(-1);
  assert.match(req.body.messages[0].content, /Press de pecho en máquina/);
});

test('el lock siempre se libera', () => {
  assert.strictEqual(G.__lockHeld, 0);
});

test('encabezados reordenados en el Sheet no rompen la lectura', () => {
  const sh = G.__SS.getSheetByName('Usuarios');
  sh.data = sh.data.map((row) => [row[1], row[0]].concat(row.slice(2)));
  assert.strictEqual(G.apiLogin(userA.id, '1234').user.nombre, 'Diego');
});

console.log('\n' + passed + ' pruebas OK');
