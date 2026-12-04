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
/** Cambia en cada versión publicada: invalida la caché del servidor de la versión anterior. */
var CODE_VERSION = 'f29908aa7e';

var SHEETS = {
  users: {
    name: 'Usuarios',
    // Objetivos de dieta y cuerpo: se editan desde Perfil o en el Sheet.
    headers: ['id', 'nombre', 'pin_hash', 'salt', 'unidad', 'creado', 'sexo', 'altura_cm', 'peso_objetivo_kg',
      'kcal_objetivo', 'proteina_objetivo_g', 'pct_proteina', 'pct_carbs', 'pct_grasas', 'objetivo_entreno', 'movilidad_extra']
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
    headers: ['id', 'user_id', 'modalidad_id', 'inicio', 'fin', 'rutina_id']
  },
  // Rutinas propias: cada fila es un día ("Día 1 · Upper A"). Sus ejercicios van en Rutina_items.
  routines: {
    name: 'Rutinas',
    headers: ['id', 'user_id', 'orden', 'tipo', 'modalidad_id', 'dia_semana', 'activo', 'creado']
  },
  routineItems: {
    name: 'Rutina_items',
    headers: ['id', 'rutina_id', 'orden', 'exercise_id', 'series', 'objetivo']
  },
  // Dieta. Valores por 100 g. categoria: proteina | carbohidrato | vegetal | grasa | fruta | lacteo | otro
  foods: {
    name: 'Alimentos',
    headers: ['id', 'nombre', 'marca', 'categoria', 'kcal_100g', 'proteina_100g', 'carbs_100g', 'grasas_100g',
      'porcion_g', 'fuente', 'creado_por', 'activo']
  },
  // Cada fila guarda sus kcal y macros ya calculados: si luego cambias un alimento, el historial no cambia.
  meals: {
    name: 'Comidas',
    headers: ['id', 'user_id', 'fecha', 'tipo', 'alimento_id', 'receta_id', 'descripcion', 'gramos',
      'kcal', 'proteina_g', 'carbs_g', 'grasas_g', 'origen', 'ts']
  },
  // Recetas: una fila por receta; sus ingredientes van en Receta_items (gramos para TODAS las raciones).
  recipes: {
    name: 'Recetas',
    headers: ['id', 'nombre', 'raciones', 'descripcion', 'pasos', 'creado_por', 'creado', 'activo']
  },
  recipeItems: {
    name: 'Receta_items',
    headers: ['id', 'receta_id', 'alimento_id', 'gramos', 'nota']
  },
  // Peso y composición corporal (báscula Renpho o carga manual).
  body: {
    name: 'Balanza',
    headers: ['id', 'user_id', 'fecha', 'peso_kg', 'imc', 'grasa_pct', 'masa_libre_grasa_kg', 'grasa_subcutanea_pct',
      'grasa_visceral', 'agua_pct', 'musculo_esqueletico_pct', 'masa_muscular_kg', 'masa_osea_kg', 'proteina_pct',
      'tmb_kcal', 'edad_metabolica', 'fuente', 'notas']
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
var headerCache_ = {}; // encabezados por pestaña, válidos durante una ejecución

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
    if (missing.length && hs.length) {
      sh.getRange(1, hs.length + 1, 1, missing.length).setValues([missing]);
      delete headerCache_[def.name];
    }
  }
  checkedHeaders_[key] = true;
  return sh;
}

/** Devuelve los encabezados reales de la pestaña (fila 1). */
function headers_(sh) {
  var name = sh.getName();
  if (headerCache_[name]) return headerCache_[name];
  var lastCol = sh.getLastColumn();
  if (lastCol < 1) return [];
  var hs = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
  headerCache_[name] = hs;
  return hs;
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

/**
 * Lee solo las últimas n filas (las más recientes, porque las filas se agregan al final).
 * Devuelve { rows, complete } — complete = true si se leyó la pestaña entera.
 */
function readRecent_(key, n) {
  var sh = sheet_(key);
  var last = sh.getLastRow();
  if (last < 2) return { rows: [], complete: true };
  var hs = headers_(sh);
  var start = Math.max(2, last - n + 1);
  var values = sh.getRange(start, 1, last - start + 1, hs.length).getValues();
  var out = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    if (row.join('') === '') continue;
    var o = { _row: start + r };
    for (var c = 0; c < hs.length; c++) if (hs[c]) o[hs[c]] = row[c];
    out.push(o);
  }
  return { rows: out, complete: start === 2 };
}

/**
 * Caché del servidor (CacheService) para lo que casi no cambia: catálogo y usuarios.
 * Cada grupo tiene una versión; al escribir se sube la versión y la caché vieja deja de usarse.
 * Si editas esas pestañas a mano en el Sheet, la app lo ve como mucho a los 10 minutos.
 */
var CACHE_TTL = 600;
function cacheVer_(group) {
  return CacheService.getScriptCache().get('ver:' + group) || '0';
}
function bumpCache_(group) {
  // Uuid y no Date.now(): dos escrituras en el mismo milisegundo darían la misma versión.
  CacheService.getScriptCache().put('ver:' + group, Utilities.getUuid(), 21600);
}
function cached_(group, key, fn) {
  var cache = CacheService.getScriptCache();
  var k = group + ':' + CODE_VERSION + ':' + cacheVer_(group) + ':' + key;
  var hit = cache.get(k);
  if (hit) return JSON.parse(hit);
  var val = fn();
  var s = JSON.stringify(val);
  if (s.length < 95000) cache.put(k, s, CACHE_TTL); // límite de CacheService: 100 KB por clave
  return val;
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
  touched_(key);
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
      touched_(key);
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
    if (String(ids[i][0]) === String(id)) { sh.deleteRow(i + 2); touched_(key); return true; }
  }
  return false;
}

/**
 * Borra todas las filas que cumplan pred(fila). Llamar dentro de withLock_().
 * Recorre de abajo arriba para que los números de fila no se desplacen.
 */
function deleteWhere_(key, pred) {
  var sh = sheet_(key);
  var rows = readRows_(key).filter(pred);
  for (var i = rows.length - 1; i >= 0; i--) sh.deleteRow(rows[i]._row);
  return rows.length;
}

/** Fecha 'yyyy-MM-dd' a partir de un Date de la celda o de un texto ya en ese formato. */
function dateKey_(v) {
  if (!v) return '';
  var s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var d = new Date(v);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');
}

/**
 * Texto libre del usuario para guardar en el Sheet. Si empieza por = + - @ se
 * le antepone un apóstrofo para que la hoja no lo ejecute como fórmula.
 */
function text_(v, max) {
  var s = String(v === null || v === undefined ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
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

var CACHE_GROUP = { users: 'users', modalities: 'cat', exercises: 'cat', foods: 'diet', recipes: 'diet', recipeItems: 'diet' };
/** Las escrituras en pestañas cacheadas invalidan su caché. */
function touched_(key) { if (CACHE_GROUP[key]) bumpCache_(CACHE_GROUP[key]); }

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
  },
  {
    id: 'movilidad', nombre: 'Movilidad', metrica: 'tiempo',
    grupos: {
      'Cadera': ['90/90 de cadera', 'Estiramiento de flexores de cadera', 'Rana (aductores)', 'Paloma (glúteo)'],
      'Columna': ['Gato-camello|reps', 'Rotación torácica en cuadrupedia|reps', 'Apertura torácica en el suelo|reps', 'Postura del niño'],
      'Hombros y pecho': ['Dislocaciones con banda|reps', 'Estiramiento de pectoral en puerta', 'Ángeles en la pared|reps'],
      'Piernas y tobillos': ['Estiramiento de isquiotibiales', 'Sentadilla profunda sostenida', 'Movilidad de tobillo en la pared|reps', 'Estiramiento de gemelos'],
      'Activación': ['Dead bug|reps', 'Bird dog|reps', 'Puente de glúteos|reps']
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

/** Sincroniza el catálogo una vez por versión (p. ej. cuando se agregó Movilidad). */
var CATALOG_VERSION = 'v2';
function ensureCatalog_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('CATALOG_VERSION') === CATALOG_VERSION) return;
  try { syncCatalog(); props.setProperty('CATALOG_VERSION', CATALOG_VERSION); } catch (e) { Logger.log('syncCatalog: ' + e); }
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
  // Cada llamada de la app verifica el usuario: se cachea la pestaña Usuarios.
  var rows = cached_('users', 'all', function () {
    return readRows_('users').map(function (u) { var o = Object.assign({}, u); delete o._row; return o; });
  });
  for (var i = 0; i < rows.length; i++) if (String(rows[i].id) === String(id)) return rows[i];
  return null;
}

function publicUser_(u) {
  return {
    id: String(u.id), nombre: String(u.nombre), unidad: u.unidad === 'lb' ? 'lb' : 'kg',
    sexo: String(u.sexo || '') === 'mujer' ? 'mujer' : 'hombre',
    targets: targetsOf_(u),
    goal: goalOf_(u), extraMobility: goalRules_(u).extraMobility
  };
}

/** Objetivos de dieta y cuerpo (con valores por defecto si la celda está vacía). */
function targetsOf_(u) {
  var pp = num_(u.pct_proteina), pc = num_(u.pct_carbs), pg = num_(u.pct_grasas);
  // Admite 40 o 0,4 en el Sheet.
  var pct = function (v, def) { return v === null ? def : (v <= 1 ? Math.round(v * 100) : v); };
  return {
    kcal: num_(u.kcal_objetivo), proteina_g: num_(u.proteina_objetivo_g),
    pct_proteina: pct(pp, 30), pct_carbs: pct(pc, 40), pct_grasas: pct(pg, 30),
    peso_objetivo_kg: num_(u.peso_objetivo_kg), altura_cm: num_(u.altura_cm)
  };
}

/** Guarda sexo (para el mapa muscular) y objetivos desde Perfil. */
function apiSetProfile(token, data) {
  var user = requireUser_(token);
  data = data || {};
  var patch = {};
  if (data.sexo !== undefined) {
    if (data.sexo !== 'hombre' && data.sexo !== 'mujer') throw new Error('Valor inválido.');
    patch.sexo = data.sexo;
  }
  if (data.objetivo_entreno !== undefined) {
    if (!GOALS[data.objetivo_entreno]) throw new Error('Objetivo inválido.');
    patch.objetivo_entreno = data.objetivo_entreno;
  }
  if (data.movilidad_extra !== undefined) patch.movilidad_extra = !!data.movilidad_extra;
  var nums = { kcal_objetivo: [500, 6000, 0], proteina_objetivo_g: [20, 400, 0], pct_proteina: [5, 70, 0], pct_carbs: [0, 80, 0],
    pct_grasas: [5, 70, 0], peso_objetivo_kg: [30, 300, 1], altura_cm: [100, 250, 0] };
  Object.keys(nums).forEach(function (k) {
    if (data[k] === undefined) return;
    patch[k] = data[k] === '' || data[k] === null ? '' : clean_(data[k], nums[k][0], nums[k][1], nums[k][2]);
  });
  if (patch.pct_proteina !== undefined || patch.pct_carbs !== undefined || patch.pct_grasas !== undefined) {
    var t = targetsOf_(Object.assign({}, user, patch));
    if (t.pct_proteina + t.pct_carbs + t.pct_grasas !== 100) throw new Error('Los % de macros tienen que sumar 100.');
  }
  withLock_(function () { updateById_('users', user.id, patch); });
  return publicUser_(Object.assign({}, user, patch));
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


// ===== Routines.gs =====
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


// ===== Goals.gs =====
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


// ===== Plans.gs =====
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


// ===== SeedNutrition.gs =====
/**
 * CATÁLOGO INICIAL DE ALIMENTOS Y RECETAS — edítalo libremente.
 *
 * Se carga solo la primera vez que alguien abre Dieta (o al ejecutar syncNutrition()).
 * syncNutrition() agrega lo que falte por id y nunca borra ni pisa lo que ya está.
 *
 * Alimento: [id, nombre, marca, categoria, kcal, proteína, carbos, grasas (por 100 g), porción g, fuente]
 *  - Los "A0..." vienen de etiquetas reales que fotografiaste.
 *  - Los "G..." son valores genéricos aproximados (tablas tipo USDA). Si tienes la
 *    etiqueta del producto que compras, crea el alimento con sus valores.
 *
 * Receta: { id, nombre, raciones, descripcion, pasos, items: [[alimento_id, gramos para todas las raciones]] }
 */
var SEED_FOODS = [
  ['A0001', 'Whey isolate vainilla (Gold Standard 100% Isolate)', 'Optimum Nutrition', 'proteina', 361, 83, 4, 1.2, 30, 'Etiqueta UE'],
  ['A0002', 'Yogur griego natural', 'Carrefour', 'lacteo', 126, 3.6, 5, 9.9, 125, 'FatSecret, pendiente verificar con etiqueta'],
  ['A0003', 'Atún claro al natural (escurrido)', 'Hacendado', 'proteina', 100, 23, 0.7, 0.6, 60, 'Etiqueta'],
  ['A0004', 'Queso feta en cubos', 'Mercadona (Kolios)', 'lacteo', 277, 16, 1, 23.2, 30, 'Etiqueta'],
  ['A0005', 'Yogur griego natural', 'Hacendado', 'lacteo', 124, 4.1, 4.3, 10, 125, 'FatSecret, pendiente verificar con etiqueta'],
  ['A0006', 'Tiras de pollo (pechuga al horno)', 'Carrefour Classic', 'proteina', 108, 24, 0.8, 1, 140, 'Etiqueta'],
  ['A0007', 'Patatas al vapor para microondas', 'Carrefour', 'carbohidrato', 73, 2.2, 16.1, 0.1, 200, 'Etiqueta'],
  ['A0008', 'Pimientos del piquillo enteros', 'Hacendado', 'vegetal', 37, 1, 7.4, 0, 80, 'Etiqueta'],
  ['G001', 'Pechuga de pollo (cruda)', '', 'proteina', 120, 22.5, 0, 2.6, 150, 'Genérico aprox.'],
  ['G002', 'Huevo entero', '', 'proteina', 143, 12.6, 0.7, 9.5, 55, 'Genérico aprox.'],
  ['G003', 'Salmón (crudo)', '', 'proteina', 208, 20.4, 0, 13.4, 150, 'Genérico aprox.'],
  ['G004', 'Carne picada de ternera 95% magra (cruda)', '', 'proteina', 137, 21.4, 0, 5, 150, 'Genérico aprox.'],
  ['G005', 'Lentejas cocidas', '', 'carbohidrato', 116, 9, 20.1, 0.4, 200, 'Genérico aprox.'],
  ['G006', 'Garbanzos cocidos', '', 'carbohidrato', 164, 8.9, 27.4, 2.6, 150, 'Genérico aprox.'],
  ['G007', 'Arroz blanco (crudo)', '', 'carbohidrato', 365, 7.1, 80, 0.7, 70, 'Genérico aprox.'],
  ['G008', 'Arroz blanco (cocido)', '', 'carbohidrato', 130, 2.7, 28.2, 0.3, 180, 'Genérico aprox.'],
  ['G009', 'Pasta (cruda)', '', 'carbohidrato', 371, 13, 74.7, 1.5, 80, 'Genérico aprox.'],
  ['G010', 'Patata (cruda)', '', 'carbohidrato', 77, 2, 17.5, 0.1, 200, 'Genérico aprox.'],
  ['G011', 'Batata / boniato (crudo)', '', 'carbohidrato', 86, 1.6, 20.1, 0.1, 200, 'Genérico aprox.'],
  ['G012', 'Copos de avena', '', 'carbohidrato', 389, 16.9, 66.3, 6.9, 50, 'Genérico aprox.'],
  ['G013', 'Tortitas de arroz', '', 'carbohidrato', 387, 8.2, 81.5, 2.8, 8, 'Genérico aprox.'],
  ['G014', 'Pan crujiente de centeno (crispbread)', '', 'carbohidrato', 366, 7.9, 82.2, 1.3, 13, 'Genérico aprox.'],
  ['G015', 'Brócoli', '', 'vegetal', 34, 2.8, 6.6, 0.4, 200, 'Genérico aprox.'],
  ['G016', 'Tomate', '', 'vegetal', 18, 0.9, 3.9, 0.2, 120, 'Genérico aprox.'],
  ['G017', 'Pimiento rojo', '', 'vegetal', 31, 1, 6, 0.3, 150, 'Genérico aprox.'],
  ['G018', 'Espinacas', '', 'vegetal', 23, 2.9, 3.6, 0.4, 100, 'Genérico aprox.'],
  ['G019', 'Rúcula / canónigos', '', 'vegetal', 25, 2.6, 3.7, 0.7, 40, 'Genérico aprox.'],
  ['G020', 'Aceite de oliva', '', 'grasa', 884, 0, 0, 100, 13.5, 'Genérico aprox. (1 cda ≈ 13,5 g)'],
  ['G021', 'Aguacate', '', 'grasa', 160, 2, 8.5, 14.7, 70, 'Genérico aprox.'],
  ['G022', 'Plátano / banana', '', 'fruta', 89, 1.1, 22.8, 0.3, 120, 'Genérico aprox.'],
  ['G023', 'Manzana', '', 'fruta', 52, 0.3, 13.8, 0.2, 180, 'Genérico aprox.'],
  ['G024', 'Kiwi', '', 'fruta', 61, 1.1, 14.7, 0.5, 75, 'Genérico aprox.']
];

var SEED_RECIPES = [
  { id: 'R-pollo-arroz', nombre: 'Arroz con pollo y verduras', raciones: 2, descripcion: 'Meal prep para 2 comidas.',
    pasos: '1. Cuece el arroz (unos 15 min).\n2. Corta el pollo en dados y dóralo en la sartén con el aceite.\n3. Agrega el pimiento y el brócoli, 5–7 min.\n4. Mezcla con el arroz y reparte en 2 táperes.',
    items: [['G001', 360], ['G007', 120], ['G015', 300], ['G017', 160], ['G020', 10]] },
  { id: 'R-salmon-patata', nombre: 'Salmón con patata y brócoli', raciones: 1, descripcion: 'Horno o air fryer.',
    pasos: '1. Patata en rodajas con la mitad del aceite, 200 °C 20 min.\n2. Añade el salmón y el brócoli con el resto del aceite, 12–15 min más.',
    items: [['G003', 150], ['G010', 200], ['G015', 200], ['G020', 7]] },
  { id: 'R-ensalada-atun', nombre: 'Ensalada de atún, garbanzos y feta', raciones: 1, descripcion: 'Sin cocinar, 5 minutos.',
    pasos: '1. Escurre el atún y los garbanzos.\n2. Corta el tomate y mezcla todo con la rúcula.\n3. Termina con el feta y el aceite.',
    items: [['A0003', 120], ['G006', 150], ['G016', 150], ['G019', 40], ['A0004', 30], ['G020', 5]] },
  { id: 'R-pollo-patatas-piquillo', nombre: 'Pollo con patatas al vapor y piquillos', raciones: 1, descripcion: 'Todo listo del súper, 5 minutos.',
    pasos: '1. Calienta la bolsa de patatas en el microondas (mitad de la bolsa).\n2. Sirve con las tiras de pollo y los piquillos.\n3. Aliña las patatas con el aceite.',
    items: [['A0006', 140], ['A0007', 200], ['A0008', 80], ['G020', 7]] },
  { id: 'R-yogur-whey', nombre: 'Bowl de yogur griego con whey y fruta', raciones: 1, descripcion: 'Desayuno o merienda alto en proteína.',
    pasos: '1. Mezcla el whey con el yogur (añade un chorrito de agua si queda espeso).\n2. Corta la fruta por encima.',
    items: [['A0005', 125], ['A0001', 30], ['G022', 100], ['G024', 75]] },
  { id: 'R-avena-proteica', nombre: 'Avena proteica', raciones: 1, descripcion: 'Desayuno pre-entreno.',
    pasos: '1. Cuece la avena con 200 ml de agua 3–4 min (o microondas 2 min).\n2. Fuera del fuego, mezcla el whey.\n3. Plátano en rodajas por encima.',
    items: [['G012', 50], ['A0001', 30], ['G022', 100]] }
];

/** Agrega los alimentos y recetas de este archivo que falten (por id). Nunca borra. */
function syncNutrition() {
  return withLock_(function () {
    var haveF = {}, haveR = {};
    readRows_('foods').forEach(function (f) { haveF[String(f.id)] = true; });
    readRows_('recipes').forEach(function (r) { haveR[String(r.id)] = true; });
    var foods = SEED_FOODS.filter(function (f) { return !haveF[f[0]]; }).map(function (f) {
      return { id: f[0], nombre: f[1], marca: f[2], categoria: f[3], kcal_100g: f[4], proteina_100g: f[5], carbs_100g: f[6],
        grasas_100g: f[7], porcion_g: f[8], fuente: f[9], creado_por: 'seed', activo: true };
    });
    appendRows_('foods', foods);
    var recs = SEED_RECIPES.filter(function (r) { return !haveR[r.id]; });
    appendRows_('recipes', recs.map(function (r) {
      return { id: r.id, nombre: r.nombre, raciones: r.raciones, descripcion: r.descripcion, pasos: r.pasos, creado_por: 'seed', creado: new Date(), activo: true };
    }));
    var items = [];
    recs.forEach(function (r) {
      r.items.forEach(function (it) { items.push({ id: uuid_(), receta_id: r.id, alimento_id: it[0], gramos: it[1], nota: '' }); });
    });
    appendRows_('recipeItems', items);
    return { foods: foods.length, recipes: recs.length };
  });
}

function ensureNutritionSeed_() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('NUTRITION_SEED') === 'v1') return;
  syncNutrition();
  props.setProperty('NUTRITION_SEED', 'v1');
}


// ===== Diet.gs =====
/**
 * DIETA: alimentos, registro de comidas, recetas y resumen diario.
 *
 * Pestañas (ver Config.gs): Alimentos, Comidas, Recetas, Receta_items.
 *  - Alimentos: valores por 100 g. Puedes agregar filas a mano en el Sheet.
 *  - Comidas: cada fila guarda sus kcal y macros ya calculados (una "foto"),
 *    así que cambiar un alimento después no altera días pasados.
 *  - Recetas + Receta_items: para crear una receta desde el Sheet, agrega una
 *    fila en Recetas (id, nombre, raciones, pasos) y una fila por ingrediente en
 *    Receta_items (receta_id, alimento_id, gramos para TODAS las raciones).
 *    También se crean desde la app ("Crear plato" → Guardar como receta).
 */

var MEAL_TYPES = ['Desayuno', 'Almuerzo', 'Merienda', 'Cena', 'Snack'];
var FOOD_CATS = ['proteina', 'carbohidrato', 'vegetal', 'grasa', 'fruta', 'lacteo', 'otro'];

function r1_(v) { return Math.round((Number(v) || 0) * 10) / 10; }

function foodOut_(f) {
  return {
    id: String(f.id), nombre: String(f.nombre), marca: String(f.marca || ''),
    categoria: FOOD_CATS.indexOf(String(f.categoria)) >= 0 ? String(f.categoria) : 'otro',
    kcal: num_(f.kcal_100g) || 0, p: num_(f.proteina_100g) || 0, c: num_(f.carbs_100g) || 0, g: num_(f.grasas_100g) || 0,
    porcion_g: num_(f.porcion_g), fuente: String(f.fuente || '')
  };
}

/** kcal y macros de `gramos` de un alimento (salida de foodOut_). */
function macrosOf_(food, gramos) {
  var k = (Number(gramos) || 0) / 100;
  return { kcal: Math.round(food.kcal * k), p: r1_(food.p * k), c: r1_(food.c * k), g: r1_(food.g * k) };
}

function foodsById_() {
  var by = {};
  dietCatalog_().foods.forEach(function (f) { by[f.id] = f; });
  return by;
}

/** Alimentos (todos, también inactivos, para poder calcular comidas viejas) y recetas, cacheados. */
function dietCatalog_() {
  return cached_('diet', 'v1', function () {
    var foods = readRows_('foods').map(function (f) { var o = foodOut_(f); o.activo = bool_(f.activo); return o; });
    var by = {};
    foods.forEach(function (f) { by[f.id] = f; });
    return { foods: foods, recipes: recipesOut_(by) };
  });
}

/** Comidas de un usuario que caen en [desde, hasta] ('yyyy-MM-dd'); lee solo filas recientes si alcanzan. */
function mealsBetween_(userId, desde, hasta) {
  var match = function (m) { var k = dateKey_(m.fecha); return String(m.user_id) === String(userId) && k >= desde && k <= hasta; };
  var rec = readRecent_('meals', 3000);
  if (!rec.complete && rec.rows.length && dateKey_(rec.rows[0].fecha) > desde) return readRows_('meals').filter(match);
  return rec.rows.filter(match);
}

function recipesOut_(foods) {
  var items = readRows_('recipeItems');
  return readRows_('recipes').filter(function (r) { return bool_(r.activo); }).map(function (r) {
    var raciones = num_(r.raciones) || 1;
    var ing = items.filter(function (i) { return String(i.receta_id) === String(r.id); }).map(function (i) {
      var f = foods[String(i.alimento_id)];
      var g = num_(i.gramos) || 0;
      return { alimento_id: String(i.alimento_id), nombre: f ? f.nombre : '(alimento borrado)', categoria: f ? f.categoria : 'otro',
        gramos: g, nota: String(i.nota || ''), m: f ? macrosOf_(f, g) : { kcal: 0, p: 0, c: 0, g: 0 } };
    });
    var tot = ing.reduce(function (a, x) { return { kcal: a.kcal + x.m.kcal, p: a.p + x.m.p, c: a.c + x.m.c, g: a.g + x.m.g, gramos: a.gramos + x.gramos }; },
      { kcal: 0, p: 0, c: 0, g: 0, gramos: 0 });
    return {
      id: String(r.id), nombre: String(r.nombre), raciones: raciones, descripcion: String(r.descripcion || ''), pasos: String(r.pasos || ''),
      items: ing,
      racion: { kcal: Math.round(tot.kcal / raciones), p: r1_(tot.p / raciones), c: r1_(tot.c / raciones), g: r1_(tot.g / raciones), gramos: Math.round(tot.gramos / raciones) }
    };
  }).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
}

/** Catálogo de dieta: alimentos, recetas y objetivos. Siembra el catálogo inicial la primera vez. */
function apiDietBootstrap(token, fecha) {
  var user = requireUser_(token);
  ensureNutritionSeed_();
  var cat = dietCatalog_();
  var foods = {};
  cat.foods.forEach(function (f) { foods[f.id] = f; });
  var list = cat.foods.filter(function (f) { return f.activo; })
    .sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  // Alimentos que más usas en los últimos 60 días, para tenerlos a mano.
  var count = {}, hoy = dateKey_(new Date());
  mealsBetween_(user.id, dateKey_(new Date(Date.now() - 60 * 86400000)), hoy).forEach(function (m) {
    if (m.alimento_id) count[String(m.alimento_id)] = (count[String(m.alimento_id)] || 0) + 1;
  });
  var frequent = Object.keys(count).filter(function (id) { return foods[id]; })
    .sort(function (a, b) { return count[b] - count[a]; }).slice(0, 8);
  var out = { foods: list, recipes: cat.recipes, frequent: frequent, targets: targetsOf_(user), mealTypes: MEAL_TYPES };
  if (fecha) out.day = dietDay_(user, fecha); // así Dieta abre con una sola llamada
  return out;
}

function mealOut_(m) {
  return {
    id: String(m.id), fecha: dateKey_(m.fecha), tipo: String(m.tipo || 'Snack'), alimento_id: String(m.alimento_id || ''),
    receta_id: String(m.receta_id || ''), descripcion: String(m.descripcion || ''), gramos: num_(m.gramos),
    kcal: num_(m.kcal) || 0, p: num_(m.proteina_g) || 0, c: num_(m.carbs_g) || 0, g: num_(m.grasas_g) || 0
  };
}

function sumMeals_(list) {
  var t = list.reduce(function (a, m) { return { kcal: a.kcal + m.kcal, p: a.p + m.p, c: a.c + m.c, g: a.g + m.g }; }, { kcal: 0, p: 0, c: 0, g: 0 });
  // % de kcal: se calcula con 4/4/9 kcal por gramo sobre la suma de macros.
  var km = t.p * 4 + t.c * 4 + t.g * 9;
  return {
    kcal: Math.round(t.kcal), p: r1_(t.p), c: r1_(t.c), g: r1_(t.g),
    pct_p: km ? Math.round(t.p * 4 / km * 100) : 0, pct_c: km ? Math.round(t.c * 4 / km * 100) : 0, pct_g: km ? Math.round(t.g * 9 / km * 100) : 0
  };
}

/** Comidas de un día (fecha 'yyyy-MM-dd') con totales. */
function apiDietDay(token, fecha) {
  return dietDay_(requireUser_(token), fecha);
}

function dietDay_(user, fecha) {
  var day = dateKey_(fecha) || dateKey_(new Date());
  var list = mealsBetween_(user.id, day, day).map(mealOut_);
  return { fecha: day, meals: list, totals: sumMeals_(list) };
}

/**
 * Registra una o varias líneas de comida. Cada línea:
 *  { id, fecha, tipo, alimento_id, gramos }             → macros calculados del alimento
 *  { id, fecha, tipo, receta_id, raciones }             → macros de la receta × raciones
 *  { id, fecha, tipo, descripcion, kcal, p, c, g }       → manual (comer fuera, etc.)
 * El id lo genera el cliente: un reintento no duplica.
 */
function apiAddMeals(token, lines) {
  var user = requireUser_(token);
  if (!Array.isArray(lines) || !lines.length) return { saved: [] };
  if (lines.length > 20) throw new Error('Demasiadas líneas en un envío.');
  var foods = foodsById_(), recipes = null;
  var rows = lines.map(function (l) {
    if (!l.id || !/^[A-Za-z0-9-]{8,64}$/.test(String(l.id))) throw new Error('Id inválido.');
    var fecha = dateKey_(l.fecha);
    if (!fecha) throw new Error('Fecha inválida.');
    var tipo = MEAL_TYPES.indexOf(l.tipo) >= 0 ? l.tipo : 'Snack';
    var row = { id: String(l.id), user_id: user.id, fecha: fecha, tipo: tipo, alimento_id: '', receta_id: '', origen: 'App', ts: new Date() };
    if (l.alimento_id) {
      var f = foods[String(l.alimento_id)];
      if (!f) throw new Error('Alimento no encontrado.');
      var g = clean_(l.gramos, 1, 3000, 1);
      if (g === '') throw new Error('Indica los gramos.');
      var m = macrosOf_(f, g);
      Object.assign(row, { alimento_id: f.id, descripcion: f.nombre + (f.marca ? ' (' + f.marca + ')' : ''), gramos: g, kcal: m.kcal, proteina_g: m.p, carbs_g: m.c, grasas_g: m.g });
    } else if (l.receta_id) {
      recipes = recipes || dietCatalog_().recipes;
      var r = recipes.filter(function (x) { return x.id === String(l.receta_id); })[0];
      if (!r) throw new Error('Receta no encontrada.');
      var k = clean_(l.raciones || 1, 0.25, 10, 2);
      Object.assign(row, { receta_id: r.id, descripcion: r.nombre + ' (' + String(k).replace('.', ',') + (k === 1 ? ' ración)' : ' raciones)'),
        gramos: Math.round(r.racion.gramos * k), kcal: Math.round(r.racion.kcal * k), proteina_g: r1_(r.racion.p * k), carbs_g: r1_(r.racion.c * k), grasas_g: r1_(r.racion.g * k) });
    } else {
      var d = text_(l.descripcion, 120);
      if (d.length < 2) throw new Error('Escribe qué comiste.');
      Object.assign(row, { descripcion: d, gramos: clean_(l.gramos, 0, 3000, 1), kcal: clean_(l.kcal, 0, 5000, 0),
        proteina_g: clean_(l.p, 0, 500, 1), carbs_g: clean_(l.c, 0, 800, 1), grasas_g: clean_(l.g, 0, 400, 1) });
      if (row.kcal === '') throw new Error('Indica las kcal.');
    }
    return row;
  });
  withLock_(function () {
    var seen = recentIds_('meals', 1000);
    appendRows_('meals', rows.filter(function (r) { return !seen[r.id]; }));
  });
  // Devuelve el día ya actualizado: la app no necesita otra llamada para recargarlo.
  return { saved: rows.map(function (r) { return r.id; }), day: dietDay_(user, rows[0].fecha) };
}

function apiDeleteMeal(token, id) {
  var user = requireUser_(token);
  var m = readRows_('meals').filter(function (x) { return String(x.id) === String(id); })[0];
  if (!m) return { ok: true };
  if (String(m.user_id) !== String(user.id)) throw new Error('No puedes borrar comidas de otro usuario.');
  withLock_(function () { deleteById_('meals', id); });
  return { ok: true, day: dietDay_(user, m.fecha) };
}

/** Totales por día de los últimos `days` días (incluido hoy). */
function apiDietHistory(token, days) {
  var user = requireUser_(token);
  days = Math.max(1, Math.min(120, Number(days) || 14));
  var tz = Session.getScriptTimeZone();
  var keys = [];
  for (var i = days - 1; i >= 0; i--) keys.push(Utilities.formatDate(new Date(Date.now() - i * 86400000), tz, 'yyyy-MM-dd'));
  var by = {};
  keys.forEach(function (k) { by[k] = []; });
  mealsBetween_(user.id, keys[0], keys[keys.length - 1]).forEach(function (m) {
    var k = dateKey_(m.fecha);
    if (by[k]) by[k].push(mealOut_(m));
  });
  return {
    targets: targetsOf_(user),
    days: keys.map(function (k) { var t = sumMeals_(by[k]); t.fecha = k; t.n = by[k].length; return t; })
  };
}

/** Agrega un alimento al catálogo compartido (valores por 100 g). */
function apiAddFood(token, data) {
  var user = requireUser_(token);
  data = data || {};
  var nombre = text_(data.nombre, 80);
  if (nombre.length < 2) throw new Error('Escribe el nombre del alimento.');
  var cat = FOOD_CATS.indexOf(data.categoria) >= 0 ? data.categoria : 'otro';
  var f = {
    nombre: nombre, marca: text_(data.marca, 40), categoria: cat,
    kcal_100g: clean_(data.kcal, 0, 950, 0), proteina_100g: clean_(data.p, 0, 100, 1),
    carbs_100g: clean_(data.c, 0, 100, 1), grasas_100g: clean_(data.g, 0, 100, 1),
    porcion_g: clean_(data.porcion_g, 0, 2000, 0), fuente: text_(data.fuente || 'Etiqueta (app)', 80), creado_por: user.id, activo: true
  };
  if (f.kcal_100g === '' || f.proteina_100g === '' || f.carbs_100g === '' || f.grasas_100g === '') throw new Error('Completa kcal, proteína, carbohidratos y grasas por 100 g.');
  return withLock_(function () {
    var dup = readRows_('foods').filter(function (x) { return norm_(x.nombre) === norm_(nombre) && norm_(x.marca) === norm_(f.marca); })[0];
    if (dup) return { food: foodOut_(dup), existed: true };
    f.id = 'U-' + uuid_().slice(0, 8);
    appendRows_('foods', [f]);
    return { food: foodOut_(f), existed: false };
  });
}

/**
 * Guarda una receta (nueva o editada).
 * data = { id?, nombre, raciones, descripcion, pasos, items: [{alimento_id, gramos}] } — gramos para todas las raciones.
 */
function apiSaveRecipe(token, data) {
  var user = requireUser_(token);
  data = data || {};
  var nombre = text_(data.nombre, 80);
  if (nombre.length < 2) throw new Error('Ponle nombre a la receta.');
  var foods = foodsById_();
  var items = (Array.isArray(data.items) ? data.items : []).slice(0, 25).map(function (it) {
    if (!foods[String(it.alimento_id)]) throw new Error('Alimento no encontrado.');
    var g = clean_(it.gramos, 1, 5000, 1);
    if (g === '') throw new Error('Faltan gramos en un ingrediente.');
    return { alimento_id: String(it.alimento_id), gramos: g, nota: text_(it.nota, 60) };
  });
  if (!items.length) throw new Error('La receta necesita al menos un ingrediente.');
  var raciones = clean_(data.raciones || 1, 1, 20, 0);
  return withLock_(function () {
    var id = data.id ? String(data.id) : '';
    var base = { nombre: nombre, raciones: raciones, descripcion: text_(data.descripcion, 200), pasos: text_(data.pasos, 1500) };
    if (id) {
      var r = readRows_('recipes').filter(function (x) { return String(x.id) === id; })[0];
      if (!r) throw new Error('Receta no encontrada.');
      if (String(r.creado_por) !== String(user.id) && String(r.creado_por) !== 'seed') throw new Error('Solo puedes editar tus recetas.');
      updateById_('recipes', id, base);
      deleteWhere_('recipeItems', function (x) { return String(x.receta_id) === id; });
    } else {
      id = 'R-' + uuid_().slice(0, 8);
      appendRows_('recipes', [Object.assign({ id: id, creado_por: user.id, creado: new Date(), activo: true }, base)]);
    }
    appendRows_('recipeItems', items.map(function (it) { return Object.assign({ id: uuid_(), receta_id: id }, it); }));
    bumpCache_('diet');
    return { id: id, recipes: recipesOut_(foods) };
  });
}


// ===== Body.gs =====
/**
 * PESO Y COMPOSICIÓN CORPORAL (pestaña Balanza).
 *
 * Se carga a mano desde la app (Progreso → Cuerpo → Registrar) o en el Sheet.
 * La báscula Renpho no tiene una API pública que Apps Script pueda leer: sus
 * datos viven en la app del móvil (y en Apple Health / Health Connect, que
 * guardan los datos en el teléfono). Ver README, "Peso y báscula".
 */

var BODY_FIELDS = {
  peso_kg: [20, 400, 2], imc: [10, 80, 1], grasa_pct: [2, 75, 1], masa_libre_grasa_kg: [10, 200, 1],
  grasa_subcutanea_pct: [1, 70, 1], grasa_visceral: [1, 60, 0], agua_pct: [20, 80, 1],
  musculo_esqueletico_pct: [10, 70, 1], masa_muscular_kg: [10, 150, 1], masa_osea_kg: [0.5, 10, 2],
  proteina_pct: [5, 30, 1], tmb_kcal: [600, 5000, 0], edad_metabolica: [10, 100, 0]
};

function bodyOut_(r) {
  // La fecha puede venir como Date (celda de fecha) o como texto escrito a mano ("2026-12-04 07:52").
  var d = Object.prototype.toString.call(r.fecha) === '[object Date]' ? r.fecha : new Date(String(r.fecha).replace(' ', 'T'));
  var o = { id: String(r.id || ''), fecha: isNaN(d.getTime()) ? '' : d.toISOString(), dia: dateKey_(r.fecha), fuente: String(r.fuente || ''), notas: String(r.notas || '') };
  Object.keys(BODY_FIELDS).forEach(function (k) { o[k] = num_(r[k]); });
  return o;
}

/** Todas las mediciones del usuario, de la más antigua a la más reciente. */
function apiBody(token) {
  var user = requireUser_(token);
  var list = readRows_('body').filter(function (r) { return String(r.user_id) === String(user.id) && r.fecha; })
    .map(bodyOut_).filter(function (x) { return x.fecha; }).sort(function (a, b) { return new Date(a.fecha) - new Date(b.fecha); });
  return { items: list, targets: targetsOf_(user) };
}

/** Registra una medición. data = { fecha?, peso_kg, grasa_pct?, ... } */
function apiAddBody(token, data) {
  var user = requireUser_(token);
  data = data || {};
  var row = { id: uuid_(), user_id: user.id, fecha: data.fecha ? new Date(data.fecha) : new Date(), fuente: text_(data.fuente || 'Manual (app)', 40), notas: text_(data.notas, 120) };
  if (isNaN(row.fecha.getTime())) throw new Error('Fecha inválida.');
  Object.keys(BODY_FIELDS).forEach(function (k) {
    var f = BODY_FIELDS[k];
    row[k] = clean_(data[k], f[0], f[1], f[2]);
  });
  if (row.peso_kg === '') throw new Error('Indica el peso.');
  withLock_(function () { appendRows_('body', [row]); });
  return apiBody(token);
}

function apiDeleteBody(token, id) {
  var user = requireUser_(token);
  var r = readRows_('body').filter(function (x) { return String(x.id) === String(id); })[0];
  if (r && String(r.user_id) !== String(user.id)) throw new Error('No puedes borrar mediciones de otro usuario.');
  if (r) withLock_(function () { deleteById_('body', id); });
  return apiBody(token);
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


// ===== Code.gs =====
/** Punto de entrada de la web app. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('PulseFlow')
    .setFaviconUrl('https://raw.githubusercontent.com/diegoagor/PulseFlow/main/docs/favicon.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Incluye otro archivo HTML dentro de la plantilla. */
function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
