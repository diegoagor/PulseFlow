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
