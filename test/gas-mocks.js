/*
 * Simulación mínima de los servicios de Google Apps Script para pruebas locales.
 * Funciona en Node (vm) y en el navegador (Playwright). Solo para tests:
 * el hash y la firma HMAC son FALSOS (no criptográficos).
 */
(function (g) {
  'use strict';

  function Range(sheet, r, c, nr, nc) { this.s = sheet; this.r = r; this.c = c; this.nr = nr || 1; this.nc = nc || 1; }
  Range.prototype.getValues = function () {
    var out = [];
    for (var i = 0; i < this.nr; i++) {
      var row = [];
      for (var j = 0; j < this.nc; j++) {
        var line = this.s.data[this.r - 1 + i] || [];
        var v = line[this.c - 1 + j];
        row.push(v === undefined ? '' : v);
      }
      out.push(row);
    }
    return out;
  };
  Range.prototype.setValues = function (vals) {
    for (var i = 0; i < vals.length; i++) {
      var ri = this.r - 1 + i;
      while (this.s.data.length <= ri) this.s.data.push([]);
      for (var j = 0; j < vals[i].length; j++) this.s.data[ri][this.c - 1 + j] = vals[i][j];
    }
    return this;
  };
  Range.prototype.setValue = function (v) { return this.setValues([[v]]); };
  Range.prototype.setFontWeight = function () { return this; };

  function Sheet(name) { this.name = name; this.data = []; }
  Sheet.prototype.getName = function () { return this.name; };
  Sheet.prototype.getLastRow = function () {
    for (var i = this.data.length - 1; i >= 0; i--) if ((this.data[i] || []).some(function (v) { return v !== '' && v !== undefined; })) return i + 1;
    return 0;
  };
  Sheet.prototype.getLastColumn = function () {
    var m = 0;
    this.data.forEach(function (row) { for (var j = row.length - 1; j >= 0; j--) if (row[j] !== '' && row[j] !== undefined) { m = Math.max(m, j + 1); break; } });
    return m;
  };
  Sheet.prototype.getRange = function (r, c, nr, nc) { return new Range(this, r, c, nr, nc); };
  Sheet.prototype.deleteRow = function (r) { this.data.splice(r - 1, 1); };
  Sheet.prototype.setFrozenRows = function () {};

  function Spreadsheet() { this.sheets = [new Sheet('Hoja 1')]; }
  Spreadsheet.prototype.getId = function () { return 'mock-sheet'; };
  Spreadsheet.prototype.getSheetByName = function (n) { return this.sheets.filter(function (s) { return s.name === n; })[0] || null; };
  Spreadsheet.prototype.insertSheet = function (n) { var s = new Sheet(n); this.sheets.push(s); return s; };
  Spreadsheet.prototype.getSheets = function () { return this.sheets.slice(); };
  Spreadsheet.prototype.deleteSheet = function (s) { this.sheets = this.sheets.filter(function (x) { return x !== s; }); };

  var SS = new Spreadsheet();
  g.__SS = SS;
  g.SpreadsheetApp = { getActiveSpreadsheet: function () { return SS; }, openById: function () { return SS; }, flush: function () {} };

  var props = {};
  g.__props = props;
  g.PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; },
        setProperty: function (k, v) { props[k] = String(v); }
      };
    }
  };

  var cache = {};
  g.__cache = cache;
  g.CacheService = {
    getScriptCache: function () {
      return {
        get: function (k) { return Object.prototype.hasOwnProperty.call(cache, k) ? cache[k] : null; },
        put: function (k, v) { cache[k] = String(v); },
        remove: function (k) { delete cache[k]; },
        removeAll: function (ks) { ks.forEach(function (k) { delete cache[k]; }); }
      };
    }
  };

  g.__lockHeld = 0;
  g.LockService = {
    getScriptLock: function () {
      return {
        tryLock: function () { g.__lockHeld++; return true; },
        waitLock: function () { g.__lockHeld++; },
        releaseLock: function () { g.__lockHeld--; }
      };
    }
  };

  function utf8ToBytes(s) { return Array.from(new TextEncoder().encode(s)); }
  function bytesToB64(bytes) {
    var bin = ''; bytes.forEach(function (b) { bin += String.fromCharCode(b & 255); });
    return btoa(bin);
  }
  function fakeHash(s) {
    var h1 = 0x811c9dc5, h2 = 0x1234567;
    for (var i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = Math.imul(h2 + s.charCodeAt(i), 2654435761); }
    var out = [];
    for (var k = 0; k < 16; k++) out.push(((k % 2 ? h1 : h2) >>> ((k % 4) * 8)) & 255);
    return out;
  }
  var uid = 0;
  g.Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
    getUuid: function () {
      uid++;
      return 'aaaaaaaa-bbbb-4ccc-8ddd-' + String(uid).padStart(12, '0');
    },
    computeDigest: function (alg, s) { return fakeHash(String(s)); },
    computeHmacSha256Signature: function (v, key) { return fakeHash(key + '|' + v); },
    base64Encode: function (b) { return bytesToB64(typeof b === 'string' ? utf8ToBytes(b) : b); },
    base64EncodeWebSafe: function (b) { return this.base64Encode(b).replace(/\+/g, '-').replace(/\//g, '_'); },
    base64DecodeWebSafe: function (s) {
      var bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
      var out = []; for (var i = 0; i < bin.length; i++) out.push(bin.charCodeAt(i)); return out;
    },
    newBlob: function (bytes) { return { getDataAsString: function () { return new TextDecoder().decode(new Uint8Array(bytes)); } }; },
    formatDate: function (d, tz, fmt) {
      d = new Date(d);
      if (fmt === 'u') return String(d.getUTCDay() || 7);
      if (fmt === 'HH:mm') return d.toISOString().slice(11, 16);
      return d.toISOString().slice(0, 10);
    }
  };
  g.Session = { getScriptTimeZone: function () { return 'Europe/Madrid'; } };
  g.Logger = { log: function () {} };

  // Activadores (ScriptApp): solo guarda los creados.
  g.__triggers = [];
  g.ScriptApp = {
    getProjectTriggers: function () {
      return g.__triggers.map(function (t) { return { getHandlerFunction: function () { return t.fn; } }; });
    },
    newTrigger: function (fn) {
      var t = { fn: fn };
      var b = { timeBased: function () { return b; }, everyDays: function (n) { t.days = n; return b; },
        atHour: function (h) { t.hour = h; return b; }, create: function () { g.__triggers.push(t); return t; } };
      return b;
    }
  };

  // API de Claude simulada: guarda la última petición y devuelve una respuesta fija.
  g.__claudeRequests = [];
  g.UrlFetchApp = {
    fetch: function (url, opts) {
      var body = JSON.parse(opts.payload);
      g.__claudeRequests.push({ url: url, headers: opts.headers, body: body });
      var isReview = body.output_config.format.schema.properties.resumen;
      var payload = isReview
        ? { resumen: 'Entrenaste 2 días.', bien: ['Constancia'], mejorar: ['Más pierna'], proxima_semana: 'Añade una sesión de pierna.' }
        : { peso_kg: 52.5, reps: 8, rir: 2, distancia_km: null, tiempo_s: null, series_restantes: 2, nota: 'Sube 2,5 kg.', motivo: 'Hiciste 8 reps con RIR 2.' };
      var resp = {
        model: body.model, stop_reason: 'end_turn',
        content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify(payload) }],
        usage: { input_tokens: 300, output_tokens: 60, cache_read_input_tokens: 0 }
      };
      return { getResponseCode: function () { return 200; }, getContentText: function () { return JSON.stringify(resp); } };
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
