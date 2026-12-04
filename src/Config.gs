/**
 * Configuración general: pestañas del Sheet y valores por defecto.
 *
 * Las pestañas se leen por NOMBRE DE COLUMNA (fila 1), así que puedes
 * reordenar columnas o agregar columnas nuevas en el Sheet sin romper nada.
 * No cambies los nombres de las columnas listadas aquí.
 */
/** Cambia en cada versión publicada: invalida la caché del servidor de la versión anterior. */
var CODE_VERSION = '2026-12-05a';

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
