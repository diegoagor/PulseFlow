/**
 * INSIGHTS DIARIOS (gratis: reglas fijas, sin IA).
 *
 * Se calculan una vez al día por usuario y se guardan en la pestaña "Insights":
 *  1. Progresión por ejercicio: ¿subir, mantener o bajar el peso de la última sesión?
 *     Regla de "doble progresión": si hiciste el máximo del rango de reps del
 *     objetivo en todas las series de trabajo con margen (RIR >= 1), toca subir.
 *  2. Volumen semanal por grupo muscular (series de los últimos 7 días) frente a
 *     un rango orientativo: falta, en rango o sobrecarga; desequilibrios; subidas bruscas.
 *  3. InBody (si cargas mediciones en la pestaña "InBody"): pérdida de músculo,
 *     segmentos por debajo del ideal y asimetrías, con ejercicios sugeridos.
 *
 * Los umbrales están en INSIGHT_RULES: cámbialos a tu gusto.
 * Son orientativos, no consejo médico.
 */

var INSIGHT_RULES = {
  // Series semanales por grupo [mínimo, máximo] (guía habitual de hipertrofia: ~10–20).
  weeklySets: {
    'Pecho': [10, 20], 'Espalda': [10, 20], 'Piernas': [10, 20],
    'Hombros': [8, 20], 'Brazos': [6, 16], 'Core': [4, 16]
  },
  // Grupos de otras modalidades que cuentan para un grupo principal.
  groupAlias: { 'Tren superior': null, 'Tren inferior': 'Piernas', 'Fuerza': 'Piernas', 'Halterofilia': null, 'Gimnásticos': null },
  defaultRepRange: [8, 12],   // si el ejercicio no tiene objetivo
  staleDays: 28,              // solo ejercicios hechos en los últimos N días
  stallSessions: 3,           // sesiones iguales seguidas = estancado
  runningWeeklyIncrease: 0.10 // +10% de km semanales = aviso
};

// Las pestañas "Insights" e "InBody" están definidas en Config.gs.

/** Ejecutado por el activador diario. */
function dailyInsights() {
  var users = readRows_('users');
  users.forEach(function (u) { generateInsightsFor_(u, new Date()); });
}

/** Instala el activador diario (05:00) si no existe. Es seguro llamarlo muchas veces. */
function ensureDailyTrigger_() {
  var props = PropertiesService.getScriptProperties();
  var st = props.getProperty('DAILY_TRIGGER');
  var today = dayKey_(new Date());
  if (st === 'ok' || st === 'fail:' + today) return; // si falló, se reintenta como mucho una vez al día
  try {
    var exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyInsights'; });
    if (!exists) ScriptApp.newTrigger('dailyInsights').timeBased().everyDays(1).atHour(5).create();
    props.setProperty('DAILY_TRIGGER', 'ok');
  } catch (e) {
    // Sin permiso para crear activadores (ver README): los insights se calculan al abrir la app.
    props.setProperty('DAILY_TRIGGER', 'fail:' + today);
  }
}

/** Insights del día para el usuario; si aún no existen, los calcula ahora. */
function insightsFor_(user) {
  var today = dayKey_(new Date());
  var rows = readRows_('insights').filter(function (r) { return String(r.user_id) === String(user.id); });
  var todays = rows.filter(function (r) { return dayKey_(r.fecha) === today; });
  if (!todays.length) {
    generateInsightsFor_(user, new Date());
    todays = readRows_('insights').filter(function (r) {
      return String(r.user_id) === String(user.id) && dayKey_(r.fecha) === today;
    });
  }
  return todays.map(function (r) {
    return {
      tipo: String(r.tipo), ref: String(r.ref), nivel: String(r.nivel), titulo: String(r.titulo),
      detalle: String(r.detalle), valor: num_(r.valor), orden: num_(r.orden) || 0
    };
  }).sort(function (a, b) { return a.orden - b.orden; });
}

function insightOut_(r) {
  return { tipo: String(r.tipo), ref: String(r.ref), nivel: String(r.nivel), titulo: String(r.titulo),
    detalle: String(r.detalle), valor: num_(r.valor), orden: num_(r.orden) || 0 };
}

/** Los últimos insights guardados del usuario, sin calcular nada. fresh = son de hoy. */
function insightsCached_(user) {
  var rows = readRows_('insights').filter(function (r) { return String(r.user_id) === String(user.id); });
  var today = dayKey_(new Date());
  return { list: rows.map(insightOut_).sort(function (a, b) { return a.orden - b.orden; }),
    fresh: rows.length > 0 && rows.every(function (r) { return dayKey_(r.fecha) === today; }) };
}

/** Calcula los de hoy solo si faltan (la app lo llama en segundo plano tras abrir). */
function apiEnsureInsights(token) {
  var user = requireUser_(token);
  return insightsFor_(user);
}

function apiRefreshInsights(token) {
  var user = requireUser_(token);
  generateInsightsFor_(user, new Date());
  return insightsFor_(user);
}

/** Calcula y guarda (reemplaza los de hoy) los insights de un usuario. */
function generateInsightsFor_(user, now) {
  var list = computeInsights_(user, now);
  var today = dayKey_(now);
  withLock_(function () {
    // Solo se guardan los insights más recientes de cada usuario: borra los anteriores.
    var sh = sheet_('insights');
    var rows = readRows_('insights');
    for (var i = rows.length - 1; i >= 0; i--) {
      if (String(rows[i].user_id) === String(user.id)) sh.deleteRow(rows[i]._row);
    }
    var marker = list.length ? list : [{ tipo: 'info', ref: '', nivel: 'info', titulo: 'Sin datos suficientes todavía',
      detalle: 'Registra algunas sesiones y aquí aparecerán recomendaciones.', valor: '', orden: 99 }];
    appendRows_('insights', marker.map(function (x) {
      return { fecha: today, user_id: user.id, tipo: x.tipo, ref: x.ref, nivel: x.nivel, titulo: x.titulo,
        detalle: x.detalle, valor: x.valor === null || x.valor === undefined ? '' : x.valor, orden: x.orden };
    }));
  });
  return list;
}

/* ---------------- Cálculo (función pura sobre los datos leídos) ---------------- */

function computeInsights_(user, now) {
  var exById = {};
  readRows_('exercises').forEach(function (e) { exById[String(e.id)] = exerciseOut_(e); });
  // Los insights miran como mucho ~4 semanas atrás: alcanzan las filas recientes.
  var sets = readRecent_('sets', 5000).rows.filter(function (s) { return String(s.user_id) === String(user.id); }).map(setOut_);
  var inbody = readRows_('inbody').filter(function (r) { return norm_(r.usuario) === norm_(user.nombre); });
  // Reps que pusiste en tus rutinas: mandan sobre el objetivo genérico.
  var routineReps = {};
  routinesFor_(user.id).forEach(function (r) {
    r.items.forEach(function (i) { if (i.objetivo && !routineReps[i.exercise_id]) routineReps[i.exercise_id] = i.objetivo; });
  });
  // Proteína media de los últimos 7 días con comidas registradas (para "perder grasa").
  var t = targetsOf_(user), protein = null;
  if (t.proteina_g) {
    var byDay = {}, from = dateKey_(new Date(now.getTime() - 7 * 86400000));
    mealsBetween_(user.id, from, dateKey_(now)).forEach(function (m) {
      var k = dateKey_(m.fecha);
      if (k > from) byDay[k] = (byDay[k] || 0) + (num_(m.proteina_g) || 0);
    });
    var days = Object.keys(byDay);
    if (days.length >= 3) protein = { avg: days.reduce(function (a, k) { return a + byDay[k]; }, 0) / days.length, target: t.proteina_g, days: days.length };
  }
  return buildInsights_(sets, exById, inbody, now, goalRules_(user), { routineReps: routineReps, protein: protein });
}

/** "8–10", "12" o "3 × 8–10" → {lo, hi}. */
function parseRange_(txt) {
  var t = parseTarget_(txt);
  if (t) return { lo: t.lo, hi: t.hi };
  var m = String(txt || '').match(/(\d+)(?:\s*[–\-a]\s*(\d+))?/);
  if (!m) return null;
  var lo = Number(m[1]), hi = Number(m[2] || m[1]);
  return { lo: Math.min(lo, hi), hi: Math.max(lo, hi) };
}

function isCardio_(ex) {
  return ex.metrica === 'distancia_tiempo' || /^(cardio|monoestructural|rodaje|calidad)$/i.test(ex.grupo) || (ex.tags || []).indexOf('Cardio') >= 0;
}
function isMobility_(ex) { return ex.modalidad_id === 'movilidad' || (ex.tags || []).indexOf('Movilidad') >= 0; }

/** Hasta n nombres de ejercicios que cumplan pred, primero los del material que prefiere el objetivo. */
function goalExercises_(exById, goal, pred, n) {
  var pref = goal.prefer || [], basics = (goal.basics || []).map(norm_);
  var rank = function (e) {
    var b = basics.indexOf(norm_(e.nombre));
    if (b >= 0) return -100 + b; // los básicos del objetivo, primero y en su orden
    var tags = e.tags || [], best = 99;
    pref.forEach(function (p, i) { if (tags.indexOf(p) >= 0) best = Math.min(best, i); });
    return best;
  };
  return Object.keys(exById).map(function (id) { return exById[id]; }).filter(pred)
    .sort(function (a, b) { return rank(a) - rank(b) || a.nombre.localeCompare(b.nombre); })
    .slice(0, n).map(function (e) { return e.nombre; });
}

function parseTarget_(objetivo) {
  var m = String(objetivo || '').match(/(\d+)\s*[×xX*]\s*(\d+)(?:\s*[–\-a]\s*(\d+))?/);
  if (!m) return null;
  var lo = Number(m[2]), hi = Number(m[3] || m[2]);
  return { sets: Number(m[1]), lo: Math.min(lo, hi), hi: Math.max(lo, hi) };
}

function isLowerBody_(ex) {
  return /pierna|tren inferior|fuerza/i.test(ex.grupo) || /sentadilla|squat|peso muerto|deadlift|prensa|hip thrust|zancada/i.test(ex.nombre);
}

function roundTo_(v, step) { return Math.round(v / step) * step; }

function fmtKg_(v) { return String(Math.round(v * 100) / 100).replace('.', ',') + ' kg'; }

function buildInsights_(sets, exById, inbody, now, goal, extra) {
  goal = goal || goalRules_(null);
  extra = extra || {};
  var routineReps = extra.routineReps || {};
  var out = [];
  var DAY = 86400000;
  var nowMs = now.getTime();

  // Agrupa series por ejercicio y sesión.
  var byEx = {};
  sets.forEach(function (s) {
    var ex = exById[s.exercise_id];
    if (!ex) return;
    var e = byEx[s.exercise_id] = byEx[s.exercise_id] || { ex: ex, sessions: {} };
    (e.sessions[s.session_id] = e.sessions[s.session_id] || []).push(s);
  });

  /* 1. Progresión por ejercicio */
  Object.keys(byEx).forEach(function (exId) {
    var e = byEx[exId], ex = e.ex;
    var sess = Object.keys(e.sessions).map(function (sid) {
      var list = e.sessions[sid];
      var ts = Math.max.apply(null, list.map(function (x) { return new Date(x.ts).getTime(); }));
      return { sid: sid, ts: ts, sets: list };
    }).sort(function (a, b) { return a.ts - b.ts; });
    var last = sess[sess.length - 1];
    if (!last || nowMs - last.ts > INSIGHT_RULES.staleDays * DAY) return;

    if (ex.metrica === 'peso_reps') {
      // Rango de reps: el de tu rutina; si no, el del ejercicio (solo en hipertrofia, que es como está el catálogo); si no, el del objetivo.
      var gr = isIsolation_(ex) ? goal.repsIso : goal.reps;
      var t = parseRange_(routineReps[ex.id]) || (goal.key === 'hipertrofia' ? parseTarget_(ex.objetivo) : null) || { lo: gr[0], hi: gr[1] };
      var summary = function (ss) {
        var top = Math.max.apply(null, ss.sets.map(function (x) { return x.peso_kg || 0; }));
        var work = ss.sets.filter(function (x) { return (x.peso_kg || 0) === top; });
        var reps = work.map(function (x) { return x.reps || 0; });
        var rirs = work.map(function (x) { return x.rir; }).filter(function (x) { return x !== null; });
        return { top: top, minReps: Math.min.apply(null, reps), totalReps: reps.reduce(function (a, b) { return a + b; }, 0),
          minRir: rirs.length ? Math.min.apply(null, rirs) : null, n: work.length };
      };
      var L = summary(last);
      if (L.top <= 0) return;
      var inc = L.top < 20 ? 1 : (isLowerBody_(ex) ? 5 : 2.5);
      if (goal.incFactor < 1 && L.top >= 20) inc = isLowerBody_(ex) ? 2.5 : 1; // resistencia/movilidad: saltos pequeños
      var base = { tipo: 'progresion', ref: ex.id };

      // Estancamiento: mismas cargas y mismas (o menos) reps varias sesiones seguidas.
      var k = INSIGHT_RULES.stallSessions;
      if (sess.length >= k) {
        var lastK = sess.slice(-k).map(summary);
        var stalled = lastK.every(function (x) { return x.top === L.top; }) &&
          lastK.every(function (x, i) { return i === 0 || x.totalReps <= lastK[i - 1].totalReps; });
        if (stalled && L.minReps < t.hi) {
          out.push(Object.assign({}, base, { nivel: 'alerta', valor: L.top, orden: 10,
            titulo: ex.nombre + ': estancado en ' + fmtKg_(L.top),
            detalle: k + ' sesiones sin mejorar. Prueba bajar a ' + fmtKg_(roundTo_(L.top * 0.9, 2.5)) +
              ' y subir de nuevo, cambiar el rango de reps o una variante del ejercicio.' }));
          return;
        }
      }

      if (L.minReps >= t.hi && (L.minRir === null || L.minRir >= 1)) {
        out.push(Object.assign({}, base, { nivel: 'subir', valor: L.top + inc, orden: 20,
          titulo: ex.nombre + ': sube a ' + fmtKg_(L.top + inc),
          detalle: 'La última vez hiciste ' + L.n + ' series con ' + fmtKg_(L.top) + ' llegando a ' + t.hi +
            ' reps' + (L.minRir !== null ? ' con RIR ' + L.minRir + ' o más' : '') + '.' }));
      } else if (L.minReps >= t.hi) {
        out.push(Object.assign({}, base, { nivel: 'mantener', valor: L.top, orden: 60,
          titulo: ex.nombre + ': repite ' + fmtKg_(L.top),
          detalle: 'Llegaste a ' + t.hi + ' reps pero al fallo (RIR 0). Repite el peso y busca hacerlo con 1 rep de margen.' }));
      } else if (L.minReps < t.lo) {
        var prev = sess.length > 1 ? summary(sess[sess.length - 2]) : null;
        if (prev && prev.top === L.top && prev.minReps < t.lo) {
          var down = Math.max(0, roundTo_(L.top * 0.9, L.top < 20 ? 1 : 2.5));
          out.push(Object.assign({}, base, { nivel: 'bajar', valor: down, orden: 15,
            titulo: ex.nombre + ': baja a ' + fmtKg_(down),
            detalle: 'Dos sesiones seguidas sin llegar a ' + t.lo + ' reps con ' + fmtKg_(L.top) + '. Baja un ~10% y vuelve a progresar.' }));
        } else {
          out.push(Object.assign({}, base, { nivel: 'mantener', valor: L.top, orden: 60,
            titulo: ex.nombre + ': mantén ' + fmtKg_(L.top),
            detalle: 'No llegaste al mínimo de ' + t.lo + ' reps en todas las series. Repite el peso.' }));
        }
      } else {
        out.push(Object.assign({}, base, { nivel: 'mantener', valor: L.top, orden: 60,
          titulo: ex.nombre + ': mantén ' + fmtKg_(L.top),
          detalle: 'Estás en rango (' + t.lo + '–' + t.hi + '). Sube cuando hagas ' + t.hi + ' reps en todas las series.' }));
      }
    } else if (ex.metrica === 'reps') {
      var minR = Math.min.apply(null, last.sets.map(function (x) { return x.reps || 0; }));
      if (minR >= 15) {
        out.push({ tipo: 'progresion', ref: ex.id, nivel: 'subir', valor: null, orden: 25,
          titulo: ex.nombre + ': hazlo más difícil',
          detalle: 'Haces ' + minR + '+ reps en todas las series. Añade lastre, ralentiza la bajada o pasa a una variante más dura.' });
      }
    }
  });

  /* 2. Volumen semanal por grupo muscular */
  var week = nowMs - 7 * DAY, prevWeek = nowMs - 14 * DAY;
  var cur = {}, prev = {}, trainedThisWeek = false, kmCur = 0, kmPrev = 0;
  var cardioMin = 0, mobilityMin = 0, compoundSets = 0;
  sets.forEach(function (s) {
    var ex = exById[s.exercise_id];
    if (!ex) return;
    var ts = new Date(s.ts).getTime();
    if (ts >= week) trainedThisWeek = true;
    if (ts >= week) {
      // Minutos: por tiempo registrado; si la serie es de reps, cuenta ~1 min.
      var mins = s.tiempo_s ? s.tiempo_s / 60 : (s.reps ? 1 : 0);
      if (isMobility_(ex)) { mobilityMin += mins; return; }
      if (isCardio_(ex)) cardioMin += mins;
      else if (ex.metrica === 'peso_reps' && !isIsolation_(ex) && /barra|mancuernas/i.test((ex.tags || []).join(','))) compoundSets++;
    } else if (isMobility_(ex)) return;
    if (ex.metrica === 'distancia_tiempo') {
      if (ts >= week) kmCur += s.distancia_km || 0; else if (ts >= prevWeek) kmPrev += s.distancia_km || 0;
      return;
    }
    if (ex.metrica === 'tiempo') return;
    var g = Object.prototype.hasOwnProperty.call(INSIGHT_RULES.groupAlias, ex.grupo) ? INSIGHT_RULES.groupAlias[ex.grupo] : ex.grupo;
    if (!g || !goal.weeklySets[g]) return;
    if (ts >= week) cur[g] = (cur[g] || 0) + 1; else if (ts >= prevWeek) prev[g] = (prev[g] || 0) + 1;
  });

  if (!trainedThisWeek && sets.length) {
    out.push({ tipo: 'grupo', ref: '', nivel: 'alerta', valor: null, orden: 5,
      titulo: 'Esta semana no has entrenado', detalle: 'No hay series en los últimos 7 días.' });
  } else if (trainedThisWeek) {
    var falta = [], sobra = [];
    Object.keys(goal.weeklySets).forEach(function (g) {
      var r = goal.weeklySets[g], n = cur[g] || 0;
      if (!r[1]) return;
      if (n < r[0]) falta.push({ g: g, n: n, min: r[0] });
      else if (n > r[1]) sobra.push({ g: g, n: n, max: r[1] });
      var p = prev[g] || 0;
      if (p >= 4 && n > p * 1.5 && n - p >= 6) {
        out.push({ tipo: 'grupo', ref: g, nivel: 'alerta', valor: n, orden: 32,
          titulo: g + ': subida brusca de volumen', detalle: n + ' series esta semana frente a ' + p + ' la anterior. Vigila la recuperación.' });
      }
    });
    sobra.forEach(function (x) {
      out.push({ tipo: 'grupo', ref: x.g, nivel: 'alerta', valor: x.n, orden: 30,
        titulo: x.g + ': posible sobrecarga', detalle: x.n + ' series en 7 días (más de ' + x.max + '). Considera repartirlas o descargar.' });
    });
    falta.sort(function (a, b) { return (a.n / a.min) - (b.n / b.min); }).forEach(function (x, i) {
      var sugeridos = goalExercises_(exById, goal, function (e) { return e.modalidad_id === 'gym' && e.grupo === x.g && e.metrica === 'peso_reps'; }, 2);
      out.push({ tipo: 'grupo', ref: x.g, nivel: x.n === 0 ? 'alerta' : 'info', valor: x.n, orden: 40 + i,
        titulo: x.g + ': ' + (x.n === 0 ? 'sin entrenar esta semana' : 'falta volumen'),
        detalle: x.n + ' de ' + x.min + ' series mínimas en 7 días.' + (sugeridos.length ? ' Ideas: ' + sugeridos.join(', ') + '.' : '') });
    });
    var pe = cur['Pecho'] || 0, es = cur['Espalda'] || 0;
    if (pe >= 6 && pe > es * 1.5) {
      out.push({ tipo: 'grupo', ref: 'Espalda', nivel: 'info', valor: null, orden: 35,
        titulo: 'Más empuje que tirón', detalle: 'Pecho ' + pe + ' series vs espalda ' + es + '. Equilibra con más remos o jalones.' });
    }
  }
  /* 2b. Según tu objetivo */
  if (sets.length) {
    var lbl = goal.label;
    if (goal.cardioMin && cardioMin < goal.cardioMin) {
      out.push({ tipo: 'objetivo', ref: 'cardio', nivel: cardioMin < goal.cardioMin / 3 ? 'alerta' : 'info', valor: Math.round(cardioMin), orden: 36,
        titulo: 'Cardio: ' + Math.round(cardioMin) + ' de ' + goal.cardioMin + ' min esta semana',
        detalle: 'Para "' + lbl + '" conviene llegar a ~' + goal.cardioMin + ' min semanales. Ideas: ' +
          goalExercises_(exById, goal, function (e) { return e.modalidad_id === 'gym' && isCardio_(e); }, 3).join(', ') + '.' });
    }
    if (goal.mobilityMin && mobilityMin < goal.mobilityMin) {
      out.push({ tipo: 'objetivo', ref: 'movilidad', nivel: 'info', valor: Math.round(mobilityMin), orden: 37,
        titulo: 'Movilidad: ' + Math.round(mobilityMin) + ' de ' + goal.mobilityMin + ' min esta semana',
        detalle: 'Haz una sesión corta de Movilidad (10–15 min). Ideas: ' +
          goalExercises_(exById, goal, isMobility_, 3).join(', ') + '.' });
    }
    if (goal.compoundMin && trainedThisWeek && compoundSets < goal.compoundMin) {
      out.push({ tipo: 'objetivo', ref: 'basicos', nivel: 'info', valor: compoundSets, orden: 34,
        titulo: 'Fuerza: ' + compoundSets + ' series de básicos esta semana',
        detalle: 'Para ganar fuerza, apunta a ' + goal.compoundMin + '+ series semanales de ejercicios multiarticulares con barra o mancuernas. Ideas: ' +
          goalExercises_(exById, goal, function (e) { return e.modalidad_id === 'gym' && e.metrica === 'peso_reps' && !isIsolation_(e) && (e.tags || []).indexOf('Barra') >= 0; }, 3).join(', ') + '.' });
    }
    if (goal.proteinCheck && extra.protein && extra.protein.avg < extra.protein.target * 0.9) {
      out.push({ tipo: 'objetivo', ref: 'proteina', nivel: 'alerta', valor: Math.round(extra.protein.avg), orden: 9,
        titulo: 'Proteína baja para perder grasa sin perder músculo',
        detalle: 'Media de ' + Math.round(extra.protein.avg) + ' g/día en tus últimos ' + extra.protein.days + ' días registrados, frente a ' + extra.protein.target + ' g de objetivo.' });
    }
  }

  if (kmPrev > 0 && kmCur > kmPrev * (1 + INSIGHT_RULES.runningWeeklyIncrease)) {
    out.push({ tipo: 'grupo', ref: 'Running', nivel: 'alerta', valor: Math.round(kmCur * 10) / 10, orden: 33,
      titulo: 'Running: +' + Math.round((kmCur / kmPrev - 1) * 100) + '% de km esta semana',
      detalle: Math.round(kmCur * 10) / 10 + ' km frente a ' + Math.round(kmPrev * 10) / 10 + '. Subir más de ~10% por semana aumenta el riesgo de lesión.' });
  }

  /* 3. InBody */
  var ib = inbody.filter(function (r) { return r.fecha; })
    .sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); });
  if (ib.length) {
    var lastIb = ib[ib.length - 1];
    var legs = [num_(lastIb.pierna_der_pct), num_(lastIb.pierna_izq_pct)].filter(function (x) { return x !== null; });
    var arms = [num_(lastIb.brazo_der_pct), num_(lastIb.brazo_izq_pct)].filter(function (x) { return x !== null; });
    if (legs.length && Math.min.apply(null, legs) < 90) {
      out.push({ tipo: 'inbody', ref: 'Piernas', nivel: 'info', valor: Math.min.apply(null, legs), orden: 50,
        titulo: 'InBody: piernas por debajo del ideal', detalle: 'Masa magra de piernas al ' + Math.min.apply(null, legs) + '%. Prioriza sentadilla, prensa y peso muerto rumano.' });
    }
    if (arms.length === 2 && Math.abs(arms[0] - arms[1]) > 5) {
      out.push({ tipo: 'inbody', ref: 'Brazos', nivel: 'info', valor: null, orden: 52,
        titulo: 'InBody: asimetría entre brazos', detalle: 'Diferencia de ' + Math.abs(arms[0] - arms[1]) + ' puntos. Añade trabajo unilateral (mancuernas).' });
    }
    if (ib.length >= 2) {
      var a = ib[ib.length - 2], b = lastIb;
      var dM = (num_(b.musculo_kg) || 0) - (num_(a.musculo_kg) || 0);
      var dW = (num_(b.peso_kg) || 0) - (num_(a.peso_kg) || 0);
      var dF = (num_(b.grasa_kg) || 0) - (num_(a.grasa_kg) || 0);
      if (num_(a.musculo_kg) !== null && num_(b.musculo_kg) !== null && dM <= -0.5) {
        out.push({ tipo: 'inbody', ref: '', nivel: 'alerta', valor: Math.round(dM * 10) / 10, orden: 8,
          titulo: 'InBody: estás perdiendo músculo', detalle: fmtKg_(dM) + ' de músculo desde la medición anterior. Revisa proteína (~1,6–2 g/kg) y no bajes la intensidad del entreno.' });
      } else if (dW < 0 && dF < 0 && dM >= 0) {
        out.push({ tipo: 'inbody', ref: '', nivel: 'subir', valor: null, orden: 55,
          titulo: 'InBody: bajas grasa manteniendo músculo', detalle: fmtKg_(dF) + ' de grasa y músculo ' + (dM >= 0 ? '+' : '') + fmtKg_(dM) + '. Sigue así.' });
      }
    }
  }
  return out.sort(function (x, y) { return x.orden - y.orden; });
}
