/**
 * RUTINAS PROPIAS Y CONTROL DE LA SESIÓN.
 *
 * Una rutina es un "día" de tu plan: "Día 1 · Upper A", "Día 2 · Lower A"...
 *  - Pestaña Rutinas: id, user_id, orden (el número del día), tipo (Upper A, Pierna...),
 *    modalidad_id, dia_semana (1 = lunes … 7 = domingo, opcional), activo.
 *  - Pestaña Rutina_items: los ejercicios de cada rutina, con series y objetivo.
 *
 * Qué rutina toca hoy:
 *  1. Si alguna tiene dia_semana igual a hoy, esa.
 *  2. Si no, la siguiente (por orden) a la de tu última sesión con rutina.
 *  3. Si nunca usaste una rutina, la primera.
 */

function routineName_(r) { return 'Día ' + (num_(r.orden) || 1) + ' · ' + String(r.tipo || 'Rutina'); }

/** Rutinas activas del usuario con sus ejercicios, ordenadas por día. */
function routinesFor_(userId) {
  var items = readRows_('routineItems');
  return readRows_('routines')
    .filter(function (r) { return String(r.user_id) === String(userId) && bool_(r.activo); })
    .sort(function (a, b) { return (num_(a.orden) || 0) - (num_(b.orden) || 0); })
    .map(function (r) {
      var its = items.filter(function (i) { return String(i.rutina_id) === String(r.id); })
        .sort(function (a, b) { return (num_(a.orden) || 0) - (num_(b.orden) || 0); })
        .map(function (i) {
          return { exercise_id: String(i.exercise_id), series: num_(i.series) || 3, objetivo: String(i.objetivo || '') };
        });
      return {
        id: String(r.id), orden: num_(r.orden) || 1, tipo: String(r.tipo || ''), nombre: routineName_(r),
        modalidad_id: String(r.modalidad_id || 'gym'), dia_semana: num_(r.dia_semana), items: its
      };
    });
}

/** Id de la rutina que toca hoy (o null si no hay rutinas). */
function nextRoutineId_(routines, sessions, now) {
  if (!routines.length) return null;
  var dow = Number(Utilities.formatDate(now || new Date(), Session.getScriptTimeZone(), 'u')); // 1 = lunes
  var byDay = routines.filter(function (r) { return r.dia_semana === dow; })[0];
  if (byDay) return byDay.id;
  var last = null;
  sessions.forEach(function (s) {
    if (!s.rutina_id) return;
    if (!last || new Date(s.inicio) > new Date(last.inicio)) last = s;
  });
  if (!last) return routines[0].id;
  var i = routines.map(function (r) { return r.id; }).indexOf(String(last.rutina_id));
  return routines[(i + 1) % routines.length].id;
}

function apiRoutines(token) {
  var user = requireUser_(token);
  var routines = routinesFor_(user.id);
  var sessions = readRows_('sessions').filter(function (s) { return String(s.user_id) === String(user.id); });
  return { routines: routines, next: nextRoutineId_(routines, sessions, new Date()) };
}

/**
 * Crea o actualiza una rutina con su lista de ejercicios (reemplaza la anterior).
 * data = { id?, orden, tipo, modalidad_id, dia_semana, items: [{exercise_id, series, objetivo}] }
 */
function apiSaveRoutine(token, data) {
  var user = requireUser_(token);
  data = data || {};
  var tipo = text_(data.tipo, 40);
  if (!tipo) throw new Error('Pon el tipo de entreno (ej. Upper A).');
  var orden = Math.round(Number(data.orden) || 0);
  if (orden < 1 || orden > 14) throw new Error('El número de día va de 1 a 14.');
  var dia = data.dia_semana === null || data.dia_semana === '' || data.dia_semana === undefined ? '' : Math.round(Number(data.dia_semana));
  if (dia !== '' && (dia < 1 || dia > 7)) throw new Error('Día de la semana inválido.');
  var exIds = {};
  readRows_('exercises').forEach(function (e) { exIds[String(e.id)] = true; });
  var items = (Array.isArray(data.items) ? data.items : []).slice(0, 30).map(function (it, i) {
    if (!exIds[String(it.exercise_id)]) throw new Error('Ejercicio no encontrado.');
    return { exercise_id: String(it.exercise_id), series: clean_(it.series || 3, 1, 20, 0), objetivo: text_(it.objetivo, 30), orden: i + 1 };
  });
  if (!items.length) throw new Error('Agrega al menos un ejercicio.');
  var modalidad = String(data.modalidad_id || 'gym');

  return withLock_(function () {
    var id = data.id ? String(data.id) : '';
    if (id) {
      var r = readRows_('routines').filter(function (x) { return String(x.id) === id; })[0];
      if (!r || String(r.user_id) !== String(user.id)) throw new Error('Rutina no encontrada.');
      updateById_('routines', id, { orden: orden, tipo: tipo, modalidad_id: modalidad, dia_semana: dia });
      deleteWhere_('routineItems', function (x) { return String(x.rutina_id) === id; });
    } else {
      id = uuid_();
      appendRows_('routines', [{ id: id, user_id: user.id, orden: orden, tipo: tipo, modalidad_id: modalidad, dia_semana: dia, activo: true, creado: new Date() }]);
    }
    appendRows_('routineItems', items.map(function (it) {
      return { id: uuid_(), rutina_id: id, orden: it.orden, exercise_id: it.exercise_id, series: it.series, objetivo: it.objetivo };
    }));
    return apiRoutinesNoAuth_(user);
  });
}

function apiRoutinesNoAuth_(user) {
  var routines = routinesFor_(user.id);
  var sessions = readRows_('sessions').filter(function (s) { return String(s.user_id) === String(user.id); });
  return { routines: routines, next: nextRoutineId_(routines, sessions, new Date()) };
}

/** Oculta la rutina (activo = FALSE). Las sesiones hechas con ella no se tocan. */
function apiDeleteRoutine(token, id) {
  var user = requireUser_(token);
  return withLock_(function () {
    var r = readRows_('routines').filter(function (x) { return String(x.id) === String(id); })[0];
    if (!r || String(r.user_id) !== String(user.id)) throw new Error('Rutina no encontrada.');
    updateById_('routines', r.id, { activo: false });
    return apiRoutinesNoAuth_(user);
  });
}

/**
 * Cancela la sesión: la borra junto con todas sus series. Distinto de
 * terminarla, que la guarda.
 */
function apiCancelSession(token, sessionId) {
  var user = requireUser_(token);
  var s = ownSession_(user, sessionId);
  var touched = {};
  var n = withLock_(function () {
    var deleted = deleteWhere_('sets', function (x) {
      if (String(x.session_id) !== String(s.id)) return false;
      touched[String(x.exercise_id)] = true;
      return true;
    });
    deleteById_('sessions', s.id);
    return deleted;
  });
  Object.keys(touched).forEach(function (ex) { clearLastCache_(user.id, ex, s.id); });
  return { ok: true, deleted: n };
}

/** Quita un ejercicio de la sesión: borra sus series de esta sesión (si las hay). */
function apiRemoveExercise(token, sessionId, exerciseId) {
  var user = requireUser_(token);
  var s = ownSession_(user, sessionId);
  var n = withLock_(function () {
    return deleteWhere_('sets', function (x) {
      return String(x.session_id) === String(s.id) && String(x.exercise_id) === String(exerciseId) && String(x.user_id) === String(user.id);
    });
  });
  clearLastCache_(user.id, exerciseId, s.id);
  return { ok: true, deleted: n };
}
