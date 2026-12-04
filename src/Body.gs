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
