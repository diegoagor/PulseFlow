// PulseFlow — archivo generado por scripts/build-single.js. No lo edites a mano:
// edita src/ en el repo y vuelve a generarlo.

// ===== Config.gs =====
/**
 * Configuración general: pestañas del Sheet y valores por defecto.
 *
 * Las pestañas se leen por NOMBRE DE COLUMNA (fila 1), así que puedes
 * reordenar columnas o agregar columnas nuevas en el Sheet sin romper nada.
 * No cambies los nombres de las columnas listadas aquí.
 */
var SHEETS = {
  users: {
    name: 'Usuarios',
    headers: ['id', 'nombre', 'pin_hash', 'salt', 'unidad', 'creado']
  },
  modalities: {
    name: 'Modalidades',
    headers: ['id', 'nombre', 'metrica_default', 'orden', 'activo']
  },
  exercises: {
    name: 'Ejercicios',
    headers: ['id', 'modalidad_id', 'grupo', 'nombre', 'metrica', 'objetivo', 'activo', 'creado_por', 'creado', 'tags']
  },
  sessions: {
    name: 'Sesiones',
    headers: ['id', 'user_id', 'modalidad_id', 'inicio', 'fin']
  },
  sets: {
    name: 'Series',
    headers: ['id', 'session_id', 'user_id', 'exercise_id', 'n', 'peso_kg', 'reps', 'rir', 'distancia_km', 'tiempo_s', 'ts']
  },
  aiLog: {
    name: 'AiLog',
    headers: ['ts', 'user_id', 'tipo', 'modelo', 'tokens_in', 'tokens_out', 'cache_read', 'stop_reason']
  },
  // Recomendaciones diarias (las genera Insights.gs; no hace falta editarlas).
  insights: {
    name: 'Insights',
    headers: ['fecha', 'user_id', 'tipo', 'ref', 'nivel', 'titulo', 'detalle', 'valor', 'orden']
  },
  // Mediciones InBody: las cargas tú a mano. "usuario" = nombre del usuario en la app.
  // Los *_pct son el % de masa magra segmental respecto al ideal (100 = normal).
  inbody: {
    name: 'InBody',
    headers: ['fecha', 'usuario', 'peso_kg', 'musculo_kg', 'grasa_kg', 'grasa_pct', 'visceral',
      'brazo_der_pct', 'brazo_izq_pct', 'tronco_pct', 'pierna_der_pct', 'pierna_izq_pct']
  }
};

/**
 * Tipos de medida de un ejercicio:
 *  - peso_reps:        peso + repeticiones + RIR (press banca, sentadilla...)
 *  - reps:             solo repeticiones (flexiones, dominadas sin lastre...)
 *  - tiempo:           duración (plancha, comba...)
 *  - distancia_tiempo: distancia + duración (rodaje, remo ergómetro...)
 */
var METRICS = ['peso_reps', 'reps', 'tiempo', 'distancia_tiempo'];

var DEFAULTS = {
  CLAUDE_MODEL: 'claude-opus-5-5',
  CLAUDE_EFFORT: 'low',
  AI_DAILY_LIMIT: '30',
  TOKEN_DAYS: '30'
};

/** Lee una Script Property con valor por defecto. */
function prop_(key) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  return v === null || v === '' ? (DEFAULTS[key] !== undefined ? DEFAULTS[key] : null) : v;
}


// ===== Db.gs =====
/**
 * Acceso al Google Sheet.
 *
 * Reglas de concurrencia (varios usuarios cargando a la vez):
 *  - Toda escritura pasa por withLock_() (LockService a nivel script).
 *  - Las series solo se AGREGAN como filas nuevas; nunca se reescriben rangos
 *    compartidos.
 *  - Cada serie trae un id generado en el cliente: si un reintento la manda dos
 *    veces, la segunda se ignora.
 */

/**
 * El Sheet donde se guardan los datos: el Sheet al que está ligado el script,
 * o el de la Script Property SPREADSHEET_ID si la defines.
 */
function db_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('El script no está ligado a un Sheet. Créalo desde el Sheet (Extensiones > Apps Script) o define SPREADSHEET_ID en Script Properties.');
  return ss;
}

var checkedHeaders_ = {};

/**
 * Devuelve la pestaña; si no existe, la crea con sus encabezados.
 * Si a una pestaña existente le falta una columna nueva (p. ej. "tags"),
 * la agrega al final de la fila 1.
 */
function sheet_(key) {
  var def = SHEETS[key];
  var ss = db_();
  var sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
    sh.setFrozenRows(1);
  } else if (!checkedHeaders_[key]) {
    var hs = headers_(sh);
    var missing = def.headers.filter(function (h) { return hs.indexOf(h) < 0; });
    if (missing.length && hs.length) sh.getRange(1, hs.length + 1, 1, missing.length).setValues([missing]);
  }
  checkedHeaders_[key] = true;
  return sh;
}

/** Devuelve los encabezados reales de la pestaña (fila 1). */
function headers_(sh) {
  var lastCol = sh.getLastColumn();
  if (lastCol < 1) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
}

/** Lee todas las filas como objetos {columna: valor}. */
function readRows_(key) {
  var sh = sheet_(key);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var hs = headers_(sh);
  var values = sh.getRange(2, 1, last - 1, hs.length).getValues();
  var out = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    if (row.join('') === '') continue; // fila vacía
    var o = { _row: r + 2 };
    for (var c = 0; c < hs.length; c++) if (hs[c]) o[hs[c]] = row[c];
    out.push(o);
  }
  return out;
}

/** Agrega filas al final. Llamar SIEMPRE dentro de withLock_(). */
function appendRows_(key, objs) {
  if (!objs.length) return;
  var sh = sheet_(key);
  var hs = headers_(sh);
  var rows = objs.map(function (o) {
    return hs.map(function (h) { return o[h] === undefined || o[h] === null ? '' : o[h]; });
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, hs.length).setValues(rows);
}

/** Busca la fila por id y aplica los campos de patch. Llamar dentro de withLock_(). */
function updateById_(key, id, patch) {
  var sh = sheet_(key);
  var hs = headers_(sh);
  var idCol = hs.indexOf('id') + 1;
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, idCol, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      Object.keys(patch).forEach(function (k) {
        var c = hs.indexOf(k);
        if (c >= 0) sh.getRange(i + 2, c + 1).setValue(patch[k]);
      });
      return true;
    }
  }
  return false;
}

/** Borra la fila con ese id. Llamar dentro de withLock_(). */
function deleteById_(key, id) {
  var sh = sheet_(key);
  var hs = headers_(sh);
  var idCol = hs.indexOf('id') + 1;
  var last = sh.getLastRow();
  if (last < 2) return false;
  var ids = sh.getRange(2, idCol, last - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(id)) { sh.deleteRow(i + 2); return true; }
  }
  return false;
}

/** Lee los ids de las últimas n filas (para evitar duplicados por reintentos). */
function recentIds_(key, n) {
  var sh = sheet_(key);
  var hs = headers_(sh);
  var idCol = hs.indexOf('id') + 1;
  var last = sh.getLastRow();
  if (last < 2) return {};
  var start = Math.max(2, last - n + 1);
  var vals = sh.getRange(start, idCol, last - start + 1, 1).getValues();
  var seen = {};
  vals.forEach(function (v) { seen[String(v[0])] = true; });
  return seen;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('El servidor está ocupado. Reintenta en unos segundos.');
  try {
    var result = fn();
    SpreadsheetApp.flush();
    return result;
  } finally {
    lock.releaseLock();
  }
}

function uuid_() { return Utilities.getUuid(); }

/** Normaliza nombres para detectar duplicados: minúsculas, sin tildes ni símbolos. */
function norm_(s) {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function slug_(s) { return norm_(s).replace(/ /g, '-'); }

function iso_(d) {
  if (!d) return '';
  if (Object.prototype.toString.call(d) === '[object Date]') return d.toISOString();
  return String(d);
}

function num_(v) {
  if (v === '' || v === null || v === undefined) return null;
  var n = Number(v);
  return isNaN(n) ? null : n;
}

function bool_(v) {
  if (v === '' || v === null || v === undefined) return true; // vacío = activo
  if (typeof v === 'boolean') return v;
  var s = String(v).toLowerCase();
  return !(s === 'false' || s === 'no' || s === '0' || s === 'falso');
}


// ===== Seed.gs =====
/**
 * CATÁLOGO INICIAL DE EJERCICIOS — edítalo libremente.
 *
 * Formato de cada ejercicio:   'Nombre'  o  'Nombre|metrica'  o  'Nombre|metrica|objetivo'
 *   metrica: peso_reps | reps | tiempo | distancia_tiempo
 *            (si no la pones, se usa la metrica_default de la modalidad)
 *   objetivo: texto libre, ej. '3 × 6–8' o '5 km'
 *
 * Después de editar, ejecuta syncCatalog() desde el editor de Apps Script:
 * agrega lo que falte y NO duplica ni borra nada. También puedes editar
 * directamente las pestañas "Modalidades" y "Ejercicios" del Sheet
 * (poner activo = FALSE oculta un ejercicio sin borrar su historial).
 */
var SEED_CATALOG = [
  {
    id: 'gym', nombre: 'Gym: pesas y máquinas', metrica: 'peso_reps',
    grupos: {
      'Pecho': ['Press banca con barra|peso_reps|4 × 6–8', 'Press inclinado con mancuernas|peso_reps|3 × 8–10',
        'Press de pecho en máquina|peso_reps|3 × 6–8', 'Aperturas en polea|peso_reps|3 × 12', 'Fondos en paralelas|reps'],
      'Espalda': ['Dominadas|reps', 'Jalón al pecho|peso_reps|3 × 8–10', 'Remo con barra|peso_reps|3 × 8',
        'Remo en máquina|peso_reps|3 × 8–10', 'Remo con mancuerna|peso_reps|3 × 10', 'Peso muerto|peso_reps|3 × 5'],
      'Hombros': ['Press militar con barra|peso_reps|3 × 6–8', 'Press de hombro en máquina|peso_reps|3 × 8–10',
        'Elevaciones laterales|peso_reps|3 × 12–15', 'Face pull|peso_reps|3 × 15'],
      'Brazos': ['Curl con barra|peso_reps|3 × 10', 'Curl martillo|peso_reps|3 × 10–12',
        'Extensión de tríceps en polea|peso_reps|3 × 12', 'Press francés|peso_reps|3 × 10'],
      'Piernas': ['Sentadilla con barra|peso_reps|4 × 5–6', 'Prensa de piernas|peso_reps|3 × 8–10',
        'Peso muerto rumano|peso_reps|3 × 8', 'Extensión de cuádriceps|peso_reps|3 × 12', 'Curl femoral|peso_reps|3 × 12',
        'Zancadas con mancuernas|peso_reps|3 × 10', 'Hip thrust|peso_reps|3 × 10', 'Elevación de gemelos|peso_reps|3 × 15'],
      'Core': ['Plancha|tiempo', 'Crunch en polea|peso_reps|3 × 15', 'Elevación de piernas colgado|reps'],
      'Cardio': ['Cinta|distancia_tiempo', 'Bicicleta estática|distancia_tiempo', 'Remo ergómetro|distancia_tiempo', 'Elíptica|tiempo']
    }
  },
  {
    id: 'casa', nombre: 'Gym en casa', metrica: 'reps',
    grupos: {
      'Tren superior': ['Flexiones', 'Flexiones diamante', 'Fondos en silla', 'Dominadas en barra de puerta',
        'Remo con mancuerna|peso_reps', 'Press de hombro con mancuernas|peso_reps', 'Curl con mancuernas|peso_reps'],
      'Tren inferior': ['Sentadilla', 'Sentadilla goblet|peso_reps', 'Zancadas', 'Puente de glúteos', 'Sentadilla búlgara'],
      'Core': ['Plancha|tiempo', 'Plancha lateral|tiempo', 'Mountain climbers', 'Hollow hold|tiempo'],
      'Cardio': ['Burpees', 'Saltos de comba|tiempo', 'Jumping jacks']
    }
  },
  {
    id: 'crossfit', nombre: 'CrossFit', metrica: 'peso_reps',
    grupos: {
      'Halterofilia': ['Clean', 'Power clean', 'Snatch', 'Clean and jerk', 'Thruster', 'Push press'],
      'Fuerza': ['Back squat', 'Front squat', 'Deadlift', 'Overhead squat'],
      'Gimnásticos': ['Pull-ups|reps', 'Toes to bar|reps', 'Muscle-ups|reps', 'Handstand push-ups|reps',
        'Box jumps|reps', 'Wall balls'],
      'Monoestructural': ['Remo|distancia_tiempo', 'Assault bike|tiempo', 'Double unders|reps', 'Carrera|distancia_tiempo']
    }
  },
  {
    id: 'running', nombre: 'Running / maratón', metrica: 'distancia_tiempo',
    grupos: {
      'Rodaje': ['Rodaje suave', 'Tirada larga', 'Ritmo de maratón'],
      'Calidad': ['Series (intervalos)', 'Tempo / umbral', 'Fartlek', 'Cuestas'],
      'Otros': ['Carrera de competición', 'Técnica de carrera|tiempo'],
      'Fuerza para corredores': ['Sentadilla búlgara|peso_reps', 'Elevación de gemelos|peso_reps',
        'Peso muerto a una pierna|peso_reps']
    }
  }
];


// ===== Tags.gs =====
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
  { name: 'Músculo', tags: ['Pecho', 'Espalda', 'Hombros', 'Bíceps', 'Tríceps', 'Piernas', 'Glúteos', 'Gemelos', 'Core', 'Cardio'] },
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


// ===== Setup.gs =====
/**
 * Ejecutar UNA vez desde el editor de Apps Script (menú Ejecutar > setup).
 * - Crea las pestañas que falten con sus encabezados.
 * - Guarda el id del Sheet y un secreto para firmar sesiones.
 * - Carga el catálogo inicial (Seed.gs).
 * Es seguro volver a ejecutarlo: no borra datos.
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Este script debe estar ligado al Sheet (Extensiones > Apps Script desde el Sheet).');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());
  if (!props.getProperty('TOKEN_SECRET')) {
    props.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  }

  Object.keys(SHEETS).forEach(function (key) {
    var def = SHEETS[key];
    var sh = ss.getSheetByName(def.name);
    if (!sh) sh = ss.insertSheet(def.name);
    var existing = sh.getLastColumn() > 0 ? headers_(sh) : [];
    var missing = def.headers.filter(function (h) { return existing.indexOf(h) < 0; });
    if (existing.filter(String).length === 0) {
      sh.getRange(1, 1, 1, def.headers.length).setValues([def.headers]);
    } else if (missing.length) {
      sh.getRange(1, existing.length + 1, 1, missing.length).setValues([missing]);
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold');
  });

  // La hoja por defecto "Hoja 1"/"Sheet1" sobra si está vacía.
  ['Hoja 1', 'Sheet1', 'Hoja1'].forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });

  var r = syncCatalog();
  Logger.log('Setup OK. Modalidades nuevas: %s, ejercicios nuevos: %s', r.modalities, r.exercises);
  return r;
}

/**
 * Agrega al Sheet las modalidades y ejercicios de SEED_CATALOG que falten.
 * Compara por nombre normalizado dentro de cada modalidad. Nunca borra.
 */
function syncCatalog() {
  return withLock_(function () {
    var mods = readRows_('modalities');
    var exs = readRows_('exercises');
    var modIds = {};
    mods.forEach(function (m) { modIds[String(m.id)] = true; });
    var exKeys = {};
    exs.forEach(function (e) { exKeys[e.modalidad_id + '|' + norm_(e.nombre)] = true; });

    var newMods = [], newExs = [], now = new Date();
    SEED_CATALOG.forEach(function (m, i) {
      if (!modIds[m.id]) {
        newMods.push({ id: m.id, nombre: m.nombre, metrica_default: m.metrica, orden: (i + 1) * 10, activo: true });
      }
      Object.keys(m.grupos).forEach(function (grupo) {
        m.grupos[grupo].forEach(function (spec) {
          var parts = spec.split('|');
          var nombre = parts[0].trim();
          var metrica = (parts[1] || m.metrica).trim();
          if (METRICS.indexOf(metrica) < 0) throw new Error('Métrica inválida en Seed: ' + spec);
          var key = m.id + '|' + norm_(nombre);
          if (exKeys[key]) return;
          exKeys[key] = true;
          newExs.push({
            id: m.id + '-' + slug_(nombre), modalidad_id: m.id, grupo: grupo, nombre: nombre,
            metrica: metrica, objetivo: (parts[2] || '').trim(), activo: true, creado_por: 'seed', creado: now
          });
          var last = newExs[newExs.length - 1];
          last.tags = autoTags_(last).join(', ');
        });
      });
    });
    appendRows_('modalities', newMods);
    appendRows_('exercises', newExs);
    return { modalities: newMods.length, exercises: newExs.length };
  });
}


// ===== Auth.gs =====
/**
 * Usuarios con PIN.
 *
 * Modelo de seguridad (v1, pensado para pocas personas de confianza):
 *  - La web app se ejecuta con la cuenta del dueño; los usuarios NO tienen
 *    acceso al Sheet.
 *  - Cada usuario tiene un PIN de 4–8 dígitos, guardado como SHA-256 con salt.
 *  - Tras 5 PIN incorrectos, ese usuario queda bloqueado 15 minutos.
 *  - Al entrar se emite un token firmado con HMAC (secreto en Script
 *    Properties) que caduca a los TOKEN_DAYS días. Cada llamada lo verifica.
 *  - Opcional: si existe la Script Property SIGNUP_CODE, crear usuario la exige.
 * Para muchas cuentas habrá que pasar a login real (OAuth); ver README.
 */

function hashPin_(pin, salt) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

/** Secreto para firmar sesiones. Se crea solo la primera vez. */
function secret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('TOKEN_SECRET');
  if (s) return s;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    s = props.getProperty('TOKEN_SECRET');
    if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('TOKEN_SECRET', s); }
    return s;
  } finally { lock.releaseLock(); }
}

function sign_(payload) {
  var sig = Utilities.computeHmacSha256Signature(payload, secret_());
  return Utilities.base64EncodeWebSafe(sig);
}

function makeToken_(userId) {
  var exp = Date.now() + Number(prop_('TOKEN_DAYS')) * 86400000;
  var payload = Utilities.base64EncodeWebSafe(userId + '|' + exp);
  return payload + '.' + sign_(payload);
}

/** Verifica el token y devuelve el usuario. Lanza error si no es válido. */
function requireUser_(token) {
  if (!token || typeof token !== 'string' || token.indexOf('.') < 0) throw new Error('AUTH: sesión no válida');
  var parts = token.split('.');
  if (sign_(parts[0]) !== parts[1]) throw new Error('AUTH: sesión no válida');
  var decoded = Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString().split('|');
  if (Number(decoded[1]) < Date.now()) throw new Error('AUTH: la sesión caducó, vuelve a entrar');
  var user = findUser_(decoded[0]);
  if (!user) throw new Error('AUTH: usuario no encontrado');
  return user;
}

function findUser_(id) {
  var rows = readRows_('users');
  for (var i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id)) return rows[i];
  return null;
}

function publicUser_(u) {
  return { id: String(u.id), nombre: String(u.nombre), unidad: u.unidad === 'lb' ? 'lb' : 'kg' };
}

/** Lista para la pantalla de entrada (solo id y nombre). */
function apiPublicUsers() {
  var users = readRows_('users').map(function (u) { return { id: String(u.id), nombre: String(u.nombre) }; });
  return { users: users, needsCode: !!PropertiesService.getScriptProperties().getProperty('SIGNUP_CODE') };
}

function apiCreateUser(nombre, pin, code) {
  nombre = String(nombre || '').trim();
  pin = String(pin || '');
  if (nombre.length < 2 || nombre.length > 30) throw new Error('El nombre debe tener entre 2 y 30 caracteres.');
  if (!/^\d{4,8}$/.test(pin)) throw new Error('El PIN debe tener entre 4 y 8 dígitos.');
  var required = PropertiesService.getScriptProperties().getProperty('SIGNUP_CODE');
  if (required && String(code || '') !== required) throw new Error('Código de invitación incorrecto.');

  var user = withLock_(function () {
    var existing = readRows_('users');
    if (existing.some(function (u) { return norm_(u.nombre) === norm_(nombre); })) {
      throw new Error('Ya existe un usuario con ese nombre.');
    }
    var salt = Utilities.getUuid();
    var u = { id: uuid_(), nombre: nombre, pin_hash: hashPin_(pin, salt), salt: salt, unidad: 'kg', creado: new Date() };
    appendRows_('users', [u]);
    return u;
  });
  return { token: makeToken_(user.id), user: publicUser_(user) };
}

function apiLogin(userId, pin) {
  var cache = CacheService.getScriptCache();
  var failKey = 'pinfail:' + userId;
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('Demasiados intentos. Espera 15 minutos.');
  var user = findUser_(userId);
  if (!user) throw new Error('Usuario no encontrado.');
  if (!String(user.salt || '') || !String(user.pin_hash || '')) {
    throw new Error('El PIN de este usuario está dañado en el Sheet (falta pin_hash o salt). Hay que restablecerlo.');
  }
  if (hashPin_(String(pin || ''), user.salt) !== user.pin_hash) {
    cache.put(failKey, String(fails + 1), 900);
    throw new Error('PIN incorrecto.');
  }
  cache.remove(failKey);
  return { token: makeToken_(user.id), user: publicUser_(user) };
}

function apiSetUnit(token, unit) {
  var user = requireUser_(token);
  if (unit !== 'kg' && unit !== 'lb') throw new Error('Unidad inválida.');
  withLock_(function () { updateById_('users', user.id, { unidad: unit }); });
  return { unidad: unit };
}

function apiChangePin(token, oldPin, newPin) {
  var user = requireUser_(token);
  if (hashPin_(String(oldPin || ''), user.salt) !== user.pin_hash) throw new Error('PIN actual incorrecto.');
  if (!/^\d{4,8}$/.test(String(newPin || ''))) throw new Error('El PIN debe tener entre 4 y 8 dígitos.');
  var salt = Utilities.getUuid();
  withLock_(function () { updateById_('users', user.id, { pin_hash: hashPin_(String(newPin), salt), salt: salt }); });
  return { ok: true };
}


// ===== Api.gs =====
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
  return { id: String(s.id), modalidad_id: String(s.modalidad_id), inicio: iso_(s.inicio), fin: iso_(s.fin) };
}

/** Todo lo que necesita la app al abrir: usuario, catálogo y sesión abierta. */
function apiBootstrap(token) {
  var user = requireUser_(token);
  var modalities = readRows_('modalities')
    .filter(function (m) { return bool_(m.activo); })
    .sort(function (a, b) { return (num_(a.orden) || 0) - (num_(b.orden) || 0); })
    .map(function (m) { return { id: String(m.id), nombre: String(m.nombre), metrica_default: String(m.metrica_default || 'peso_reps') }; });
  var exercises = readRows_('exercises')
    .filter(function (e) { return bool_(e.activo); })
    .map(exerciseOut_);

  var open = null;
  readRows_('sessions').forEach(function (s) {
    if (String(s.user_id) !== String(user.id) || s.fin) return;
    if (!open || new Date(s.inicio) > new Date(open.inicio)) open = s;
  });
  // Una sesión abierta hace más de 18 h se considera abandonada.
  if (open && Date.now() - new Date(open.inicio).getTime() > 18 * 3600000) open = null;

  // Una sola lectura de Series: series de la sesión abierta y ejercicios recientes.
  var sets = [], lastUse = {};
  readRows_('sets').forEach(function (s) {
    if (String(s.user_id) !== String(user.id)) return;
    if (open && String(s.session_id) === String(open.id)) sets.push(setOut_(s));
    var t = new Date(s.ts).getTime() || 0, id = String(s.exercise_id);
    if (!lastUse[id] || t > lastUse[id]) lastUse[id] = t;
  });
  var recent = Object.keys(lastUse).sort(function (a, b) { return lastUse[b] - lastUse[a]; }).slice(0, 30);
  ensureDailyTrigger_();
  var insights = [];
  try { insights = insightsFor_(user); } catch (e) { Logger.log('insights: ' + e); }
  return {
    user: publicUser_(user), modalities: modalities, exercises: exercises,
    session: open ? sessionOut_(open) : null, sets: sets, insights: insights, recent: recent, tagGroups: TAG_GROUPS,
    aiEnabled: !!PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY')
  };
}

function apiStartSession(token, modalidadId) {
  var user = requireUser_(token);
  var mod = readRows_('modalities').filter(function (m) { return String(m.id) === String(modalidadId); })[0];
  if (!mod) throw new Error('Modalidad no encontrada.');
  return withLock_(function () {
    // Cierra cualquier sesión que el usuario hubiese dejado abierta.
    readRows_('sessions').forEach(function (s) {
      if (String(s.user_id) === String(user.id) && !s.fin) updateById_('sessions', s.id, { fin: new Date() });
    });
    var s = { id: uuid_(), user_id: user.id, modalidad_id: mod.id, inicio: new Date(), fin: '' };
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

  var mine = readRows_('sets').filter(function (s) {
    return String(s.user_id) === String(userId) && String(s.exercise_id) === String(exerciseId) &&
      String(s.session_id) !== String(currentSessionId || '');
  });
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
  readRows_('sets').forEach(function (s) {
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


// ===== Claude.gs =====
/**
 * Recomendaciones de Claude (API de Anthropic) desde el servidor.
 *
 * Diseño para gastar poco:
 *  - La API key vive en Script Properties (ANTHROPIC_API_KEY); nunca llega al navegador.
 *  - Solo se envía un resumen compacto: últimas sesiones de ESE ejercicio, en texto corto.
 *  - Respuesta en JSON con esquema fijo (structured outputs): nada de texto libre que parsear.
 *  - El system prompt es fijo y va marcado con cache_control (prompt caching).
 *    Ojo: la API solo cachea prefijos de cierto tamaño mínimo; si el prompt es más
 *    corto, simplemente no se cachea (sin error).
 *  - Respuestas cacheadas en CacheService hasta que guardes una serie nueva.
 *  - Límite de llamadas por usuario y día (AI_DAILY_LIMIT, por defecto 30).
 *  - Esfuerzo bajo por defecto (CLAUDE_EFFORT=low). Modelo configurable (CLAUDE_MODEL).
 *  - Cada llamada queda registrada en la pestaña AiLog (tokens usados).
 */

var API_URL = 'https://api.anthropic.com/v1/messages';
var API_VERSION = '2026-10-21';

var SUGGEST_SYSTEM = [
  'Eres el entrenador personal dentro de la app de entrenamiento "PulseFlow".',
  'Recibes el historial reciente de UN ejercicio de un usuario y propones la próxima serie.',
  '',
  'Formato del historial:',
  '- peso_reps: "50x8@2" = 50 kg, 8 repeticiones, RIR 2 (repeticiones en reserva). Sin "@" = RIR no registrado.',
  '- reps: "12" = 12 repeticiones sin carga externa.',
  '- tiempo: "45s" o "3:30" = duración.',
  '- distancia_tiempo: "5.2km 27:30" = distancia y duración.',
  'Los pesos siempre van en kg; la app convierte a lb si hace falta.',
  '',
  'Criterios:',
  '- Sobrecarga progresiva prudente. Si la última vez completó el rango del objetivo con RIR >= 2, sube carga',
  '  (en general 2,5 kg en tren superior y 2,5–5 kg en tren inferior; en máquinas, el siguiente escalón).',
  '- Si el RIR fue 0–1 o no completó las repeticiones, mantén la carga y busca completar reps.',
  '- Si hay series hechas HOY, ajusta la siguiente serie según cómo fueron (fatiga, RIR).',
  '- Running: progresa volumen o ritmo de forma conservadora (no más de ~10% de volumen semanal).',
  '- Nunca recomiendes saltos grandes. Si los datos son pocos o raros, sé conservador y dilo.',
  '- No des consejos médicos. Si el historial sugiere dolor o lesión, recomienda parar y consultar.',
  '',
  'Rellena solo los campos que aplican a la métrica del ejercicio; el resto, null.',
  'La "nota" va en español, tuteando, máximo 2 frases. El "motivo" explica el porqué en 1 frase.'
].join('\n');

var SUGGEST_SCHEMA = {
  type: 'object',
  properties: {
    peso_kg: { type: ['number', 'null'] },
    reps: { type: ['integer', 'null'] },
    rir: { type: ['integer', 'null'] },
    distancia_km: { type: ['number', 'null'] },
    tiempo_s: { type: ['integer', 'null'] },
    series_restantes: { type: ['integer', 'null'] },
    nota: { type: 'string' },
    motivo: { type: 'string' }
  },
  required: ['peso_kg', 'reps', 'rir', 'distancia_km', 'tiempo_s', 'series_restantes', 'nota', 'motivo'],
  additionalProperties: false
};

var REVIEW_SYSTEM = [
  'Eres el entrenador personal dentro de la app de entrenamiento "PulseFlow".',
  'Recibes un resumen de las sesiones de los últimos 14 días de un usuario, separadas por semana.',
  'Formato de cada serie: "50x8@2" = 50 kg × 8 reps, RIR 2; "5.2km 27:30" = distancia y tiempo; "45s" = duración.',
  'Analiza: constancia (días entrenados), progresión de cargas o volumen, ejercicios estancados,',
  'equilibrio entre grupos musculares y señales de fatiga.',
  'Responde en español, tuteando, concreto y sin relleno. No inventes datos que no estén en el resumen.',
  'No des consejos médicos.'
].join('\n');

var REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    resumen: { type: 'string' },
    bien: { type: 'array', items: { type: 'string' } },
    mejorar: { type: 'array', items: { type: 'string' } },
    proxima_semana: { type: 'string' }
  },
  required: ['resumen', 'bien', 'mejorar', 'proxima_semana'],
  additionalProperties: false
};

function fmtDur_(s) {
  s = Math.round(s || 0);
  var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  var mm = (h ? String(m).padStart(2, '0') : String(m)) + ':' + String(sec).padStart(2, '0');
  return h ? h + ':' + mm : mm;
}

/** Serie en texto compacto según la métrica. */
function compactSet_(s, metrica) {
  if (metrica === 'peso_reps') return (s.peso_kg || 0) + 'x' + (s.reps || 0) + (s.rir !== null && s.rir !== '' && s.rir !== undefined ? '@' + s.rir : '');
  if (metrica === 'reps') return String(s.reps || 0);
  if (metrica === 'tiempo') return (s.tiempo_s || 0) < 60 ? (s.tiempo_s || 0) + 's' : fmtDur_(s.tiempo_s);
  return (s.distancia_km || 0) + 'km ' + fmtDur_(s.tiempo_s);
}

function dayKey_(d) {
  return Utilities.formatDate(new Date(d), Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

function checkDailyLimit_(userId) {
  var cache = CacheService.getScriptCache();
  var key = 'aicount:' + userId + ':' + dayKey_(new Date());
  var n = Number(cache.get(key) || 0);
  if (n >= Number(prop_('AI_DAILY_LIMIT'))) throw new Error('Llegaste al límite diario de consultas a Claude.');
  cache.put(key, String(n + 1), 86400);
}

/** Llamada a la API. Devuelve el objeto JSON ya parseado. */
function callClaude_(userId, tipo, system, userText, schema, maxTokens) {
  var key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_API_KEY');
  if (!key) throw new Error('Claude no está configurado: falta ANTHROPIC_API_KEY en Script Properties.');
  var model = prop_('CLAUDE_MODEL');
  var body = {
    model: model,
    max_tokens: maxTokens,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: prop_('CLAUDE_EFFORT'), format: { type: 'json_schema', schema: schema } },
    messages: [{ role: 'user', content: userText }]
  };
  var headers = { 'x-api-key': key, 'anthropic-version': API_VERSION };

  // Si la petición es rechazada por los filtros de seguridad del modelo, la API
  // reintenta en otro modelo (fallback del lado del servidor).
  var withFallback = prop_('CLAUDE_FALLBACK') !== 'off';
  if (withFallback) {
    body.fallbacks = 'default';
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
  }

  var res = fetchClaude_(body, headers);
  if (res.getResponseCode() === 400 && withFallback && /fallback/i.test(res.getContentText())) {
    delete body.fallbacks; delete headers['anthropic-beta'];
    res = fetchClaude_(body, headers);
  }
  var code = res.getResponseCode();
  var data = JSON.parse(res.getContentText() || '{}');
  if (code === 429 || code === 529) throw new Error('Claude está saturado ahora mismo. Prueba en un minuto.');
  if (code !== 200) {
    var msg = data && data.error && data.error.message ? data.error.message : ('HTTP ' + code);
    throw new Error('Error de la API de Claude: ' + msg);
  }

  var u = data.usage || {};
  withLock_(function () {
    appendRows_('aiLog', [{
      ts: new Date(), user_id: userId, tipo: tipo, modelo: data.model || model,
      tokens_in: u.input_tokens || 0, tokens_out: u.output_tokens || 0,
      cache_read: u.cache_read_input_tokens || 0, stop_reason: data.stop_reason || ''
    }]);
  });

  if (data.stop_reason === 'refusal') throw new Error('Claude no pudo responder a esta consulta.');
  if (data.stop_reason === 'max_tokens') throw new Error('La respuesta de Claude quedó cortada. Reintenta.');
  var text = (data.content || []).filter(function (b) { return b.type === 'text'; })
    .map(function (b) { return b.text; }).join('');
  try { return JSON.parse(text); } catch (e) { throw new Error('Respuesta de Claude no válida.'); }
}

function fetchClaude_(body, headers) {
  return UrlFetchApp.fetch(API_URL, {
    method: 'post', contentType: 'application/json', headers: headers,
    payload: JSON.stringify(body), muteHttpExceptions: true
  });
}

/**
 * Sugerencia para la próxima serie de un ejercicio.
 * force=true ignora la caché.
 */
function apiSuggest(token, exerciseId, sessionId, force) {
  var user = requireUser_(token);
  var ex = readRows_('exercises').filter(function (e) { return String(e.id) === String(exerciseId); })[0];
  if (!ex) throw new Error('Ejercicio no encontrado.');
  ex = exerciseOut_(ex);

  var mine = readRows_('sets').filter(function (s) {
    return String(s.user_id) === String(user.id) && String(s.exercise_id) === String(ex.id);
  }).map(setOut_).sort(function (a, b) { return new Date(a.ts) - new Date(b.ts); });
  if (!mine.length) {
    return { cached: false, empty: true, nota: 'Todavía no hay series de este ejercicio. Haz una primera serie cómoda y luego te propongo cómo seguir.' };
  }

  var lastId = mine[mine.length - 1].id;
  var cacheKey = 'ai:' + user.id + ':' + ex.id + ':' + lastId;
  var cache = CacheService.getScriptCache();
  if (!force) {
    var hit = cache.get(cacheKey);
    if (hit) { var o = JSON.parse(hit); o.cached = true; return o; }
  }

  // Agrupa por sesión: hoy + las 6 sesiones anteriores.
  var bySession = {}, order = [];
  mine.forEach(function (s) {
    if (!bySession[s.session_id]) { bySession[s.session_id] = []; order.push(s.session_id); }
    bySession[s.session_id].push(s);
  });
  var today = sessionId && bySession[sessionId] ? bySession[sessionId] : [];
  var past = order.filter(function (id) { return id !== sessionId; }).slice(-6);
  var lines = past.map(function (id) {
    var ss = bySession[id].sort(function (a, b) { return (a.n || 0) - (b.n || 0); });
    return dayKey_(ss[0].ts) + ': ' + ss.map(function (s) { return compactSet_(s, ex.metrica); }).join(', ');
  });

  var userText = [
    'Ejercicio: ' + ex.nombre + ' (' + ex.grupo + ')',
    'Métrica: ' + ex.metrica,
    'Objetivo: ' + (ex.objetivo || 'no definido'),
    'Historial (más antiguo primero):',
    lines.length ? lines.join('\n') : '(sin sesiones anteriores)',
    'Hoy (' + dayKey_(new Date()) + '): ' + (today.length ? today.map(function (s) { return compactSet_(s, ex.metrica); }).join(', ') : 'sin series todavía'),
    'Propón la próxima serie.'
  ].join('\n');

  checkDailyLimit_(user.id);
  var out = callClaude_(user.id, 'serie', SUGGEST_SYSTEM, userText, SUGGEST_SCHEMA, 4000);
  cache.put(cacheKey, JSON.stringify(out), 21600);
  out.cached = false;
  return out;
}

/** Análisis de las últimas 2 semanas. Solo bajo demanda. */
function apiWeeklyReview(token) {
  var user = requireUser_(token);
  var since = Date.now() - 14 * 86400000;
  var exById = {};
  readRows_('exercises').forEach(function (e) { exById[String(e.id)] = exerciseOut_(e); });
  var modById = {};
  readRows_('modalities').forEach(function (m) { modById[String(m.id)] = String(m.nombre); });
  var sessions = readRows_('sessions').filter(function (s) {
    return String(s.user_id) === String(user.id) && new Date(s.inicio).getTime() >= since;
  }).sort(function (a, b) { return new Date(a.inicio) - new Date(b.inicio); });
  if (!sessions.length) return { empty: true, resumen: 'No hay sesiones en los últimos 14 días.' };

  var sessIds = {};
  sessions.forEach(function (s) { sessIds[String(s.id)] = true; });
  var sets = readRows_('sets').filter(function (s) { return sessIds[String(s.session_id)]; }).map(setOut_);

  var cacheKey = 'review:' + user.id + ':' + sets.length + ':' + (sets.length ? sets[sets.length - 1].id : '');
  var cache = CacheService.getScriptCache();
  var hit = cache.get(cacheKey);
  if (hit) return JSON.parse(hit);

  var weekCut = Date.now() - 7 * 86400000;
  var blocks = { 'Semana anterior': [], 'Últimos 7 días': [] };
  sessions.forEach(function (s) {
    var mySets = sets.filter(function (x) { return x.session_id === String(s.id); });
    var byEx = {};
    mySets.forEach(function (x) { (byEx[x.exercise_id] = byEx[x.exercise_id] || []).push(x); });
    var parts = Object.keys(byEx).map(function (exId) {
      var ex = exById[exId] || { nombre: exId, metrica: 'peso_reps' };
      var list = byEx[exId].sort(function (a, b) { return (a.n || 0) - (b.n || 0); });
      return '  ' + ex.nombre + ': ' + list.map(function (x) { return compactSet_(x, ex.metrica); }).join(', ');
    });
    var label = new Date(s.inicio).getTime() >= weekCut ? 'Últimos 7 días' : 'Semana anterior';
    blocks[label].push(dayKey_(s.inicio) + ' · ' + (modById[String(s.modalidad_id)] || s.modalidad_id) +
      (parts.length ? '\n' + parts.join('\n') : ' (sin series)'));
  });
  var userText = Object.keys(blocks).map(function (k) {
    return k + ':\n' + (blocks[k].length ? blocks[k].join('\n') : '(sin sesiones)');
  }).join('\n\n');

  checkDailyLimit_(user.id);
  var out = callClaude_(user.id, 'semanal', REVIEW_SYSTEM, userText, REVIEW_SCHEMA, 6000);
  cache.put(cacheKey, JSON.stringify(out), 21600);
  return out;
}


// ===== Insights.gs =====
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
  if (props.getProperty('DAILY_TRIGGER') === 'ok') return;
  try {
    var exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyInsights'; });
    if (!exists) ScriptApp.newTrigger('dailyInsights').timeBased().everyDays(1).atHour(5).create();
    props.setProperty('DAILY_TRIGGER', 'ok');
  } catch (e) {
    // Sin permiso para crear activadores: los insights se calculan igual al abrir la app.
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
  var sessions = {};
  readRows_('sessions').forEach(function (s) { sessions[String(s.id)] = s; });
  var sets = readRows_('sets').filter(function (s) { return String(s.user_id) === String(user.id); }).map(setOut_);
  var inbody = readRows_('inbody').filter(function (r) { return norm_(r.usuario) === norm_(user.nombre); });
  return buildInsights_(sets, exById, inbody, now);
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

function buildInsights_(sets, exById, inbody, now) {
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
      var t = parseTarget_(ex.objetivo) || { lo: INSIGHT_RULES.defaultRepRange[0], hi: INSIGHT_RULES.defaultRepRange[1] };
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
  sets.forEach(function (s) {
    var ex = exById[s.exercise_id];
    if (!ex) return;
    var ts = new Date(s.ts).getTime();
    if (ts >= week) trainedThisWeek = true;
    if (ex.metrica === 'distancia_tiempo') {
      if (ts >= week) kmCur += s.distancia_km || 0; else if (ts >= prevWeek) kmPrev += s.distancia_km || 0;
      return;
    }
    if (ex.metrica === 'tiempo') return;
    var g = Object.prototype.hasOwnProperty.call(INSIGHT_RULES.groupAlias, ex.grupo) ? INSIGHT_RULES.groupAlias[ex.grupo] : ex.grupo;
    if (!g || !INSIGHT_RULES.weeklySets[g]) return;
    if (ts >= week) cur[g] = (cur[g] || 0) + 1; else if (ts >= prevWeek) prev[g] = (prev[g] || 0) + 1;
  });

  if (!trainedThisWeek && sets.length) {
    out.push({ tipo: 'grupo', ref: '', nivel: 'alerta', valor: null, orden: 5,
      titulo: 'Esta semana no has entrenado', detalle: 'No hay series en los últimos 7 días.' });
  } else if (trainedThisWeek) {
    var falta = [], sobra = [];
    Object.keys(INSIGHT_RULES.weeklySets).forEach(function (g) {
      var r = INSIGHT_RULES.weeklySets[g], n = cur[g] || 0;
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
      var sugeridos = Object.keys(exById).map(function (id) { return exById[id]; })
        .filter(function (e) { return e.modalidad_id === 'gym' && e.grupo === x.g && e.metrica === 'peso_reps'; })
        .slice(0, 2).map(function (e) { return e.nombre; });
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


// ===== Code.gs =====
/** Punto de entrada de la web app. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Vida Sana')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Incluye otro archivo HTML dentro de la plantilla. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
