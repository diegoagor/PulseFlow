/**
 * PLANES PREDEFINIDOS — edítalos libremente.
 *
 * Un plan es un conjunto de rutinas (días) listo para usar. Los ve cualquier
 * usuario, sobre todo uno nuevo que todavía no tiene rutinas. Al elegirlo se
 * copian sus días a las rutinas del usuario, que después las edita a su gusto.
 * Las reps se ponen según el objetivo de entreno del usuario (Goals.gs).
 *
 * Formato de cada ejercicio: 'id_del_ejercicio|series'. Los ids son los del
 * catálogo inicial (Seed.gs): modalidad + nombre en minúsculas con guiones.
 */
var PLANS = [
  {
    id: 'upper-lower', nombre: 'Upper/Lower · 4 días', modalidad_id: 'gym',
    desc: 'Torso y pierna alternados, dos veces por semana cada uno. Para 4 días de gimnasio.',
    dias: [
      { tipo: 'Upper A', items: ['gym-press-de-pecho-en-maquina|3', 'gym-press-inclinado-con-mancuernas|3', 'gym-remo-en-maquina|4', 'gym-jalon-al-pecho|3', 'gym-elevaciones-laterales|3', 'gym-curl-con-barra|2'] },
      { tipo: 'Lower A', items: ['gym-sentadilla-con-barra|3', 'gym-prensa-de-piernas|3', 'gym-curl-femoral|3', 'gym-extension-de-cuadriceps|3', 'gym-elevacion-de-gemelos|3'] },
      { tipo: 'Upper B', items: ['gym-press-banca-con-barra|3', 'gym-remo-con-mancuerna|3', 'gym-press-de-hombro-en-maquina|3', 'gym-jalon-al-pecho|3', 'gym-face-pull|3', 'gym-extension-de-triceps-en-polea|3'] },
      { tipo: 'Lower B', items: ['gym-peso-muerto-rumano|3', 'gym-zancadas-con-mancuernas|3', 'gym-hip-thrust|3', 'gym-prensa-de-piernas|3', 'gym-elevacion-de-gemelos|3', 'gym-crunch-en-polea|3'] }
    ]
  },
  {
    id: 'full-body', nombre: 'Full body · 3 días', modalidad_id: 'gym',
    desc: 'Todo el cuerpo en cada sesión. Ideal para empezar o con poco tiempo.',
    dias: [
      { tipo: 'Full body A', items: ['gym-sentadilla-con-barra|3', 'gym-press-banca-con-barra|3', 'gym-remo-con-barra|3', 'gym-elevaciones-laterales|2', 'gym-plancha|3'] },
      { tipo: 'Full body B', items: ['gym-peso-muerto|3', 'gym-press-militar-con-barra|3', 'gym-jalon-al-pecho|3', 'gym-zancadas-con-mancuernas|2', 'gym-crunch-en-polea|3'] },
      { tipo: 'Full body C', items: ['gym-prensa-de-piernas|3', 'gym-press-inclinado-con-mancuernas|3', 'gym-remo-en-maquina|3', 'gym-curl-femoral|2', 'gym-face-pull|2'] }
    ]
  },
  {
    id: 'ppl', nombre: 'Push/Pull/Pierna · 3 días', modalidad_id: 'gym',
    desc: 'Empuje, tirón y pierna. Repítelo dos veces por semana si entrenas 6 días.',
    dias: [
      { tipo: 'Push', items: ['gym-press-banca-con-barra|4', 'gym-press-inclinado-con-mancuernas|3', 'gym-press-militar-con-barra|3', 'gym-elevaciones-laterales|3', 'gym-extension-de-triceps-en-polea|3'] },
      { tipo: 'Pull', items: ['gym-dominadas|3', 'gym-remo-con-barra|3', 'gym-jalon-al-pecho|3', 'gym-face-pull|3', 'gym-curl-con-barra|3', 'gym-curl-martillo|2'] },
      { tipo: 'Pierna', items: ['gym-sentadilla-con-barra|4', 'gym-peso-muerto-rumano|3', 'gym-prensa-de-piernas|3', 'gym-curl-femoral|3', 'gym-elevacion-de-gemelos|3'] }
    ]
  },
  {
    id: 'casa', nombre: 'En casa · 3 días', modalidad_id: 'casa',
    desc: 'Con peso corporal y un par de mancuernas.',
    dias: [
      { tipo: 'Superior', items: ['casa-flexiones|3', 'casa-remo-con-mancuerna|3', 'casa-press-de-hombro-con-mancuernas|3', 'casa-dominadas-en-barra-de-puerta|3', 'casa-curl-con-mancuernas|2'] },
      { tipo: 'Inferior', items: ['casa-sentadilla-goblet|3', 'casa-zancadas|3', 'casa-sentadilla-bulgara|3', 'casa-puente-de-gluteos|3', 'casa-plancha|3'] },
      { tipo: 'Full body', items: ['casa-burpees|3', 'casa-flexiones-diamante|3', 'casa-sentadilla|3', 'casa-mountain-climbers|3', 'casa-hollow-hold|3'] }
    ]
  }
];

function planItems_(d, exById) {
  return d.items.map(function (spec) {
    var p = spec.split('|');
    return { exercise_id: p[0], series: Number(p[1] || 3) };
  }).filter(function (it) { return exById[it.exercise_id]; });
}

/** Planes para la app: solo con los ejercicios que existen y están activos en el catálogo. */
function plansPublic_(exercisesOut) {
  var by = {};
  exercisesOut.forEach(function (e) { by[e.id] = e; });
  return PLANS.map(function (pl) {
    return { id: pl.id, nombre: pl.nombre, desc: pl.desc, modalidad_id: pl.modalidad_id,
      dias: pl.dias.map(function (d) { return { tipo: d.tipo, items: planItems_(d, by) }; }) };
  });
}

/**
 * Copia un plan a las rutinas del usuario. Los días se numeran después de los que
 * ya tenga; con replace = true, sus rutinas actuales se ocultan (activo = FALSE).
 */
function apiAdoptPlan(token, planId, replace) {
  var user = requireUser_(token);
  var plan = PLANS.filter(function (p) { return p.id === String(planId); })[0];
  if (!plan) throw new Error('Plan no encontrado.');
  var exById = {};
  readRows_('exercises').filter(function (e) { return bool_(e.activo); }).forEach(function (e) { exById[String(e.id)] = e; });
  var g = goalRules_(user);
  return withLock_(function () {
    var mine = readRows_('routines').filter(function (r) { return String(r.user_id) === String(user.id) && bool_(r.activo); });
    if (replace) mine.forEach(function (r) { updateById_('routines', r.id, { activo: false }); });
    var start = replace ? 0 : mine.reduce(function (a, r) { return Math.max(a, num_(r.orden) || 0); }, 0);
    var routines = [], items = [];
    plan.dias.forEach(function (d, i) {
      var its = planItems_(d, exById);
      if (!its.length) return;
      var id = uuid_();
      routines.push({ id: id, user_id: user.id, orden: Math.min(14, start + i + 1), tipo: d.tipo, modalidad_id: plan.modalidad_id, dia_semana: '', activo: true, creado: new Date() });
      its.forEach(function (it, j) {
        var e = exById[it.exercise_id];
        var reps = e.metrica === 'peso_reps' || e.metrica === 'reps' ? repsText_(isIsolation_(e) ? g.repsIso : g.reps) : '';
        items.push({ id: uuid_(), rutina_id: id, orden: j + 1, exercise_id: it.exercise_id, series: it.series, objetivo: reps });
      });
    });
    if (!routines.length) throw new Error('Los ejercicios de este plan no están en tu catálogo.');
    appendRows_('routines', routines);
    appendRows_('routineItems', items);
    var r = apiRoutinesNoAuth_(user);
    r.added = routines.length;
    return r;
  });
}
