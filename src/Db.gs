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
