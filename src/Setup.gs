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
