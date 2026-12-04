/**
 * OBJETIVOS DE ENTRENO.
 *
 * Cada usuario elige uno (columna "objetivo_entreno" de Usuarios) y, si quiere,
 * suma movilidad (columna "movilidad_extra"). El objetivo cambia:
 *  - el rango de reps con el que se decide subir, mantener o bajar peso;
 *  - las series semanales por grupo que se consideran suficientes;
 *  - el descanso sugerido entre series;
 *  - los minutos de cardio y de movilidad por semana que se vigilan;
 *  - qué ejercicios se sugieren (alternativas e ideas en los insights).
 *
 * Son guías generales de entrenamiento, orientativas, no un plan médico.
 * Ajusta los números a tu gusto.
 */

var GOALS = {
  hipertrofia: {
    label: 'Ganar músculo', desc: 'Hipertrofia: más masa muscular.',
    reps: [8, 12], repsIso: [8, 12], rir: '1–3', rest: [90, 180], incFactor: 1,
    weeklySets: { 'Pecho': [10, 20], 'Espalda': [10, 20], 'Piernas': [10, 20], 'Hombros': [8, 20], 'Brazos': [6, 16], 'Core': [4, 16] },
    cardioMin: 0, mobilityMin: 0, prefer: ['Máquina', 'Mancuernas', 'Polea', 'Barra'],
    tips: ['Lleva la mayoría de series a 1–3 reps del fallo.', 'Sube peso cuando completes el máximo de reps en todas las series.']
  },
  fuerza: {
    label: 'Ganar fuerza', desc: 'Mover más peso en los básicos.',
    reps: [3, 6], repsIso: [6, 10], rir: '1–3', rest: [150, 300], incFactor: 1,
    weeklySets: { 'Pecho': [6, 12], 'Espalda': [6, 12], 'Piernas': [6, 14], 'Hombros': [4, 10], 'Brazos': [2, 8], 'Core': [3, 10] },
    cardioMin: 0, mobilityMin: 0, prefer: ['Barra', 'Mancuernas'], compoundMin: 10,
    basics: ['Sentadilla con barra', 'Press banca con barra', 'Peso muerto', 'Press militar con barra', 'Remo con barra'],
    tips: ['Empieza cada sesión por un básico pesado (sentadilla, press, peso muerto, remo).', 'Descansos largos: la fuerza necesita llegar fresco a cada serie.']
  },
  resistencia: {
    label: 'Resistencia', desc: 'Aguantar más: reps altas y cardio.',
    reps: [15, 20], repsIso: [15, 25], rir: '2–4', rest: [30, 75], incFactor: 0.5,
    weeklySets: { 'Pecho': [6, 16], 'Espalda': [6, 16], 'Piernas': [8, 18], 'Hombros': [4, 14], 'Brazos': [2, 10], 'Core': [6, 18] },
    cardioMin: 150, mobilityMin: 0, prefer: ['Máquina', 'Peso corporal', 'Polea', 'Kettlebell'],
    tips: ['Descansos cortos o en circuito.', 'Progresa primero en reps o en tiempo, después en peso.']
  },
  perdida_grasa: {
    label: 'Perder grasa', desc: 'Bajar grasa conservando músculo.',
    reps: [6, 12], repsIso: [10, 15], rir: '1–3', rest: [60, 150], incFactor: 1,
    weeklySets: { 'Pecho': [8, 16], 'Espalda': [8, 16], 'Piernas': [8, 16], 'Hombros': [6, 14], 'Brazos': [4, 12], 'Core': [4, 12] },
    cardioMin: 150, mobilityMin: 0, prefer: ['Barra', 'Mancuernas', 'Máquina'], proteinCheck: true,
    tips: ['Mantén las cargas: si bajan mucho, pierdes músculo.', 'El déficit lo hace la dieta; el cardio suma, pero la proteína manda.']
  },
  mantenimiento: {
    label: 'Mantenerme', desc: 'Conservar forma con el mínimo útil.',
    reps: [6, 15], repsIso: [10, 15], rir: '2–3', rest: [60, 150], incFactor: 1,
    weeklySets: { 'Pecho': [4, 12], 'Espalda': [4, 12], 'Piernas': [4, 12], 'Hombros': [3, 10], 'Brazos': [2, 8], 'Core': [2, 10] },
    cardioMin: 75, mobilityMin: 0, prefer: ['Máquina', 'Mancuernas', 'Barra'],
    tips: ['Con bastante menos volumen se conserva casi todo, si mantienes el peso que mueves.', 'Prioriza la constancia: 2–3 sesiones a la semana.']
  },
  movilidad: {
    label: 'Movilidad', desc: 'Moverte mejor y con menos rigidez.',
    reps: [8, 15], repsIso: [10, 15], rir: '2–4', rest: [45, 90], incFactor: 0.5,
    weeklySets: { 'Pecho': [3, 10], 'Espalda': [4, 10], 'Piernas': [4, 10], 'Hombros': [3, 8], 'Brazos': [0, 6], 'Core': [4, 12] },
    cardioMin: 60, mobilityMin: 90, prefer: ['Peso corporal', 'Mancuernas', 'Polea'],
    tips: ['Movilidad casi todos los días, 10–15 min (sesión de Movilidad).', 'Trabaja el rango completo en cada ejercicio de fuerza.']
  }
};
var GOAL_DEFAULT = 'hipertrofia';
var MOBILITY_EXTRA_MIN = 45; // min/semana si sumas movilidad a otro objetivo

function goalOf_(user) {
  var g = String((user && user.objetivo_entreno) || '');
  return GOALS[g] ? g : GOAL_DEFAULT;
}

/** Reglas efectivas del usuario: objetivo + movilidad extra. */
function goalRules_(user) {
  var key = goalOf_(user), g = GOALS[key];
  var extra = user && (user.movilidad_extra === true || String(user.movilidad_extra).toUpperCase() === 'TRUE');
  return Object.assign({ key: key, extraMobility: !!extra }, g, {
    mobilityMin: Math.max(g.mobilityMin, extra ? MOBILITY_EXTRA_MIN : 0)
  });
}

/** Ejercicios de aislamiento (una articulación): para ellos se usa un rango de reps algo mayor. */
function isIsolation_(ex) {
  return /curl|extension|elevaciones|elevacion|vuelo|aperturas|pec deck|gemelos|face pull|crunch|triceps en polea/.test(norm_(ex.nombre));
}

/** "8–12" para mostrar/escribir en rutinas. */
function repsText_(r) { return r[0] === r[1] ? String(r[0]) : r[0] + '–' + r[1]; }

/** Tabla de objetivos para el frontend (sin funciones). */
function goalsPublic_() {
  var out = {};
  Object.keys(GOALS).forEach(function (k) {
    var g = GOALS[k];
    out[k] = { label: g.label, desc: g.desc, reps: g.reps, repsIso: g.repsIso, rir: g.rir, rest: g.rest,
      weeklySets: g.weeklySets, cardioMin: g.cardioMin, mobilityMin: g.mobilityMin, prefer: g.prefer, tips: g.tips };
  });
  return out;
}

/**
 * Reescribe el rango de reps (columna objetivo) de todas tus rutinas según el
 * objetivo actual. Las series no se tocan.
 */
function apiApplyGoalToRoutines(token) {
  var user = requireUser_(token);
  var g = goalRules_(user);
  var ex = {};
  readRows_('exercises').forEach(function (e) { ex[String(e.id)] = e; });
  var mine = {};
  readRows_('routines').forEach(function (r) { if (String(r.user_id) === String(user.id)) mine[String(r.id)] = true; });
  var n = 0;
  withLock_(function () {
    readRows_('routineItems').forEach(function (it) {
      if (!mine[String(it.rutina_id)]) return;
      var e = ex[String(it.exercise_id)];
      if (!e || (e.metrica && e.metrica !== 'peso_reps' && e.metrica !== 'reps')) return;
      updateById_('routineItems', it.id, { objetivo: repsText_(isIsolation_(e) ? g.repsIso : g.reps) });
      n++;
    });
  });
  var r = apiRoutinesNoAuth_(user);
  r.updated = n;
  return r;
}
