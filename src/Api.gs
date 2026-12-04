/**
 * Funciones que llama el frontend con google.script.run.
 * Todas reciben el token de sesión como primer argumento.
 */

function exerciseOut_(e) {
  return {
    id: String(e.id), modalidad_id: String(e.modalidad_id), grupo: String(e.grupo || 'Otros'),
    nombre: String(e.nombre), metrica: METRICS.indexOf(e.metrica) >= 0 ? e.metrica : 'peso_reps',
    objetivo: String(e.objetivo || ''), tags: exerciseTags_(e)
  };
}

function setOut_(s) {
  return {
    id: String(s.id), session_id: String(s.session_id), exercise_id: String(s.exercise_id), n: num_(s.n),
    peso_kg: num_(s.peso_kg), reps: num_(s.reps), rir: num_(s.rir),
    distancia_km: num_(s.distancia_km), tiempo_s: num_(s.tiempo_s), ts: iso_(s.ts)
  };
}

function sessionOut_(s) {
  return { id: String(s.id), modalidad_id: String(s.modalidad_id), inicio: iso_(s.inicio), fin: iso_(s.fin), rutina_id: String(s.rutina_id || '') };
}

/** Todo lo que necesita la app al abrir: usuario, catálogo y sesión abierta. */
function apiBootstrap(token) {
  var user = requireUser_(token);
  ensureCatalog_();
  var cat = catalog_();
  var modalities = cat.modalities, exercises = cat.exercises;

  var open = null;
  var mySessions = readRows_('sessions').filter(function (s) { return String(s.user_id) === String(user.id); });
  mySessions.forEach(function (s) {
    if (s.fin) return;
    if (!open || new Date(s.inicio) > new Date(open.inicio)) open = s;
  });
  // Una sesión abierta hace más de 18 h se considera abandonada.
  if (open && Date.now() - new Date(open.inicio).getTime() > 18 * 3600000) open = null;

  // Una sola lectura de las últimas filas de Series: series de la sesión abierta y ejercicios recientes.
  var sets = [], lastUse = {};
  readRecent_('sets', 3000).rows.forEach(function (s) {
    if (String(s.user_id) !== String(user.id)) return;
    if (open && String(s.session_id) === String(open.id)) sets.push(setOut_(s));
    var t = new Date(s.ts).getTime() || 0, id = String(s.exercise_id);
    if (!lastUse[id] || t > lastUse[id]) lastUse[id] = t;
  });
  var recent = Object.keys(lastUse).sort(function (a, b) { return lastUse[b] - lastUse[a]; }).slice(0, 30);
  ensureDailyTrigger_();
  // Los insights NO se calculan al abrir: se devuelven los últimos guardados y,
  // si no son de hoy, la app pide recalcularlos en segundo plano (apiEnsureInsights).
  var ins = { list: [], fresh: true };
  try { ins = insightsCached_(user); } catch (e) { Logger.log('insights: ' + e); }
  var insights = ins.list;
  var routines = routinesFor_(user.id);
  return {
    user: publicUser_(user), modalities: modalities, exercises: exercises,
    routines: routines, nextRoutine: nextRoutineId_(routines, mySessions, new Date()),
    weeklyTargets: goalRules_(user).weeklySets, goals: goalsPublic_(), plans: plansPublic_(exercises),
    session: open ? sessionOut_(open) : null, sets: sets, insights: insights, insightsFresh: ins.fresh, recent: recent, tagGroups: TAG_GROUPS,
    aiEnabled: !!PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY')
  };
}

/** Modalidades y ejercicios activos (cacheados). */
function catalog_() {
  return cached_('cat', 'v1', function () {
    return {
      modalities: readRows_('modalities')
        .filter(function (m) { return bool_(m.activo); })
        .sort(function (a, b) { return (num_(a.orden) || 0) - (num_(b.orden) || 0); })
        .map(function (m) { return { id: String(m.id), nombre: String(m.nombre), metrica_default: String(m.metrica_default || 'peso_reps') }; }),
      exercises: readRows_('exercises').filter(function (e) { return bool_(e.activo); }).map(exerciseOut_)
    };
  });
}

function apiStartSession(token, modalidadId, rutinaId) {
  var user = requireUser_(token);
  var rutina = null;
  if (rutinaId) {
    rutina = readRows_('routines').filter(function (r) { return String(r.id) === String(rutinaId); })[0];
    if (!rutina || String(rutina.user_id) !== String(user.id)) throw new Error('Rutina no encontrada.');
    modalidadId = rutina.modalidad_id || modalidadId || 'gym';
  }
  var mod = readRows_('modalities').filter(function (m) { return String(m.id) === String(modalidadId); })[0];
  if (!mod) throw new Error('Modalidad no encontrada.');
  return withLock_(function () {
    // Cierra cualquier sesión que el usuario hubiese dejado abierta.
    readRows_('sessions').forEach(function (s) {
      if (String(s.user_id) === String(user.id) && !s.fin) updateById_('sessions', s.id, { fin: new Date() });
    });
    var s = { id: uuid_(), user_id: user.id, modalidad_id: mod.id, inicio: new Date(), fin: '', rutina_id: rutina ? String(rutina.id) : '' };
    appendRows_('sessions', [s]);
    return sessionOut_(s);
  });
}

function apiFinishSession(token, sessionId) {
  var user = requireUser_(token);
  var s = ownSession_(user, sessionId);
  withLock_(function () { updateById_('sessions', s.id, { fin: new Date() }); });
  return { ok: true };
}

function ownSession_(user, sessionId) {
  var s = readRows_('sessions').filter(function (x) { return String(x.id) === String(sessionId); })[0];
  if (!s || String(s.user_id) !== String(user.id)) throw new Error('Sesión no encontrada.');
  return s;
}

/**
 * Series de la última sesión (anterior a la actual) en la que el usuario hizo
 * este ejercicio. El frontend precarga la serie n con la serie n de esa vez.
 */
function apiLastSets(token, exerciseId, currentSessionId) {
  var user = requireUser_(token);
  return lastSets_(user.id, exerciseId, currentSessionId);
}

function lastSets_(userId, exerciseId, currentSessionId) {
  var cache = CacheService.getScriptCache();
  var key = 'last:' + userId + ':' + exerciseId + ':' + (currentSessionId || '');
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  var match = function (s) {
    return String(s.user_id) === String(userId) && String(s.exercise_id) === String(exerciseId) &&
      String(s.session_id) !== String(currentSessionId || '');
  };
  // Primero en las filas recientes; solo si ahí no está, se lee toda la pestaña.
  var rec = readRecent_('sets', 3000);
  var mine = rec.rows.filter(match);
  if (!mine.length && !rec.complete) mine = readRows_('sets').filter(match);
  var result = { fecha: null, sets: [] };
  if (mine.length) {
    var latest = mine.reduce(function (a, b) { return new Date(b.ts) > new Date(a.ts) ? b : a; });
    var sets = mine.filter(function (s) { return String(s.session_id) === String(latest.session_id); })
      .map(setOut_).sort(function (a, b) { return (a.n || 0) - (b.n || 0); });
    result = { fecha: iso_(latest.ts), sets: sets };
  }
  cache.put(key, JSON.stringify(result), 21600);
  return result;
}

function clearLastCache_(userId, exerciseId, sessionId) {
  CacheService.getScriptCache().removeAll([
    'last:' + userId + ':' + exerciseId + ':' + sessionId,
    'last:' + userId + ':' + exerciseId + ':'
  ]);
}

function clean_(v, min, max, decimals) {
  var n = num_(v);
  if (n === null) return '';
  if (n < min || n > max) throw new Error('Valor fuera de rango: ' + v);
  var f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

/**
 * Guarda una o varias series (por ejemplo "repetir ×3").
 * Ignora ids ya guardados, así un reintento no duplica.
 */
function apiSaveSets(token, sessionId, sets) {
  var user = requireUser_(token);
  ownSession_(user, sessionId);
  if (!sets || !sets.length) return { saved: [] };
  if (sets.length > 20) throw new Error('Demasiadas series en un envío.');
  var exIds = {};
  readRows_('exercises').forEach(function (e) { exIds[String(e.id)] = true; });

  var rows = sets.map(function (s) {
    if (!s.id || !/^[A-Za-z0-9-]{8,64}$/.test(String(s.id))) throw new Error('Id de serie inválido.');
    if (!exIds[String(s.exercise_id)]) throw new Error('Ejercicio no encontrado.');
    return {
      id: String(s.id), session_id: String(sessionId), user_id: user.id, exercise_id: String(s.exercise_id),
      n: clean_(s.n, 1, 100, 0), peso_kg: clean_(s.peso_kg, 0, 1000, 2), reps: clean_(s.reps, 0, 1000, 0),
      rir: clean_(s.rir, 0, 10, 0), distancia_km: clean_(s.distancia_km, 0, 500, 3),
      tiempo_s: clean_(s.tiempo_s, 0, 86400, 0), ts: s.ts ? new Date(s.ts) : new Date()
    };
  });

  var saved = withLock_(function () {
    var seen = recentIds_('sets', 2000);
    var fresh = rows.filter(function (r) { return !seen[r.id]; });
    appendRows_('sets', fresh);
    return rows.map(function (r) { return r.id; });
  });
  var touched = {};
  rows.forEach(function (r) { touched[r.exercise_id] = true; });
  Object.keys(touched).forEach(function (ex) { clearLastCache_(user.id, ex, sessionId); });
  return { saved: saved };
}

function apiDeleteSet(token, setId) {
  var user = requireUser_(token);
  var s = readRows_('sets').filter(function (x) { return String(x.id) === String(setId); })[0];
  if (!s) return { ok: true }; // ya no existe (quizá nunca llegó a guardarse)
  if (String(s.user_id) !== String(user.id)) throw new Error('No puedes borrar series de otro usuario.');
  withLock_(function () { deleteById_('sets', setId); });
  clearLastCache_(user.id, s.exercise_id, s.session_id);
  return { ok: true };
}

/** Corrige una serie ya guardada (peso, reps, RIR, distancia o tiempo). */
function apiUpdateSet(token, setId, data) {
  var user = requireUser_(token);
  data = data || {};
  var s = readRows_('sets').filter(function (x) { return String(x.id) === String(setId); })[0];
  if (!s) throw new Error('La serie no existe (quizá se borró).');
  if (String(s.user_id) !== String(user.id)) throw new Error('No puedes editar series de otro usuario.');
  var patch = {
    peso_kg: clean_(data.peso_kg, 0, 1000, 2), reps: clean_(data.reps, 0, 1000, 0), rir: clean_(data.rir, 0, 10, 0),
    distancia_km: clean_(data.distancia_km, 0, 500, 3), tiempo_s: clean_(data.tiempo_s, 0, 86400, 0)
  };
  withLock_(function () { updateById_('sets', setId, patch); });
  clearLastCache_(user.id, s.exercise_id, s.session_id);
  return { ok: true };
}

/** Agrega un ejercicio al catálogo compartido. Detecta duplicados por nombre. */
function apiAddExercise(token, data) {
  var user = requireUser_(token);
  data = data || {};
  var nombre = String(data.nombre || '').trim();
  var grupo = String(data.grupo || 'Otros').trim().slice(0, 40) || 'Otros';
  var metrica = String(data.metrica || '');
  if (nombre.length < 2 || nombre.length > 60) throw new Error('El nombre debe tener entre 2 y 60 caracteres.');
  if (METRICS.indexOf(metrica) < 0) throw new Error('Tipo de medida inválido.');
  var mod = readRows_('modalities').filter(function (m) { return String(m.id) === String(data.modalidad_id); })[0];
  if (!mod) throw new Error('Modalidad no encontrada.');

  return withLock_(function () {
    var dup = readRows_('exercises').filter(function (e) {
      return String(e.modalidad_id) === String(mod.id) && norm_(e.nombre) === norm_(nombre);
    })[0];
    if (dup) {
      if (!bool_(dup.activo)) updateById_('exercises', dup.id, { activo: true });
      return { exercise: exerciseOut_(dup), existed: true };
    }
    var e = {
      id: mod.id + '-' + slug_(nombre) + '-' + uuid_().slice(0, 4), modalidad_id: mod.id, grupo: grupo,
      nombre: nombre, metrica: metrica, objetivo: String(data.objetivo || '').trim().slice(0, 30),
      activo: true, creado_por: user.id, creado: new Date()
    };
    var tags = (Array.isArray(data.tags) ? data.tags : []).map(function (t) { return String(t).replace(/[,;]/g, ' ').trim().slice(0, 20); })
      .filter(Boolean).slice(0, 8);
    e.tags = (tags.length ? tags : autoTags_(e)).join(', ');
    appendRows_('exercises', [e]);
    return { exercise: exerciseOut_(e), existed: false };
  });
}

/**
 * Historial para la pantalla de Progreso: sesiones y series del usuario en los
 * últimos `days` días (0 = todo, con un máximo de 365 días).
 */
function apiHistory(token, days) {
  var user = requireUser_(token);
  days = Math.max(0, Math.min(365, Number(days) || 0));
  var from = Date.now() - (days || 365) * 86400000;
  var sessions = {};
  readRows_('sessions').forEach(function (s) {
    if (String(s.user_id) === String(user.id)) sessions[String(s.id)] = sessionOut_(s);
  });
  var sets = [], used = {};
  // Con un periodo acotado alcanza con las filas recientes (si cubren el periodo).
  var rec = days ? readRecent_('sets', 5000) : { rows: readRows_('sets'), complete: true };
  if (!rec.complete && rec.rows.length && new Date(rec.rows[0].ts).getTime() > from) rec = { rows: readRows_('sets'), complete: true };
  rec.rows.forEach(function (s) {
    if (String(s.user_id) !== String(user.id)) return;
    if ((new Date(s.ts).getTime() || 0) < from) return;
    var o = setOut_(s);
    delete o.id;
    sets.push(o);
    used[o.session_id] = true;
  });
  return {
    days: days,
    sessions: Object.keys(used).map(function (id) { return sessions[id]; }).filter(Boolean),
    sets: sets
  };
}
