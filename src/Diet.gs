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
