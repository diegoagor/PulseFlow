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
