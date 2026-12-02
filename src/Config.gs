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
