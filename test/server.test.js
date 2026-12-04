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
  assert.ok(r.modalities === 5, 'modalidades: ' + r.modalities);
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
  assert.deepStrictEqual([...b.modalities.map((m) => m.id)], ['gym', 'casa', 'crossfit', 'running', 'movilidad']);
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

/* ---------------- Insights diarios ---------------- */
const DAY = 86400000;
const NOW = new Date('2026-12-02T10:00:00Z');
const ago = (d) => new Date(NOW.getTime() - d * DAY).toISOString();
const IEX = {
  press: { id: 'press', modalidad_id: 'gym', grupo: 'Pecho', nombre: 'Press banca', metrica: 'peso_reps', objetivo: '3 × 8–10' },
  sent: { id: 'sent', modalidad_id: 'gym', grupo: 'Piernas', nombre: 'Sentadilla', metrica: 'peso_reps', objetivo: '3 × 6–8' },
  remo: { id: 'remo', modalidad_id: 'gym', grupo: 'Espalda', nombre: 'Remo con barra', metrica: 'peso_reps', objetivo: '3 × 8–10' },
  curl: { id: 'curl', modalidad_id: 'gym', grupo: 'Brazos', nombre: 'Curl', metrica: 'peso_reps', objetivo: '' },
  flex: { id: 'flex', modalidad_id: 'casa', grupo: 'Pecho', nombre: 'Flexiones', metrica: 'reps', objetivo: '3 × 10–15' },
  run: { id: 'run', modalidad_id: 'running', grupo: 'Rodaje', nombre: 'Rodaje', metrica: 'distancia_tiempo', objetivo: '' }
};
const mk = (ex, sid, d, list) => list.map((x, i) => Object.assign({ id: sid + ex + i, session_id: sid, exercise_id: ex, n: i + 1, peso_kg: null, reps: null, rir: null, distancia_km: null, tiempo_s: null, ts: ago(d) }, x));
const find = (out, pred) => out.find(pred);

test('insights: sube peso si llegas al tope del rango con margen', () => {
  const sets = mk('press', 's1', 2, [{ peso_kg: 60, reps: 10, rir: 2 }, { peso_kg: 60, reps: 10, rir: 1 }, { peso_kg: 60, reps: 10, rir: 1 }]);
  const out = G.buildInsights_(sets, IEX, [], NOW);
  const x = find(out, (i) => i.ref === 'press');
  assert.strictEqual(x.nivel, 'subir');
  assert.strictEqual(x.valor, 62.5);
});

test('insights: pierna sube 5 kg; RIR 0 mantiene; ejercicio sin objetivo usa 8–12', () => {
  const sets = [
    ...mk('sent', 's1', 1, [{ peso_kg: 100, reps: 8, rir: 2 }, { peso_kg: 100, reps: 8, rir: 1 }]),
    ...mk('remo', 's1', 1, [{ peso_kg: 50, reps: 10, rir: 0 }, { peso_kg: 50, reps: 10, rir: 0 }]),
    ...mk('curl', 's1', 1, [{ peso_kg: 12, reps: 12, rir: 2 }])
  ];
  const out = G.buildInsights_(sets, IEX, [], NOW);
  assert.strictEqual(find(out, (i) => i.ref === 'sent').valor, 105);
  assert.strictEqual(find(out, (i) => i.ref === 'remo').nivel, 'mantener');
  const curl = find(out, (i) => i.ref === 'curl');
  assert.strictEqual(curl.nivel, 'subir');
  assert.strictEqual(curl.valor, 13, 'menos de 20 kg sube de 1 en 1');
});

test('insights: baja tras dos sesiones por debajo del rango; estancado tras 3 iguales', () => {
  const bajar = [
    ...mk('press', 's1', 5, [{ peso_kg: 80, reps: 6 }, { peso_kg: 80, reps: 5 }]),
    ...mk('press', 's2', 2, [{ peso_kg: 80, reps: 6 }, { peso_kg: 80, reps: 6 }])
  ];
  const b = find(G.buildInsights_(bajar, IEX, [], NOW), (i) => i.ref === 'press');
  assert.strictEqual(b.nivel, 'bajar');
  assert.strictEqual(b.valor, 72.5);

  const est = [
    ...mk('press', 'a', 9, [{ peso_kg: 60, reps: 9 }, { peso_kg: 60, reps: 8 }]),
    ...mk('press', 'b', 6, [{ peso_kg: 60, reps: 9 }, { peso_kg: 60, reps: 8 }]),
    ...mk('press', 'c', 3, [{ peso_kg: 60, reps: 8 }, { peso_kg: 60, reps: 8 }])
  ];
  const e = find(G.buildInsights_(est, IEX, [], NOW), (i) => i.ref === 'press');
  assert.strictEqual(e.nivel, 'alerta');
  assert.match(e.titulo, /estancado/);
});

test('insights: volumen semanal por grupo, sobrecarga y desequilibrio', () => {
  const sets = mk('press', 's1', 1, Array.from({ length: 22 }, () => ({ peso_kg: 60, reps: 8 })));
  const out = G.buildInsights_(sets, IEX, [], NOW);
  assert.ok(find(out, (i) => i.ref === 'Pecho' && /sobrecarga/.test(i.titulo)));
  const esp = find(out, (i) => i.ref === 'Espalda' && i.tipo === 'grupo' && /sin entrenar/.test(i.titulo));
  assert.ok(esp, 'espalda sin entrenar');
  assert.match(esp.detalle, /Remo con barra/, 'sugiere ejercicios del catálogo');
  assert.ok(find(out, (i) => /empuje que tirón/.test(i.titulo)));
  assert.ok(!find(out, (i) => i.ref === 'Running'));
});

test('insights: sin entrenar en 7 días, flexiones fáciles y subida de km', () => {
  const old = mk('press', 's1', 10, [{ peso_kg: 60, reps: 8 }]);
  assert.ok(find(G.buildInsights_(old, IEX, [], NOW), (i) => /no has entrenado/.test(i.titulo)));
  const sets = [
    ...mk('flex', 's1', 1, [{ reps: 20 }, { reps: 18 }]),
    ...mk('run', 'r1', 9, [{ distancia_km: 10 }]),
    ...mk('run', 'r2', 2, [{ distancia_km: 14 }])
  ];
  const out = G.buildInsights_(sets, IEX, [], NOW);
  assert.strictEqual(find(out, (i) => i.ref === 'flex').nivel, 'subir');
  assert.match(find(out, (i) => i.ref === 'Running').titulo, /\+40%/);
});

test('insights: reglas InBody', () => {
  const ib = [
    { fecha: '2026-10-01', peso_kg: 80, musculo_kg: 36, grasa_kg: 15, pierna_der_pct: 95, pierna_izq_pct: 96, brazo_der_pct: 100, brazo_izq_pct: 100 },
    { fecha: '2026-11-20', peso_kg: 79, musculo_kg: 35.2, grasa_kg: 14.5, pierna_der_pct: 88, pierna_izq_pct: 92, brazo_der_pct: 104, brazo_izq_pct: 97 }
  ];
  const out = G.buildInsights_([], IEX, ib, NOW);
  assert.ok(find(out, (i) => /perdiendo músculo/.test(i.titulo)));
  assert.ok(find(out, (i) => /piernas por debajo/.test(i.titulo)));
  assert.ok(find(out, (i) => /asimetría/.test(i.titulo)));
  ib[1].musculo_kg = 36.1;
  assert.ok(find(G.buildInsights_([], IEX, ib, NOW), (i) => /bajas grasa/.test(i.titulo)));
});

test('insights: el bootstrap no los calcula; apiEnsureInsights sí, una vez al día', () => {
  const boot = G.apiBootstrap(tokA);
  assert.strictEqual(boot.insightsFresh, false, 'sin insights de hoy: la app los pide aparte');
  assert.strictEqual(G.readRows_('insights').filter((r) => r.user_id === userA.id).length, 0, 'abrir no calcula nada');
  assert.ok(G.apiEnsureInsights(tokA).length > 0);
  const boot2 = G.apiBootstrap(tokA);
  assert.ok(boot2.insightsFresh && boot2.insights.length > 0, 'la siguiente apertura ya los trae');
  assert.strictEqual(G.__triggers.length, 1, 'crea un activador diario');
  assert.strictEqual(G.__triggers[0].fn, 'dailyInsights');
  assert.strictEqual(G.__triggers[0].hour, 5);
  const rows = () => G.readRows_('insights').filter((r) => r.user_id === userA.id).length;
  const n = rows();
  G.apiBootstrap(tokA);
  assert.strictEqual(rows(), n, 'no recalcula ni duplica en el mismo día');
  assert.strictEqual(G.__triggers.length, 1, 'no duplica el activador');
  const fresh = G.apiRefreshInsights(tokA);
  const m = rows();
  assert.strictEqual(fresh.length, m);
  G.apiRefreshInsights(tokA);
  assert.strictEqual(rows(), m, 'recalcular reemplaza, no acumula');
  G.dailyInsights();
  assert.ok(G.readRows_('insights').some((r) => r.user_id !== userA.id), 'el activador calcula para todos');
  assert.strictEqual(G.__lockHeld, 0);
});

test('etiquetas: automáticas, manuales y migración de la columna', () => {
  const ex = G.apiBootstrap(tokA).exercises;
  const by = (id) => ex.find((e) => e.id === id);
  assert.deepStrictEqual([...by('gym-remo-con-mancuerna').tags], ['Espalda', 'Pull', 'Mancuernas']);
  assert.deepStrictEqual([...by('gym-press-de-pecho-en-maquina').tags], ['Pecho', 'Push', 'Máquina']);
  const r = G.apiAddExercise(tokA, { modalidad_id: 'gym', nombre: 'Pullover con mancuerna', grupo: 'Espalda', metrica: 'peso_reps', tags: ['Espalda', 'Pecho', 'Mancuernas', 'a,b'] });
  assert.deepStrictEqual([...r.exercise.tags], ['Espalda', 'Pecho', 'Mancuernas', 'a b']);
  const auto = G.apiAddExercise(tokA, { modalidad_id: 'gym', nombre: 'Remo T con barra', grupo: 'Espalda', metrica: 'peso_reps' });
  assert.deepStrictEqual([...auto.exercise.tags], ['Espalda', 'Pull', 'Barra']);
  // Un Sheet antiguo sin la columna "tags": se agrega sola y las etiquetas se calculan.
  const sh = G.__SS.getSheetByName('Ejercicios');
  const col = sh.data[0].indexOf('tags');
  sh.data.forEach((row) => row.splice(col, 1));
  G.checkedHeaders_ = {}; G.headerCache_ = {};
  Object.keys(G.__cache).forEach((k) => { if (/^(cat|ver:cat)/.test(k)) delete G.__cache[k]; }); // nueva ejecución, caché vencida
  assert.deepStrictEqual([...G.apiBootstrap(tokA).exercises.find((e) => e.nombre === 'Remo con barra').tags], ['Espalda', 'Pull', 'Barra']);
  assert.ok(sh.data[0].includes('tags'), 'columna tags agregada');
  assert.strictEqual(G.fillTags() > 0, true);
  assert.ok(G.readRows_('exercises').every((e) => String(e.tags).length > 0));
  assert.ok(Array.isArray(G.apiBootstrap(tokA).recent));
});

test('historial para Progreso: solo mis series y filtrado por días', () => {
  const all = G.apiHistory(tokA, 0);
  assert.ok(all.sets.length > 0 && all.sessions.length > 0);
  assert.ok(all.sets.every((s) => !('id' in s)));
  const ids = new Set(all.sessions.map((x) => x.id));
  assert.ok(all.sets.every((s) => ids.has(s.session_id)), 'cada serie tiene su sesión');
  const sh = G.__SS.getSheetByName('Series');
  const tsCol = sh.data[0].indexOf('ts');
  sh.data[1][tsCol] = new Date(Date.now() - 40 * 86400000);
  assert.strictEqual(G.apiHistory(tokA, 30).sets.length, all.sets.length - 1, 'la serie vieja queda fuera de 30 días');
  assert.ok(G.apiHistory(tokB, 0).sets.every((s) => s.session_id !== all.sets[0].session_id), 'otro usuario no ve mis series');
});

test('editar una serie: solo el dueño, valores validados', () => {
  const mine = G.readRows_('sets').find((r) => r.user_id === userA.id);
  G.apiUpdateSet(tokA, mine.id, { peso_kg: 61.25, reps: 7, rir: 1 });
  const after = G.readRows_('sets').find((r) => r.id === mine.id);
  assert.strictEqual(after.peso_kg, 61.25);
  assert.strictEqual(after.reps, 7);
  assert.strictEqual(after.session_id, mine.session_id, 'no cambia sesión ni ejercicio');
  throwsMsg(() => G.apiUpdateSet(tokB, mine.id, { reps: 1 }), /otro usuario/);
  throwsMsg(() => G.apiUpdateSet(tokA, mine.id, { reps: -3 }), /fuera de rango/);
  throwsMsg(() => G.apiUpdateSet(tokA, 'no-existe', { reps: 3 }), /no existe/);
});

/* ---------------- Rutinas, cancelar sesión y quitar ejercicio ---------------- */
let rut1, rut2;
test('rutinas: crear, validar y rotación de la que toca hoy', () => {
  throwsMsg(() => G.apiSaveRoutine(tokA, { orden: 1, tipo: '', items: [] }), /tipo/);
  throwsMsg(() => G.apiSaveRoutine(tokA, { orden: 1, tipo: 'Upper A', items: [] }), /al menos un ejercicio/);
  throwsMsg(() => G.apiSaveRoutine(tokA, { orden: 1, tipo: 'Upper A', items: [{ exercise_id: 'nope' }] }), /Ejercicio no encontrado/);
  let r = G.apiSaveRoutine(tokA, { orden: 1, tipo: 'Upper A', modalidad_id: 'gym',
    items: [{ exercise_id: EX, series: 3, objetivo: '3 × 6–8' }, { exercise_id: 'gym-remo-en-maquina', series: 4 }] });
  rut1 = r.routines[0];
  r = G.apiSaveRoutine(tokA, { orden: 2, tipo: '=Lower A', modalidad_id: 'gym', items: [{ exercise_id: 'gym-prensa-de-piernas', series: 3 }] });
  rut2 = r.routines[1];
  assert.strictEqual(rut1.nombre, 'Día 1 · Upper A');
  assert.strictEqual(rut2.tipo, "'=Lower A", 'texto que parece fórmula se neutraliza');
  assert.deepStrictEqual([...rut1.items.map((i) => i.exercise_id)], [EX, 'gym-remo-en-maquina']);
  assert.strictEqual(r.next, rut1.id, 'sin historial toca el día 1');
  assert.strictEqual(G.apiRoutines(tokB).routines.length, 0, 'el amigo no ve mis rutinas');
  // Editar reemplaza los ejercicios
  G.apiSaveRoutine(tokA, { id: rut2.id, orden: 2, tipo: 'Lower A', items: [{ exercise_id: 'gym-curl-femoral', series: 3 }] });
  assert.deepStrictEqual([...G.apiRoutines(tokA).routines[1].items.map((i) => i.exercise_id)], ['gym-curl-femoral']);
  throwsMsg(() => G.apiSaveRoutine(tokB, { id: rut2.id, orden: 2, tipo: 'X', items: [{ exercise_id: EX }] }), /Rutina no encontrada/);
});

test('sesión con rutina: guarda rutina_id y la siguiente pasa al día 2', () => {
  const s = G.apiStartSession(tokA, 'gym', rut1.id);
  assert.strictEqual(s.rutina_id, rut1.id);
  G.apiFinishSession(tokA, s.id);
  assert.strictEqual(G.apiRoutines(tokA).next, rut2.id);
  assert.strictEqual(G.apiBootstrap(tokA).nextRoutine, rut2.id);
  throwsMsg(() => G.apiStartSession(tokB, 'gym', rut1.id), /Rutina no encontrada/);
});

test('quitar un ejercicio borra solo sus series de esa sesión', () => {
  const s = G.apiStartSession(tokA, 'gym', rut2.id);
  G.apiSaveSets(tokA, s.id, [set('q1-aaaaaaaa', 1, 40, 8, 1), Object.assign(set('q2-aaaaaaaa', 1, 30, 10, 1), { exercise_id: 'gym-curl-femoral' })]);
  const r = G.apiRemoveExercise(tokA, s.id, EX);
  assert.strictEqual(r.deleted, 1);
  const left = G.readRows_('sets').filter((x) => x.session_id === s.id);
  assert.deepStrictEqual([...left.map((x) => x.id)], ['q2-aaaaaaaa']);
  throwsMsg(() => G.apiRemoveExercise(tokB, s.id, 'gym-curl-femoral'), /Sesión no encontrada/);
  sessA = s;
});

test('cancelar sesión borra la sesión y sus series', () => {
  const before = G.readRows_('sets').length;
  throwsMsg(() => G.apiCancelSession(tokB, sessA.id), /Sesión no encontrada/);
  const r = G.apiCancelSession(tokA, sessA.id);
  assert.strictEqual(r.deleted, 1);
  assert.strictEqual(G.readRows_('sets').length, before - 1);
  assert.ok(!G.readRows_('sessions').some((x) => x.id === sessA.id));
  assert.strictEqual(G.apiBootstrap(tokA).session, null);
  // La sesión cancelada no cuenta para la rotación: sigue tocando el día 2.
  assert.strictEqual(G.apiRoutines(tokA).next, rut2.id);
  G.apiDeleteRoutine(tokA, rut2.id);
  assert.strictEqual(G.apiRoutines(tokA).routines.length, 1);
});

/* ---------------- Dieta ---------------- */
test('dieta: catálogo inicial, registrar, totales y % de kcal', () => {
  const b = G.apiDietBootstrap(tokA);
  assert.ok(b.foods.length >= 30, 'alimentos sembrados: ' + b.foods.length);
  assert.ok(b.recipes.some((r) => r.id === 'R-pollo-arroz' && r.raciones === 2));
  assert.strictEqual(G.apiDietBootstrap(tokA).foods.length, b.foods.length, 'no se siembra dos veces');
  const day = '2026-12-04';
  G.apiAddMeals(tokA, [
    { id: 'm1-aaaaaaaa', fecha: day, tipo: 'Almuerzo', alimento_id: 'G001', gramos: 200 },
    { id: 'm2-aaaaaaaa', fecha: day, tipo: 'Cena', receta_id: 'R-pollo-arroz', raciones: 1 },
    { id: 'm3-aaaaaaaa', fecha: day, tipo: 'Snack', descripcion: '=Croqueta bar', kcal: 120, p: 4, c: 10, g: 7 }
  ]);
  G.apiAddMeals(tokA, [{ id: 'm1-aaaaaaaa', fecha: day, tipo: 'Almuerzo', alimento_id: 'G001', gramos: 200 }]); // reintento
  const d = G.apiDietDay(tokA, day);
  assert.strictEqual(d.meals.length, 3);
  const pollo = d.meals.find((m) => m.id === 'm1-aaaaaaaa');
  assert.strictEqual(pollo.kcal, 240);
  assert.strictEqual(pollo.p, 45);
  assert.ok(d.meals.find((m) => m.id === 'm3-aaaaaaaa').descripcion.startsWith("'="));
  const rec = d.meals.find((m) => m.id === 'm2-aaaaaaaa');
  const r = b.recipes.find((x) => x.id === 'R-pollo-arroz');
  assert.strictEqual(rec.kcal, r.racion.kcal);
  assert.strictEqual(d.totals.kcal, 240 + r.racion.kcal + 120);
  assert.strictEqual(d.totals.pct_p + d.totals.pct_c + d.totals.pct_g >= 99, true);
  assert.strictEqual(G.apiDietDay(tokB, day).meals.length, 0, 'el amigo no ve mis comidas');
  throwsMsg(() => G.apiDeleteMeal(tokB, 'm1-aaaaaaaa'), /otro usuario/);
  G.apiDeleteMeal(tokA, 'm3-aaaaaaaa');
  assert.strictEqual(G.apiDietDay(tokA, day).meals.length, 2);
  throwsMsg(() => G.apiAddMeals(tokA, [{ id: 'm4-aaaaaaaa', fecha: day, alimento_id: 'nope', gramos: 10 }]), /Alimento no encontrado/);
  throwsMsg(() => G.apiAddMeals(tokA, [{ id: 'm5-aaaaaaaa', fecha: 'ayer', alimento_id: 'G001', gramos: 10 }]), /Fecha/);
});

test('dieta: crear alimento y receta, historial por día', () => {
  const f = G.apiAddFood(tokA, { nombre: 'Skyr natural', marca: 'Hacendado', categoria: 'lacteo', kcal: 63, p: 11, c: 4, g: 0.2 });
  assert.strictEqual(f.existed, false);
  assert.strictEqual(G.apiAddFood(tokA, { nombre: 'skyr natural', marca: 'hacendado', categoria: 'lacteo', kcal: 63, p: 11, c: 4, g: 0.2 }).existed, true);
  throwsMsg(() => G.apiAddFood(tokA, { nombre: 'Algo', kcal: 100 }), /Completa/);
  const r = G.apiSaveRecipe(tokA, { nombre: 'Skyr con kiwi', raciones: 1, items: [{ alimento_id: f.food.id, gramos: 150 }, { alimento_id: 'G024', gramos: 75 }] });
  const rec = r.recipes.find((x) => x.id === r.id);
  assert.strictEqual(rec.racion.kcal, Math.round(63 * 1.5) + Math.round(61 * 0.75));
  const h = G.apiDietHistory(tokA, 7);
  assert.strictEqual(h.days.length, 7);
  assert.ok(h.days.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.fecha)));
});

test('perfil: objetivos y validación de % de macros', () => {
  const u = G.apiSetProfile(tokA, { sexo: 'hombre', kcal_objetivo: 1600, proteina_objetivo_g: 160, pct_proteina: 40, pct_carbs: 40, pct_grasas: 20 });
  assert.strictEqual(u.targets.kcal, 1600);
  assert.strictEqual(u.targets.pct_grasas, 20);
  throwsMsg(() => G.apiSetProfile(tokA, { pct_proteina: 50, pct_carbs: 40, pct_grasas: 20 }), /sumar 100/);
  throwsMsg(() => G.apiSetProfile(tokA, { sexo: 'otro' }), /inválido/);
});

test('cuerpo: registrar peso, validar y aislar por usuario', () => {
  throwsMsg(() => G.apiAddBody(tokA, { grasa_pct: 30 }), /peso/);
  throwsMsg(() => G.apiAddBody(tokA, { peso_kg: 5 }), /fuera de rango/);
  G.apiAddBody(tokA, { fecha: '2026-11-30T08:00:00Z', peso_kg: 105.7 });
  const r = G.apiAddBody(tokA, { fecha: '2026-12-04T07:52:00Z', peso_kg: 105.2, grasa_pct: 34.4, masa_muscular_kg: 65.6 });
  assert.strictEqual(r.items.length, 2);
  assert.strictEqual(r.items[1].peso_kg, 105.2);
  assert.strictEqual(G.apiBody(tokB).items.length, 0);
  throwsMsg(() => G.apiDeleteBody(tokB, r.items[0].id), /otro usuario/);
});

/* ---------------- Objetivos de entreno ---------------- */
test('objetivo: fuerza cambia el rango de reps y pide básicos', () => {
  const sets = mk('press', 's1', 1, [{ peso_kg: 80, reps: 6, rir: 2 }, { peso_kg: 80, reps: 6, rir: 2 }]);
  const hip = find(G.buildInsights_(sets, IEX, [], NOW), (i) => i.ref === 'press');
  assert.strictEqual(hip.nivel, 'mantener', 'hipertrofia (3 × 8–10): 6 reps no alcanza');
  const fz = G.buildInsights_(sets, IEX, [], NOW, G.goalRules_({ objetivo_entreno: 'fuerza' }));
  assert.strictEqual(find(fz, (i) => i.ref === 'press').nivel, 'subir', 'fuerza (3–6): 6 reps con RIR 2 → subir');
  assert.ok(fz.some((i) => i.ref === 'basicos'), 'avisa de pocos básicos');
});

test('objetivo: las reps de la rutina mandan sobre el objetivo', () => {
  const sets = mk('press', 's1', 1, [{ peso_kg: 80, reps: 6, rir: 2 }, { peso_kg: 80, reps: 6, rir: 2 }]);
  const out = G.buildInsights_(sets, IEX, [], NOW, G.goalRules_({ objetivo_entreno: 'fuerza' }), { routineReps: { press: '8–10' } });
  assert.strictEqual(find(out, (i) => i.ref === 'press').nivel, 'mantener');
});

test('objetivo: resistencia y perder grasa vigilan cardio; movilidad extra y proteína', () => {
  const sets = mk('press', 's1', 1, [{ peso_kg: 40, reps: 20, rir: 2 }, { peso_kg: 40, reps: 20, rir: 2 }]);
  const res = G.buildInsights_(sets, IEX, [], NOW, G.goalRules_({ objetivo_entreno: 'resistencia' }));
  const p = find(res, (i) => i.ref === 'press');
  assert.strictEqual(p.nivel, 'subir');
  assert.strictEqual(p.valor, 41, 'resistencia: saltos pequeños');
  assert.match(find(res, (i) => i.ref === 'cardio').titulo, /0 de 150 min/);
  const g = G.goalRules_({ objetivo_entreno: 'perdida_grasa', movilidad_extra: true });
  const pg = G.buildInsights_(sets, IEX, [], NOW, g, { protein: { avg: 110, target: 160, days: 5 } });
  assert.ok(pg.some((i) => i.ref === 'movilidad'));
  assert.ok(pg.some((i) => i.ref === 'proteina' && i.nivel === 'alerta'));
  assert.ok(!G.buildInsights_(sets, IEX, [], NOW).some((i) => i.tipo === 'objetivo'), 'hipertrofia sin extras: nada nuevo');
});

test('objetivo: guardar en perfil, catálogo de movilidad y ajustar rutinas', () => {
  throwsMsg(() => G.apiSetProfile(tokA, { objetivo_entreno: 'volar' }), /inválido/);
  const u = G.apiSetProfile(tokA, { objetivo_entreno: 'fuerza', movilidad_extra: true });
  assert.strictEqual(u.goal, 'fuerza');
  assert.strictEqual(u.extraMobility, true);
  const b = G.apiBootstrap(tokA);
  assert.deepStrictEqual([...b.weeklyTargets.Pecho], [6, 12]);
  assert.ok(b.goals.movilidad && b.exercises.some((e) => e.modalidad_id === 'movilidad' && e.tags.includes('Movilidad')));
  const r = G.apiApplyGoalToRoutines(tokA);
  assert.ok(r.updated >= 1);
  const it = r.routines[0].items.find((i) => i.exercise_id === EX);
  assert.strictEqual(it.objetivo, '3–6');
  assert.strictEqual(r.routines[0].items.find((i) => i.exercise_id === 'gym-remo-en-maquina').series, 4, 'las series no cambian');
});

/* ---------------- Planes predefinidos ---------------- */
test('planes: todos sus ejercicios existen en el catálogo inicial', () => {
  const ids = new Set(G.readRows_('exercises').map((e) => e.id));
  G.PLANS.forEach((pl) => pl.dias.forEach((d) => d.items.forEach((spec) => {
    assert.ok(ids.has(spec.split('|')[0]), pl.id + ': falta ' + spec);
  })));
});

test('planes: un usuario nuevo los ve y adopta uno con las reps de su objetivo', () => {
  const nu = G.apiCreateUser('Nuevo', '4321', '');
  const b = G.apiBootstrap(nu.token);
  assert.strictEqual(b.routines.length, 0);
  assert.ok(b.plans.length >= 4 && b.plans.every((p) => p.dias.every((d) => d.items.length)));
  G.apiSetProfile(nu.token, { objetivo_entreno: 'resistencia' });
  const r = G.apiAdoptPlan(nu.token, 'upper-lower', false);
  assert.strictEqual(r.added, 4);
  assert.deepStrictEqual([...r.routines.map((x) => x.nombre)], ['Día 1 · Upper A', 'Día 2 · Lower A', 'Día 3 · Upper B', 'Día 4 · Lower B']);
  assert.strictEqual(r.routines[0].items[0].objetivo, '15–20');
  assert.strictEqual(r.next, r.routines[0].id);
  // Sumar otro plan numera a continuación; reemplazar oculta los anteriores.
  assert.strictEqual(G.apiAdoptPlan(nu.token, 'full-body', false).routines.length, 7);
  const rep = G.apiAdoptPlan(nu.token, 'ppl', true);
  assert.deepStrictEqual([...rep.routines.map((x) => x.nombre)], ['Día 1 · Push', 'Día 2 · Pull', 'Día 3 · Pierna']);
  assert.strictEqual(G.apiRoutines(tokA).routines.every((x) => !/Push/.test(x.nombre)), true, 'no toca las rutinas de otros');
  throwsMsg(() => G.apiAdoptPlan(nu.token, 'nope'), /Plan no encontrado/);
});

/* ---------------- Velocidad ---------------- */
test('readRecent_: solo las últimas filas y si cubrió toda la pestaña', () => {
  const all = G.readRows_('sets');
  const r = G.readRecent_('sets', 2);
  assert.strictEqual(r.rows.length, 2);
  assert.strictEqual(r.complete, all.length <= 2);
  assert.deepStrictEqual([...r.rows.map((x) => x.id)], [...all.slice(-2).map((x) => x.id)]);
  assert.strictEqual(G.readRecent_('sets', 100000).complete, true);
});

test('caché: el usuario y el catálogo se invalidan al escribir', () => {
  G.apiSetUnit(tokA, 'lb');
  assert.strictEqual(G.apiBootstrap(tokA).user.unidad, 'lb', 'el cambio se ve aunque el usuario esté en caché');
  G.apiSetUnit(tokA, 'kg');
  const n = G.apiBootstrap(tokA).exercises.length;
  G.apiAddExercise(tokA, { modalidad_id: 'gym', nombre: 'Press Landmine', grupo: 'Hombros', metrica: 'peso_reps' });
  assert.strictEqual(G.apiBootstrap(tokA).exercises.length, n + 1, 'el ejercicio nuevo aparece al momento');
  const nf = G.apiDietBootstrap(tokA).foods.length;
  G.apiAddFood(tokA, { nombre: 'Kéfir', categoria: 'lacteo', kcal: 60, p: 3.5, c: 4, g: 3 });
  assert.strictEqual(G.apiDietBootstrap(tokA).foods.length, nf + 1);
});

test('dieta en una llamada: bootstrap con día y registrar devuelve el día', () => {
  const b = G.apiDietBootstrap(tokA, '2026-12-04');
  assert.strictEqual(b.day.fecha, '2026-12-04');
  const before = b.day.totals.kcal;
  const r = G.apiAddMeals(tokA, [{ id: 'mx-aaaaaaaa', fecha: '2026-12-04', tipo: 'Cena', alimento_id: 'G022', gramos: 100 }]);
  assert.strictEqual(r.day.totals.kcal, before + 89);
  const d = G.apiDeleteMeal(tokA, 'mx-aaaaaaaa');
  assert.strictEqual(d.day.totals.kcal, before);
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
