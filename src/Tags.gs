/**
 * ETIQUETAS DE EJERCICIOS (filtros del selector).
 *
 * Cada ejercicio tiene etiquetas de tres tipos:
 *   Músculo:  Pecho, Espalda, Hombros, Bíceps, Tríceps, Piernas, Glúteos, Gemelos, Core, Cardio
 *   Tipo:     Push, Pull
 *   Material: Barra, Mancuernas, Máquina, Polea, Peso corporal, Kettlebell, Balón
 *
 * Si la columna "tags" de la pestaña Ejercicios está vacía, se calculan solas a
 * partir del nombre y el grupo (autoTags_). Si escribes algo en esa columna
 * (separado por comas, ej. "Pecho, Push, Mancuernas"), se usa eso tal cual.
 * Puedes inventar etiquetas nuevas: aparecen en el selector bajo "Otras".
 */

var TAG_GROUPS = [
  { name: 'Músculo', tags: ['Pecho', 'Espalda', 'Hombros', 'Bíceps', 'Tríceps', 'Piernas', 'Glúteos', 'Gemelos', 'Core', 'Cardio', 'Movilidad'] },
  { name: 'Tipo', tags: ['Push', 'Pull'] },
  { name: 'Material', tags: ['Barra', 'Mancuernas', 'Máquina', 'Polea', 'Peso corporal', 'Kettlebell', 'Balón'] }
];

// [regla sobre el nombre normalizado (sin tildes, minúsculas), etiquetas que agrega]
var TAG_RULES = [
  // Músculo
  [/press banca|press de pecho|press inclinado|aperturas|flexiones|fondos/, ['Pecho']],
  [/flexiones diamante|fondos|press frances|triceps|handstand/, ['Tríceps']],
  [/remo(?! ergometro)|dominadas|jalon|pull ?ups?|muscle ?ups?|peso muerto(?! rumano| a una)|deadlift/, ['Espalda']],
  [/curl(?! femoral)|dominadas|pull ?ups?|chin/, ['Bíceps']],
  [/press militar|press de hombro|elevaciones laterales|face pull|push press|jerk|handstand|thruster/, ['Hombros']],
  [/sentadilla|squat|prensa|zancada|extension de cuadriceps|curl femoral|peso muerto|deadlift|clean|snatch|thruster|wall ball|box jump|bulgara/, ['Piernas']],
  [/hip thrust|puente de gluteos|peso muerto rumano|zancada|bulgara|sentadilla/, ['Glúteos']],
  [/gemelos/, ['Gemelos']],
  [/plancha|crunch|elevacion de piernas|hollow|toes to bar|mountain climbers/, ['Core']],
  // Tipo
  [/press|flexiones|fondos|aperturas|triceps|press frances|elevaciones laterales|push|jerk|thruster|handstand|wall ball/, ['Push']],
  [/remo(?! ergometro)|dominadas|jalon|curl(?! femoral)|face pull|pull ?ups?|muscle ?ups?|peso muerto|deadlift|clean|snatch/, ['Pull']],
  // Material
  [/barra(?! de puerta)|press banca|peso muerto(?! a una)|hip thrust|press frances|clean|snatch|jerk|thruster|push press|back squat|front squat|overhead squat|deadlift/, ['Barra']],
  [/mancuerna|elevaciones laterales|curl martillo|goblet/, ['Mancuernas']],
  [/maquina|prensa|extension de cuadriceps|curl femoral|elevacion de gemelos|cinta|bicicleta|eliptica|remo ergometro|^remo$|assault bike/, ['Máquina']],
  [/polea|jalon|face pull/, ['Polea']],
  [/kettlebell/, ['Kettlebell']],
  [/wall ball|balon/, ['Balón']]
];

// Grupo del catálogo → etiqueta de músculo.
var GROUP_TAG = {
  'pecho': 'Pecho', 'espalda': 'Espalda', 'hombros': 'Hombros', 'piernas': 'Piernas', 'tren inferior': 'Piernas',
  'core': 'Core', 'cardio': 'Cardio', 'monoestructural': 'Cardio', 'rodaje': 'Cardio', 'calidad': 'Cardio'
};

function autoTags_(ex) {
  var name = norm_(ex.nombre), grupo = norm_(ex.grupo);
  var tags = [];
  if (ex.modalidad_id === 'movilidad') return ['Movilidad', 'Peso corporal'];
  var add = function (t) { if (tags.indexOf(t) < 0) tags.push(t); };
  if (GROUP_TAG[grupo]) add(GROUP_TAG[grupo]);
  // En cardio (cinta, remo ergómetro, carrera...) solo se buscan etiquetas de material.
  var cardio = GROUP_TAG[grupo] === 'Cardio' || ex.metrica === 'distancia_tiempo';
  var material = TAG_GROUPS[2].tags;
  TAG_RULES.forEach(function (r) {
    if (cardio && material.indexOf(r[1][0]) < 0) return;
    if (r[0].test(name)) r[1].forEach(add);
  });
  if (grupo === 'brazos' && tags.indexOf('Bíceps') < 0 && tags.indexOf('Tríceps') < 0) add('Bíceps');
  if (ex.metrica === 'distancia_tiempo') add('Cardio');
  // Material: si no hay ninguno y se mide solo con reps o tiempo, es peso corporal.
  var hasMaterial = tags.some(function (t) { return TAG_GROUPS[2].tags.indexOf(t) >= 0; });
  if (!hasMaterial && (ex.metrica === 'reps' || ex.metrica === 'tiempo') && tags.indexOf('Cardio') < 0) add('Peso corporal');
  return tags;
}

/** Etiquetas finales: las de la columna "tags" si las hay; si no, las automáticas. */
function exerciseTags_(row) {
  var manual = String(row.tags || '').split(/[,;]/).map(function (t) { return t.trim(); }).filter(Boolean);
  return manual.length ? manual : autoTags_(row);
}

/** Rellena la columna "tags" vacía con las automáticas, para poder editarlas en el Sheet. */
function fillTags() {
  return withLock_(function () {
    var n = 0;
    readRows_('exercises').forEach(function (e) {
      if (String(e.tags || '').trim()) return;
      updateById_('exercises', e.id, { tags: autoTags_(e).join(', ') });
      n++;
    });
    Logger.log('Etiquetas rellenadas: ' + n);
    return n;
  });
}
