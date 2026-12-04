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
