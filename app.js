'use strict';
/* PulseFlow · comidas y macros, peso e InBody, y entreno. Datos en Supabase (cada usuario ve solo lo suyo). */
const $ = id => document.getElementById(id);
const C = window.PF_CONFIG || {};
let sb = null, recovering = false;
const S = { user: null, prof: null, foods: [], dishes: [], meals: [], mealsFrom: null, weights: [], inbody: [], routines: [], workouts: [], sets: [],
  ptab: 'cuerpo', plan: [], planOk: true, ctab: 'plan', pday: null, shopN: 3, urls: {}, view: 'hoy', day: null, draft: null, back: 'hoy', foto: null, filt: 'frec', q: '', momento: null, cur: null, rEdit: null };

/* ---------- utilidades ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NF = {};
const fmt = (n, d = 0) => { const k = d; NF[k] = NF[k] || new Intl.NumberFormat('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }); return NF[k].format(Number(n) || 0); };
const f1 = n => fmt(n, Math.abs(n % 1) > 0.04 ? 1 : 0);
const r0 = n => Math.round(Number(n) || 0);
const iso = d => d.toLocaleDateString('sv-SE');
const todayS = () => iso(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const dOf = s => new Date(s + 'T12:00:00');
const DIA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DL = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dayLbl = s => { const d = dOf(s); return `${DIA[d.getDay()]} ${d.getDate()}`; };
const dateLbl = s => { const d = dOf(s); return `${d.getDate()} ${MES[d.getMonth()]}`; };
const hhmm = t => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const monday = s => { const d = dOf(s); const k = (d.getDay() + 6) % 7; return addDays(s, -k); };
const LB = 2.20462;
const MOM = [['desayuno', 'Desayuno'], ['almuerzo', 'Almuerzo'], ['merienda', 'Merienda'], ['cena', 'Cena'], ['snack', 'Snack']];
const momL = k => (MOM.find(m => m[0] === k) || [k, k])[1];
const defMom = () => { const h = new Date().getHours() + new Date().getMinutes() / 60; return h < 11 ? 'desayuno' : h < 16.5 ? 'almuerzo' : h < 19.5 ? 'merienda' : 'cena'; };

function toast(msg, err, action) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : '');
  t.innerHTML = `<span>${esc(msg)}</span>`;
  if (action) { const b = document.createElement('button'); b.className = 'btn ghost'; b.textContent = action[0]; b.onclick = () => { t.remove(); action[1](); }; t.appendChild(b); }
  document.body.appendChild(t); setTimeout(() => t.remove(), action ? 5000 : 3200);
}
function show(id) { ['s-load', 's-auth', 's-reset', 's-setup', 's-app'].forEach(s => $(s).classList.toggle('hide', s !== id)); }
function sheet(html, onMount) {
  closeSheet();
  const w = document.createElement('div'); w.className = 'sheet'; w.id = 'sheet';
  w.innerHTML = `<div role="dialog">${html}</div>`;
  w.addEventListener('click', e => { if (e.target === w) closeSheet(); });
  document.body.appendChild(w); onMount && onMount(w);
  return w;
}
const closeSheet = () => { const s = $('sheet'); s && s.remove(); };
async function dbErr(error, fallback) { if (!error) return false; console.error(error); toast((fallback || 'No se pudo guardar') + (error.message ? ': ' + error.message : ''), true); return true; }

/* ---------- nutrición ---------- */
const itemM = it => { const k = (Number(it.gr) || 0) / 100; return { kcal: k * (it.kcal || 0), p: k * (it.p || 0), c: k * (it.c || 0), g: k * (it.g || 0), gr: Number(it.gr) || 0 }; };
function tot(items, porcion = 1) {
  const t = { kcal: 0, p: 0, c: 0, g: 0, gr: 0 };
  (items || []).forEach(it => { const m = itemM(it); for (const k in t) t[k] += m[k]; });
  for (const k in t) t[k] *= porcion;
  return t;
}
const mealT = m => tot(m.items, Number(m.porcion) || 1);
const macs = t => `<span class="cp">P ${r0(t.p)}</span> · <span class="cc">C ${r0(t.c)}</span> · <span class="cg">G ${r0(t.g)}</span>`;
function goals() {
  const p = S.prof || {}; const kcal = p.kcal || 1600;
  return { kcal, p: p.prot || Math.round(kcal * (p.pct_p ?? 40) / 400), c: Math.round(kcal * (p.pct_c ?? 40) / 400), g: Math.round(kcal * (p.pct_g ?? 20) / 900) };
}
const dayMeals = s => S.meals.filter(m => m.fecha === s).sort((a, b) => MOM.findIndex(x => x[0] === a.momento) - MOM.findIndex(x => x[0] === b.momento) || (a.created_at < b.created_at ? -1 : 1));
const dayTot = s => { const t = { kcal: 0, p: 0, c: 0, g: 0 }; dayMeals(s).forEach(m => { const x = mealT(m); for (const k in t) t[k] += x[k]; }); return t; };
const foodItem = (f, gr) => ({ nombre: f.nombre, marca: f.marca || '', food_id: f.id, gr: gr ?? (Number(f.porcion) || 100), kcal: +f.kcal, p: +f.p, c: +f.c, g: +f.g });
const clean1 = it => ({ nombre: it.nombre, marca: it.marca || '', food_id: it.food_id || null, gr: r0(it.gr), kcal: +it.kcal || 0, p: +it.p || 0, c: +it.c || 0, g: +it.g || 0 });
const cleanItems = items => items.map(it => { const o = clean1(it); if (it.alts && it.alts.length) o.alts = it.alts.map(clean1); return o; });
/* ---------- plan semanal, variantes y alternativas ---------- */
const DOW = [1, 2, 3, 4, 5, 6, 0]; // lunes primero
const DIAL = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const dishOf = id => S.dishes.find(d => d.id === id);
const momIdx = k => MOM.findIndex(m => m[0] === k);
const planOf = dow => S.plan.filter(p => p.dia === dow && dishOf(p.dish_id)).sort((a, b) => momIdx(a.momento) - momIdx(b.momento) || a.orden - b.orden || (a.created_at < b.created_at ? -1 : 1));
const planT = p => tot(dishOf(p.dish_id)?.items || [], Number(p.porcion) || 1);
const variantsOf = d => d && d.grupo ? S.dishes.filter(x => x.grupo === d.grupo).sort((a, b) => a.created_at < b.created_at ? -1 : 1) : (d ? [d] : []);
const sameGroup = (a, b) => a && b && (a === b || (dishOf(a)?.grupo && dishOf(a)?.grupo === dishOf(b)?.grupo));
const sgn = (v, d = 0) => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v), d);
const deltaTxt = (a, b) => `${sgn(a.kcal - b.kcal)} kcal · <span class="cp">P ${sgn(a.p - b.p)}</span> · <span class="cc">C ${sgn(a.c - b.c)}</span> · <span class="cg">G ${sgn(a.g - b.g)}</span>`;
const PORC = [0.5, 0.75, 1, 1.25, 1.5, 2];
const porcL = v => ({ 0.5: '½', 0.75: '¾', 1: '1', 1.25: '1¼', 1.5: '1½', 2: '2' }[v] || fmt(v, 2));
const ico = { cam: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  swap: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
  trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>' };
/* ---------- no me gusta, momento de cada plato ---------- */
const dislikes = () => Array.isArray(S.prof?.no_gusta) ? S.prof.no_gusta : [];
const dislikeIn = d => { const ts = dislikes().map(norm).filter(Boolean); if (!ts.length || !d) return null; for (const it of d.items) { const n = norm(it.nombre); const t = ts.find(x => n.includes(x)); if (t) return dislikes()[ts.indexOf(t)]; } return null; };
const baseName = n => { let s = String(n || '').toLowerCase(); for (const c of [',', ' a la ', ' al ', ' cocid', ' asad', ' hervid', ' frit', ' saltead', ' en ', ' con ', ' (']) { const i = s.indexOf(c); if (i > 2) s = s.slice(0, i); } return s.trim(); };
function momHist() {
  const h = {}; S.meals.forEach(m => { if (!m.dish_id) return; const d = dishOf(m.dish_id); const k = d?.grupo || m.dish_id; (h[k] = h[k] || {})[m.momento] = (h[k][m.momento] || 0) + 1; }); return h;
}
/* ¿El plato va en ese momento? Por su momento guardado, o porque ya lo comiste en ese momento. */
function fitsMom(d, k, H) {
  if (d.momento) return d.momento === k;
  const h = H[d.grupo || d.id]; if (h) { const best = Object.entries(h).sort((a, b) => b[1] - a[1])[0][0]; return h[k] > 0 && (best === k || h[k] >= 2); }
  const kc = tot(d.items).kcal; return (k === 'almuerzo' || k === 'cena') ? kc >= 350 : (k === 'desayuno' || k === 'merienda') ? kc < 450 && !/pollo|salm|ternera|cerdo|arroz|pasta|merluza|pescado/.test(norm(d.nombre)) : false;
}
/* ---------- hábitos: dónde comés ---------- */
const PLACES = [['casa', 'Casa'], ['trabajo', 'Trabajo'], ['fuera', 'Fuera']];
const placeOf = (dow, k) => (S.prof?.habitos?.[dow]?.[k]) || 'casa';
const reserveOf = (dow, pl) => { const G = goals(), r = { kcal: 0, p: 0, n: 0 }; MAIN4.forEach(k => { if (placeOf(dow, k) !== 'casa' && !pl.some(p => p.momento === k)) { r.kcal += G.kcal * SHARE[k]; r.p += G.p * SHARE[k]; r.n++; } }); return r; };
const placeL = v => (PLACES.find(x => x[0] === v) || PLACES[0])[1];
const MAIN4 = ['desayuno', 'almuerzo', 'merienda', 'cena'];
/* Lo que conviene comprar en una comida fuera de casa: su parte de las kcal y la proteína del día. */
function buyHint(k, d) {
  const G = goals(), sh = (SHARE[k] || 0.1);
  let kc = G.kcal * sh, p = G.p * sh;
  if (d) { const t = dayTot(d), ms = dayMeals(d), rest = MAIN4.filter(m => momIdx(m) >= momIdx(k) && !ms.some(z => z.momento === m)); const tot_ = rest.reduce((a, m) => a + SHARE[m], 0) || sh; kc = Math.max(0, (G.kcal - t.kcal) * sh / tot_); p = Math.max(0, (G.p - t.p) * sh / tot_); }
  const ex = k === 'almuerzo' || k === 'cena' ? 'ensalada o bowl con pollo, atún o huevo; wrap de pavo; menú con plancha y verdura' : 'yogur proteico, fruta, sándwich de pavo o un batido';
  return `buscá ~${fmt(Math.round(kc / 10) * 10)} kcal con ${r0(p)} g de proteína o más (ej. ${ex}).`;
}
/* ---------- objetivos calculados ---------- */
const ACT = [['sedentaria', 'Sedentaria', 'oficina y casi sin moverte', 1.2], ['ligera', 'Ligera', 'entrenás 1–3 días', 1.375], ['moderada', 'Moderada', 'entrenás 3–5 días', 1.55], ['alta', 'Alta', '6–7 días o trabajo físico', 1.725]];
const OBJ = [['perder', 'Perder grasa'], ['mantener', 'Mantener'], ['ganar', 'Ganar músculo']];
function calcGoals(pf = S.prof || {}) {
  const ib = S.inbody.slice().sort((a, b) => a.fecha < b.fecha ? 1 : -1)[0];
  const w = latestW()?.kg ?? ib?.peso ?? null; if (!w && !ib) return null;
  const peso = +(w || ib.peso);
  const grasa = ib?.grasa_pct != null ? +ib.grasa_pct : ib?.masa_grasa != null && ib?.peso ? ib.masa_grasa / ib.peso * 100 : null;
  const magra = grasa != null ? peso * (1 - grasa / 100) : null;
  const bmrSrc = ib?.basal ? 'InBody' : magra ? 'fórmula Katch-McArdle con tu masa magra' : 'fórmula Mifflin (sin InBody)';
  const bmr = ib?.basal ? +ib.basal : magra ? 370 + 21.6 * magra : 10 * peso + 6.25 * (pf.altura || 175) - 5 * 35 + 5;
  const f = (ACT.find(a => a[0] === (pf.actividad || 'ligera')) || ACT[1])[3];
  const T = trend(21), medido = T?.tdee && T.kdays >= 10 ? T.tdee : null;
  const gasto = medido || bmr * f;
  const obj = pf.objetivo || 'perder', def = (pf.deficit ?? 20) / 100;
  let kcal = obj === 'perder' ? gasto * (1 - def) : obj === 'ganar' ? gasto * 1.1 : gasto;
  kcal = Math.round(kcal / 10) * 10;
  const pbase = magra || (pf.peso_obj ? +pf.peso_obj : peso * 0.8);
  const prot = Math.round((magra ? (obj === 'perder' ? 2.3 : 2.0) * magra : 1.8 * pbase) / 5) * 5;
  const gr = Math.round(Math.max(kcal * 0.25 / 9, 0.6 * pbase) / 5) * 5;
  const carb = Math.max(0, Math.round((kcal - prot * 4 - gr * 9) / 4 / 5) * 5);
  return { ib, peso, grasa, magra, bmr: Math.round(bmr), bmrSrc, f, medido: medido ? Math.round(medido) : null, gasto: Math.round(gasto), kcal, prot, gr, carb, bajoBasal: kcal < bmr, obj };
}
/* Texto de la sugerencia: qué aporta el plato frente a lo que falta del día, con reglas simples. */
function explain(items, porcion, k, d) {
  const G = goals(), t = dayTot(d), x = tot(items, porcion), left = G.kcal - t.kcal, pl = G.p - t.p;
  const ms = dayMeals(d);
  const rest = MOM.slice(0, 4).filter(([m]) => momIdx(m) > momIdx(k) && !ms.some(z => z.momento === m)).length;
  const after = left - x.kcal, pd = x.kcal ? x.p * 4 / x.kcal : 0, gd = x.kcal ? x.g * 9 / x.kcal : 0;
  const s1 = pl > 5 ? `Cubre ${Math.min(100, r0(x.p / pl * 100))} % de la proteína que te falta (${r0(pl)} g)` : 'La proteína del día ya está cubierta';
  const s2 = after >= 0 ? `después te quedan ${fmt(after)} kcal${rest ? ` para ${rest} ${rest === 1 ? 'comida' : 'comidas'} más` : ''}` : `te pasás ${fmt(-after)} kcal: con ½ porción serían ${fmt(x.kcal / 2)}`;
  const tip = gd > 0.42 ? `Alto en grasa (${r0(gd * 100)} % de sus kcal).` : (pd < 0.2 && pl > 50) ? 'Poca proteína para lo que falta: sumale pollo, atún, claras o yogur proteico.' : pd >= 0.33 ? 'Buena relación proteína/kcal.' : (rest && after > 0 && after / (rest + 0) < 250) ? 'Lo que queda es justo: elegí algo liviano después.' : '';
  return `${s1}; ${s2}.${tip ? ' ' + tip : ''}`;
}
/* Tendencia del peso: pendiente (kg/semana) por mínimos cuadrados sobre la media diaria de los últimos N días. */
function trend(days = 21) {
  const since = new Date(Date.now() - days * 864e5).toISOString(), by = {};
  S.weights.filter(w => w.ts >= since).forEach(w => { const k = iso(new Date(w.ts)); (by[k] = by[k] || []).push(+w.kg); });
  const pts = Object.entries(by).map(([k, v]) => [dOf(k).getTime() / 864e5, v.reduce((a, b) => a + b, 0) / v.length]).sort((a, b) => a[0] - b[0]);
  if (pts.length < 3 || pts[pts.length - 1][0] - pts[0][0] < 6) return null;
  const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  const now = pts[n - 1][0], cur = my + b * (now - mx);
  const ds = [...new Set(S.meals.filter(m => m.fecha >= iso(new Date(Date.now() - days * 864e5)) && m.fecha < todayS()).map(m => m.fecha))];
  const kc = ds.length ? ds.reduce((a, x) => a + dayTot(x).kcal, 0) / ds.length : null;
  return { wk: b * 7, cur, n: pts.length, span: Math.round(now - pts[0][0]), kc, kdays: ds.length, tdee: kc != null && ds.length >= 10 ? kc - b * 7700 : null };
}

/* ---------- fotos de comidas (Supabase Storage, bucket privado "fotos") ---------- */
const fotoOf = m => m.foto || (m.dish_id && S.dishes.find(d => d.id === m.dish_id)?.foto) || null;
const thumb = (path, size = 40) => path ? `<span class="thumb" role="button" aria-label="Ver foto" data-a="viewFoto" data-p="${esc(path)}" style="width:${size}px;height:${size}px">${S.urls[path] ? `<img src="${S.urls[path]}" alt="" loading="lazy">` : ''}</span>` : '';
async function loadUrls(paths) {
  const need = [...new Set(paths.filter(p => p && !S.urls[p]))]; if (!need.length) return;
  const { data, error } = await sb.storage.from('fotos').createSignedUrls(need, 7 * 86400);
  if (error) { console.error(error); return; }
  (data || []).forEach(d => { if (d.signedUrl) S.urls[d.path] = d.signedUrl; });
  if (S.prof) render();
}
async function uploadFoto(dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  const path = `${S.user.id}/${uuid()}.jpg`;
  const { error } = await sb.storage.from('fotos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) { toast('No se pudo subir la foto' + (/bucket/i.test(error.message) ? ': falta ejecutar supabase/migrations/002_fotos.sql' : ': ' + error.message), true); return null; }
  S.urls[path] = dataUrl; return path;
}
/* Sube la foto pendiente del borrador (si hay) y deja su ruta en dr.foto. */
async function flushDraftFoto(dr) {
  if (dr.fotoData) { const p = await uploadFoto(dr.fotoData); if (!p) return false; dr.foto = p; delete dr.fotoData; }
  return true;
}
function draftFotoHtml(dr) {
  const dish = dr.dish_id && S.dishes.find(d => d.id === dr.dish_id);
  const own = dr.fotoData || (dr.foto && S.urls[dr.foto]);
  const inh = !own && !dr.fotoData && !dr.foto && dish?.foto && dr.kind !== 'dish' ? S.urls[dish.foto] : null;
  const src = own || inh;
  return `<div class="phbox">${src ? `<img src="${src}" alt="Foto de la comida" data-a="viewSrc">` : `<button class="phadd" data-a="drFoto">📷<span>Agregar foto</span></button>`}
    ${src ? `<div class="phbar">${inh ? '<span class="xs mu">foto del plato</span>' : ''}<button class="btn alt sm" data-a="drFoto">${inh ? 'Foto propia' : 'Cambiar'}</button>${own ? '<button class="btn alt sm" data-a="drFotoRm">Quitar</button>' : ''}</div>` : ''}</div>`;
}

function searchFoods(q, n = 30) {
  const ts = norm(q).split(/\s+/).filter(Boolean); if (!ts.length) return [];
  return S.foods.filter(f => { const h = norm(f.nombre + ' ' + f.marca); return ts.every(t => h.includes(t)); })
    .sort((a, b) => (b.user_id ? 1 : 0) - (a.user_id ? 1 : 0) || a.nombre.length - b.nombre.length).slice(0, n);
}

/* ---------- peso y entreno ---------- */
const lb = () => (S.prof?.unidad || 'kg') === 'lb';
const toU = kg => lb() ? Math.round(kg * LB) : Math.round(kg * 10) / 10;
const fromU = v => lb() ? v / LB : v;
const uL = () => lb() ? 'lb' : 'kg';
const wTxt = kg => lb() ? `<b>${fmt(toU(kg))} lb</b> (${r0(kg)} kg)` : `<b>${f1(kg)} kg</b>`;
const stepU = () => lb() ? 5 : 2.5;
const wsorted = () => S.weights.slice().sort((a, b) => a.ts < b.ts ? -1 : 1);
const latestW = () => { const w = wsorted(); return w[w.length - 1]; };
function lastSessionSets(ej, exceptWid) {
  const wid = S.sets.filter(s => s.ej === ej && s.workout_id !== exceptWid).sort((a, b) => a.ts < b.ts ? 1 : -1)[0]?.workout_id;
  return wid ? S.sets.filter(s => s.workout_id === wid && s.ej === ej).sort((a, b) => a.n - b.n) : [];
}
function todayRoutine() {
  if (!S.routines.length) return null;
  const dow = new Date().getDay();
  const fixed = S.routines.find(r => r.dia === dow); if (fixed) return fixed;
  const last = S.workouts.filter(w => w.routine_id).sort((a, b) => a.inicio < b.inicio ? 1 : -1)[0];
  const rs = S.routines.filter(r => r.dia == null).sort((a, b) => a.orden - b.orden);
  if (!rs.length) return null;
  if (!last) return rs[0];
  const lr = S.routines.find(r => r.id === last.routine_id);
  const i = lr ? rs.findIndex(r => r.orden > lr.orden) : 0;
  return rs[i >= 0 ? i : 0];
}

/* ---------- gráficos ---------- */
function lineSvg(vals, w, h, o = {}) {
  if (vals.length < 2) return `<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}"></svg>`;
  const mn = Math.min(...vals) - (o.pad ?? 0.3), mx = Math.max(...vals) + (o.pad ?? 0.3);
  const pts = vals.map((v, i) => [i / (vals.length - 1) * (w - 4) + 2, h - 4 - (v - mn) / (mx - mn || 1) * (h - 8)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  return `<svg width="100%" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="#5AA9FF" stroke-width="${o.sw || 2}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function ring(left, goal) {
  const r = 38, c = 2 * Math.PI * r, used = Math.min(1, Math.max(0, (goal - left) / goal));
  const over = left < 0;
  return `<svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true"><circle cx="48" cy="48" r="${r}" fill="none" stroke="#1E2531" stroke-width="9"/><circle cx="48" cy="48" r="${r}" fill="none" stroke="${over ? '#F0726B' : '#5AA9FF'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(c * used).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 48 48)"/><text x="48" y="50" text-anchor="middle" fill="#E7EBF2" font-size="21" font-weight="700" font-family="Inter,system-ui,sans-serif">${fmt(Math.abs(left))}</text><text x="48" y="65" text-anchor="middle" fill="#8B95A7" font-size="9.5" font-family="Inter,system-ui,sans-serif">${over ? 'kcal de más' : 'kcal quedan'}</text></svg>`;
}
const mbar = (l, v, g, col) => `<div><div class="row" style="justify-content:space-between;font-size:11.5px"><span class="i2">${l}</span><span><b>${r0(v)}</b><span class="mu"> / ${g} g</span></span></div><div class="bar"><i style="width:${Math.min(100, v / g * 100).toFixed(0)}%;background:${col}"></i></div></div>`;

/* ---------- cabecera y navegación ---------- */
const avatar = () => `<button class="av" data-a="perfil" aria-label="Perfil y objetivos" title="Perfil y objetivos">${esc((S.prof?.nombre || S.user?.email || '?')[0].toUpperCase())}</button>`;
function head(title, sub, right = '', back = null) {
  $('h-left').innerHTML = (back ? `<button class="back" data-a="go" data-v="${back}" aria-label="Volver">‹</button>` : avatar()) + `<div style="min-width:0"><h1>${esc(title)}</h1><div class="sub">${sub}</div></div>`;
  $('h-right').innerHTML = right;
}
const TABOF = { hoy: 'hoy', comidas: 'comidas', editor: 'comidas', foto: 'foto', cuerpo: 'perfil', entreno: 'entreno', rutinas: 'entreno', perfil: 'perfil' };
function go(v) { closeSheet(); S.view = v; render(); window.scrollTo(0, 0); }
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === TABOF[S.view]));
  if (S.view === 'cuerpo') { S.view = 'perfil'; S.ptab = 'cuerpo'; }
  const fn = { hoy: vHoy, comidas: vComidas, editor: vEditor, foto: vFoto, cuerpo: vCuerpo, entreno: vEntreno, rutinas: vRutinas, perfil: vPerfil }[S.view] || vHoy;
  $('view').innerHTML = fn();
  tick();
}

/* ---------- HOY ---------- */
function mealRow(m) {
  const x = mealT(m);
  return `<div class="li mr">${thumb(fotoOf(m), 34)}<button class="sp tap" data-a="editMeal" data-id="${m.id}"><div class="nm">${esc(m.nombre || m.items.map(i => i.nombre).join(', '))}${m.porcion != 1 ? ' <span class="mu">×' + porcL(+m.porcion) + '</span>' : ''}</div><div class="de">${hhmm(m.created_at)} · ${fmt(x.kcal)} kcal · ${macs(x)}</div></button><button class="ib" data-a="delMeal" data-id="${m.id}" aria-label="Borrar comida">${ico.trash}</button></div>`;
}
function planRow(p, k, d) {
  const ds = dishOf(p.dish_id), x = planT(p), nv = variantsOf(ds).length;
  return `<div class="li pr"><div class="sp"><button class="tap" data-a="openPlan" data-id="${p.id}" data-m="${k}"><div class="nm"><span class="tag">plan</span> ${esc(ds.nombre)}${p.porcion != 1 ? ' <span class="mu">×' + porcL(+p.porcion) + '</span>' : ''}</div><div class="de">${fmt(x.kcal)} kcal · ${macs(x)}${nv > 1 ? ` · ${nv} variantes` : ''}</div></button><div class="why">${explain(ds.items, +p.porcion || 1, k, d)}</div></div>
    <div class="col"><button class="ok-b" data-a="logPlan" data-id="${p.id}" data-m="${k}">${ico.check} Comí</button>${nv > 1 || ds.items.some(i => i.alts?.length) ? `<button class="sw-b" data-a="planSwapSheet" data-id="${p.id}">${ico.swap} Cambiar</button>` : ''}</div></div>`;
}
function sugRow(dish, k) {
  const x = tot(dish.items);
  return `<div class="li idea"><span class="xs mu">Sin plan · idea:</span><button class="tap sp" data-a="openDish" data-id="${dish.id}" data-m="${k}"><span class="nm" style="font-weight:400">${esc(dish.nombre)}</span> <span class="xs mu">${fmt(x.kcal)} kcal · P ${r0(x.p)}</span></button></div>`;
}
function vHoy() {
  const d = S.day, G = goals(), t = dayTot(d), left = G.kcal - t.kcal, isT = d === todayS();
  head(isT ? 'Hoy' : d === addDays(todayS(), -1) ? 'Ayer' : dayLbl(d), `${DIAL[dOf(d).getDay()]} · objetivo ${fmt(G.kcal)} kcal`,
    `<div class="dn"><button data-a="day" data-n="-1" aria-label="Día anterior">‹</button><span>${dayLbl(d)}</span><button data-a="day" data-n="1" aria-label="Día siguiente" ${isT ? 'disabled style="opacity:.3"' : ''}>›</button></div>`);
  const st = left < -100 ? ['Te pasaste', 'bad'] : t.kcal === 0 ? ['Sin registros', 'mu'] : (t.p < G.p * 0.5 && left < G.kcal * 0.35) ? ['Falta proteína', 'warn'] : ['En ritmo', 'ok'];
  const ms = dayMeals(d), dow = dOf(d).getDay(), pl = planOf(dow);
  const pk = pl.reduce((a, p) => a + planT(p).kcal, 0);
  const used = new Set(), H = momHist();
  const moms = MOM.filter(([k]) => k !== 'snack' || ms.some(m => m.momento === 'snack') || pl.some(p => p.momento === 'snack'));
  const slots = moms.map(([k, l]) => {
    const list = ms.filter(m => m.momento === k);
    const pend = pl.filter(p => p.momento === k && !list.some(m => sameGroup(m.dish_id, p.dish_id)));
    const sk = list.reduce((a, m) => a + mealT(m).kcal, 0);
    let body = list.map(mealRow).join('') + pend.map(p => planRow(p, k, d)).join('');
    const pc = k !== 'snack' ? placeOf(dow, k) : 'casa';
    if (!list.length && !pend.length && pc !== 'casa') body = `<div class="li buy"><span class="plc ${pc}">${placeL(pc)}</span><span class="why sp" style="margin:0">Comida comprada: ${buyHint(k, d)}</span></div>`;
    else if (!list.length && !pend.length) { const sug = k !== 'snack' && suggest(k, left, used, H); if (sug) used.add(sug.grupo || sug.id); body = sug ? sugRow(sug, k) : `<div class="empty sm">Nada registrado</div>`; }
    return `<div class="slot"><div class="sh"><b>${l}</b>${pc !== 'casa' ? `<span class="plc ${pc}">${placeL(pc)}</span>` : ''}${sk ? `<span class="mu">${fmt(sk)} kcal</span>` : ''}<span class="sp"></span><button class="ib" data-a="fotoM" data-m="${k}" aria-label="Foto de ${l}" title="Agregar por foto">${ico.cam}</button><button class="addb" data-a="addTo" data-m="${k}">+ Agregar</button></div>${body}</div>`;
  }).join('');
  const wk = monday(d), strip = `<div class="wstrip">${[...Array(7)].map((_, i) => { const x = addDays(wk, i), fut = x > todayS(), k = dayTot(x).kcal;
      return `<button class="${x === d ? 'on' : ''}${x === todayS() ? ' td' : ''}" data-a="setDay" data-v="${x}" ${fut ? 'disabled' : ''}><b>${DL[dOf(x).getDay()]}</b><span>${dOf(x).getDate()}</span><small>${fut ? '' : k ? fmt(k) : '·'}</small></button>`; }).join('')}</div>`;
  const dlong = `${DIAL[dow]} ${dOf(d).getDate()} de ${MESL[dOf(d).getMonth()]}`;
  const banner = isT ? '' : `<div class="otherday"><span class="sp">Estás cargando el <b>${dlong.toLowerCase()}</b>. Lo que agregues se guarda en ese día.</span><button class="btn sm" data-a="setDay" data-v="${todayS()}">Volver a hoy</button></div>`;
  return strip + banner + `<section class="card hl cmp"><div class="row xs mu" style="justify-content:space-between;margin-bottom:6px"><span><b style="color:var(--ink);font-size:12.5px">${dlong}</b>${isT ? ' · hoy' : ''}</span><span>${ms.length} ${ms.length === 1 ? 'comida' : 'comidas'}${pl.length ? ` · plan ${fmt(pk)} kcal` : ''}</span></div><div class="row" style="gap:12px">${ring(r0(left), G.kcal)}<div class="sp" style="display:flex;flex-direction:column;gap:5px">
      <div class="row" style="justify-content:space-between;font-size:11.5px"><span class="mu">Comido <b style="color:var(--ink)">${fmt(t.kcal)}</b> / ${fmt(G.kcal)}</span><span class="${st[1]}" style="font-weight:600">${st[0]}</span></div>
      ${mbar('Proteína', t.p, G.p, 'var(--p)')}${mbar('Carbohidratos', t.c, G.c, 'var(--c)')}${mbar('Grasa', t.g, G.g, 'var(--g)')}
      <div class="row xs mu" style="justify-content:flex-end"><a data-a="perfil">Objetivos ›</a></div></div></div></section>
    <div class="qa"><button class="btn" data-a="tab" data-v="foto">${ico.cam} Agregar comida por foto</button><button class="btn alt" data-a="toPlan">Plan semanal</button></div>
    ${!pl.length ? `<section class="card cmp row nop"><div class="sp sm"><b>No tenés plan para el ${DIAL[dow].toLowerCase()}.</b> <span class="mu">Generalo con tus platos y tus objetivos.</span></div><button class="btn sm" data-a="genSheet">Generar semana</button></section>` : ''}
    <div class="ch" style="margin:4px 2px 0"><h2>Comidas</h2><span class="r">${ms.length} registradas${!moms.some(m => m[0] === 'snack') ? ' · <a data-a="addTo" data-m="snack">+ snack</a>' : ''}</span></div><div class="slots">${slots}</div>
    ${hoyEntreno()}
    ${metasCard()}
    ${nextDaysCard()}`;
}
/* Cumplimiento: estilo "Metas" de 2+2. Un día cuenta si registraste, no te pasaste más de 5 % de kcal y llegaste al 90 % de la proteína. */
function dayStatus(x) {
  const G = goals(), ms = dayMeals(x); if (!ms.length) return { st: 'none' };
  const t = dayTot(x), kr = t.kcal / G.kcal, pr = t.p / G.p;
  if (kr > 1.05) return { st: 'bad', txt: `+${r0((kr - 1) * 100)} %`, sub: 'kcal' };
  if (pr < 0.9) return { st: 'warn', txt: `P ${r0(pr * 100)} %`, sub: 'prot.' };
  if (kr < 0.6) return { st: 'warn', txt: `${r0(kr * 100)} %`, sub: '¿completo?' };
  return { st: 'ok', txt: '✓', sub: '' };
}
function mbarMark(lbl, v, g, unit, okWhen) {
  const pct = g ? v / g : 0, w = Math.min(100, pct / 1.3 * 100), mk = 100 / 1.3, ok = okWhen(pct);
  return `<div class="mm"><div class="row" style="justify-content:space-between"><span class="sm">${lbl}</span><span class="sm"><b>${fmt(v)}${unit}</b><span class="mu"> / ${fmt(g)}${unit} · ${r0(pct * 100)} %</span></span></div>
    <div class="mbar"><i style="width:${w.toFixed(1)}%" class="${ok ? 'okb' : 'badb'}"></i><u style="left:${mk.toFixed(1)}%"></u></div></div>`;
}
function metasCard() {
  const G = goals(), td = todayS(), m = monday(td);
  const wd = []; for (let x = m; x < td; x = addDays(x, 1)) if (dayMeals(x).length) wd.push(x);
  const avg = k => wd.length ? wd.reduce((a, x) => a + dayTot(x)[k], 0) / wd.length : 0;
  const days = [...Array(14)].map((_, i) => addDays(td, i - 13));
  const sts = days.map(x => ({ x, ...(x === td ? { st: 'today' } : dayStatus(x)) }));
  let streak = 0; for (let i = sts.length - 2; i >= 0 && sts[i].st === 'ok'; i--) streak++;
  const okN = sts.filter(s => s.st === 'ok').length;
  return `<section class="card cmp"><div class="ch"><h2>Metas</h2><a class="r" data-a="perfil">Editar</a></div>
    ${wd.length ? `<div class="xs mu" style="margin-bottom:4px">Esta semana · promedio de ${wd.length} ${wd.length === 1 ? 'día' : 'días'} registrados</div>
    ${mbarMark('Calorías', r0(avg('kcal')), G.kcal, '', p => p <= 1.05)}${mbarMark('Proteína', r0(avg('p')), G.p, ' g', p => p >= 0.9)}` : '<div class="sm mu">Esta semana todavía no hay días completos registrados.</div>'}
    <div class="row" style="justify-content:space-between;margin-top:8px"><span class="sm">Últimos 14 días</span><span class="sm">${streak ? `<b class="ok">${streak} ${streak === 1 ? 'día' : 'días'}</b> <span class="mu">seguidos</span>` : `<span class="mu">${okN} de 13 cumplidos</span>`}</span></div>
    <div class="tiles14">${sts.map(s => `<button class="t ${s.st}" data-a="setDay" data-v="${s.x}" title="${dayLbl(s.x)}"><b>${s.st === 'today' ? 'hoy' : s.st === 'none' ? '—' : s.txt}</b><small>${s.sub || DL[dOf(s.x).getDay()] + ' ' + dOf(s.x).getDate()}</small></button>`).join('')}</div>
    <div class="xs mu" style="margin-top:4px">✓ = no te pasaste más de 5 % de kcal y llegaste al 90 % de la proteína. Tocá un día para verlo.</div></section>`;
}
function nextDaysCard() {
  if (!S.plan.length && !Object.keys(S.prof?.habitos || {}).length) return '';
  const td = todayS(), ds = [...Array(6)].map((_, i) => addDays(td, i + 1));
  const tiles = ds.map(x => { const dow = dOf(x).getDay(), pl = planOf(dow), k = pl.reduce((a, p) => a + planT(p).kcal, 0);
    const casa = MAIN4.filter(m => placeOf(dow, m) === 'casa').length, fuera = 4 - casa;
    return `<button class="nd" data-a="planDay" data-v="${dow}"><span>${DIA[dow].toLowerCase()} ${dOf(x).getDate()}</span><b>${k ? fmt(k) : '—'}</b><small>${casa}/4 en casa</small></button>`; }).join('');
  const { items, n } = shopList(3); const top = items.slice().sort((a, b) => b.gr - a.gr).slice(0, 6);
  const qty = g => g >= 1000 ? f1(g / 1000) + ' kg' : fmt(Math.round(g / 5) * 5) + ' g';
  return `<section class="card cmp"><div class="ch"><h2>Próximos días</h2><a class="r" data-a="toPlan">Plan semanal ›</a></div><div class="ndays">${tiles}</div>
    <div class="ch" style="margin-top:10px"><h2>Para cocinar en casa</h2><span class="r">próximos 3 días · ${n} comidas</span></div>
    ${top.length ? `<div class="shtop">${top.map(e => `<div><span class="sp">${esc(e.nombre)}</span><b>${qty(e.gr)}</b></div>`).join('')}</div><button class="btn alt full sm" style="margin-top:6px" data-a="ctab" data-v="compras">Ver la lista completa (${items.length})</button>` : '<div class="sm mu">No hay comidas en casa planificadas para estos días.</div>'}</section>`;
}
function suggest(k, left, used = new Set(), H = momHist()) {
  if (!S.dishes.length) return null;
  const fit = S.dishes.filter(x => !used.has(x.grupo || x.id) && !dislikeIn(x) && fitsMom(x, k, H) && tot(x.items).kcal <= Math.max(left + 60, 150));
  return fit.sort((a, b) => b.usos - a.usos)[0] || null;
}
function hoyEntreno() {
  const td = todayS();
  const done = S.workouts.filter(w => w.fin && iso(new Date(w.inicio)) === td);
  let txt, btn = '';
  if (S.cur) { txt = `<b>${esc(S.cur.nombre)}</b> <span class="mu">· en curso · ${S.sets.filter(s => s.workout_id === S.cur.id).length} series</span>`; btn = `<button class="btn sm" data-a="tab" data-v="entreno">Continuar</button>`; }
  else if (done.length) txt = `<b>${esc(done[0].nombre)}</b> <span class="ok">✓</span> <span class="mu">· ${S.sets.filter(s => s.workout_id === done[0].id).length} series</span>`;
  else { const r = todayRoutine(); if (r) { txt = `<b>${esc(r.nombre)}</b> <span class="mu">· ${r.items.length} ejercicios</span>`; btn = `<button class="btn sm" data-a="startR" data-id="${r.id}">Empezar</button>`; } else { txt = '<span class="mu">Sin rutinas todavía</span>'; btn = `<button class="btn alt sm" data-a="tab" data-v="entreno">Elegir plan</button>`; } }
  return `<section class="card cmp row"><div class="sp"><div class="xs mu">Entreno de hoy</div><div class="sm" style="font-size:12.5px">${txt}</div></div>${btn}</section>`;
}

/* ---------- COMIDAS: plan semanal, platos y compras ---------- */
function vComidas() {
  const tabs = `<div class="seg wide">${[['plan', 'Plan semanal'], ['platos', 'Platos'], ['compras', 'Compras']].map(([k, l]) => `<button class="${S.ctab === k ? 'on' : ''}" data-a="ctab" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (S.ctab === 'compras') { head('Compras', `lo que necesitás para los próximos ${S.shopN} días`); return tabs + vCompras(); }
  if (S.ctab === 'platos') return tabs + vPlatos();
  head('Plan semanal', 'se repite todas las semanas'); return tabs + vPlan();
}
function vPlan() {
  if (!S.planOk) return `<section class="card"><div class="ch"><h2 class="warn">Falta un paso en Supabase</h2></div><div class="sm i2">Para usar el plan semanal ejecutá <code>supabase/migrations/003_plan.sql</code> en Supabase → SQL Editor → Run, y recargá la app.</div></section>`;
  const G = goals(), dow = S.pday ?? new Date().getDay(), pl = planOf(dow), t = { kcal: 0, p: 0, c: 0, g: 0 };
  pl.forEach(p => { const x = planT(p); for (const k in t) t[k] += x[k]; });
  const rv = reserveOf(dow, pl), tk = t.kcal + rv.kcal;
  const days = `<div class="days">${DOW.map(d => { const pd = planOf(d), r = reserveOf(d, pd), k = pd.reduce((a, p) => a + planT(p).kcal, 0) + r.kcal; const td = d === new Date().getDay();
    return `<button class="${d === dow ? 'on' : ''}${td ? ' td' : ''}" data-a="pday" data-v="${d}"><b>${DIA[d]}</b><span>${pd.length ? (r.n ? '~' : '') + fmt(k) : '—'}</span></button>`; }).join('')}</div>`;
  const diff = tk - G.kcal;
  const sum = `<section class="card hl cmp"><div class="row" style="justify-content:space-between;align-items:baseline"><b style="font-size:13px">${DIAL[dow]} <a class="xs" style="font-weight:500;margin-left:6px" data-a="perfil">Objetivos ›</a></b><span class="sm"><b>${rv.n ? '~' : ''}${fmt(tk)}</b><span class="mu"> / ${fmt(G.kcal)} kcal</span> ${pl.length ? `<span class="${Math.abs(diff) <= 80 ? 'ok' : diff > 0 ? 'bad' : 'warn'}">${sgn(diff)}</span>` : ''}</span></div>
    ${rv.n ? `<div class="xs mu" style="margin-top:2px">${fmt(t.kcal)} kcal en casa + ~${fmt(rv.kcal)} de ${rv.n === 1 ? 'la comida comprada' : `las ${rv.n} comidas compradas`}</div>` : ''}
    <div class="grid3 mini" style="margin-top:6px">${mini('Proteína', t.p, G.p, 'var(--p)')}${mini('Carbos', t.c, G.c, 'var(--c)')}${mini('Grasa', t.g, G.g, 'var(--g)')}</div>
    ${pl.length ? `<div class="xs mu" style="margin-top:6px">${planAdvice({ ...t, kcal: tk, p: t.p + rv.p }, G)}</div>` : ''}</section>`;
  const slots = MOM.map(([k, l]) => {
    const es = pl.filter(p => p.momento === k), sk = es.reduce((a, p) => a + planT(p).kcal, 0), pc = k !== 'snack' ? placeOf(dow, k) : 'casa';
    return `<div class="slot"><div class="sh"><b>${l}</b>${pc !== 'casa' ? `<span class="plc ${pc}">${placeL(pc)}</span>` : ''}${sk ? `<span class="mu">${fmt(sk)} kcal</span>` : ''}<span class="sp"></span><button class="addb" data-a="planAdd" data-m="${k}">+ Agregar</button></div>
      ${es.map(p => { const ds = dishOf(p.dish_id), x = planT(p), vs = variantsOf(ds);
        return `<div class="li pe${pc !== 'casa' ? ' bought' : ''}"><div class="sp"><button class="tap" data-a="editDish" data-id="${ds.id}"><div class="nm">${esc(ds.nombre)}</div><div class="de">${fmt(x.kcal)} kcal · ${macs(x)}</div>${dislikeIn(ds) ? `<div class="xs warn">Lleva ${esc(dislikeIn(ds))} (no te gusta)</div>` : ''}</button>
          ${vs.length > 1 ? `<div class="vch"><span class="vl">Variante</span>${vs.map(v => `<button class="vc ${v.id === ds.id ? 'on' : ''}" data-a="planVar" data-id="${p.id}" data-d="${v.id}">${v.id === ds.id ? '✓ ' : ''}${esc(shortVar(v, vs))}${v.id !== ds.id ? ` <small>${sgn((tot(v.items).kcal - tot(ds.items).kcal) * (+p.porcion || 1))} kcal</small>` : ''}</button>`).join('')}</div>` : ''}</div>
          <div class="acts"><button class="pc" data-a="planPorc" data-id="${p.id}" aria-label="Cambiar porción"><small>Porción</small>×${porcL(+p.porcion || 1)}</button><button class="ib" data-a="planRm" data-id="${p.id}" aria-label="Quitar del plan" title="Quitar del plan">${ico.trash}</button></div></div>`; }).join('') || (pc !== 'casa' ? `<div class="why" style="padding:6px 0">Comida comprada: ${buyHint(k)}</div>` : '<div class="empty sm">Nada planificado</div>')}</div>`;
  }).join('');
  const gen = `<section class="card cmp row"><div class="sp"><b class="sm" style="font-size:12.5px">Generar la semana</b><div class="xs mu">Arma lunes a domingo con tus platos, tus objetivos y sin lo que no te gusta.</div></div><button class="btn sm" data-a="genSheet">Generar</button></section>`;
  return days + gen + habitsCard() + sum + `<div class="slots">${slots}</div>
    <div class="grid2"><button class="btn alt" data-a="copyDay" ${pl.length ? '' : 'disabled'}>Copiar ${DIA[dow]} a otros días</button><button class="btn alt" data-a="ctab" data-v="compras">Lista de compras</button></div>
    <div class="xs mu">Tocá un plato para editarlo. “Porción” cambia la cantidad (½ a 2). Si un plato tiene variantes, la marcada con ✓ es la de ese día; al lado de las otras ves cuántas kcal cambian.</div>`;
}
const mini = (l, v, g, col) => `<div><div class="xs mu">${l}</div><div class="sm"><b>${r0(v)}</b><span class="mu">/${g} g</span></div><div class="bar"><i style="width:${Math.min(100, v / g * 100).toFixed(0)}%;background:${v > g * 1.1 ? 'var(--bad)' : col}"></i></div></div>`;
function habitsCard() {
  const has = 'habitos' in (S.prof || {});
  return `<section class="card cmp"><div class="ch"><h2>Tus hábitos</h2><span class="r">dónde comés cada día</span></div>
    ${has ? '' : '<div class="sm warn" style="margin-bottom:6px">Para guardarlos ejecutá <code>supabase/migrations/005_habitos.sql</code> en Supabase.</div>'}
    <div class="hab"><span></span>${DOW.map(d => `<b>${DIA[d]}</b>`).join('')}
      ${MAIN4.map(k => `<span>${momL(k)}</span>${DOW.map(d => { const v = placeOf(d, k); return `<button class="hc ${v}" data-a="setPlace" data-d="${d}" data-m="${k}" aria-label="${momL(k)} del ${DIAL[d]}: ${placeL(v)}">${placeL(v).slice(0, v === 'trabajo' ? 4 : 5)}</button>`; }).join('')}`).join('')}</div>
    <div class="row" style="justify-content:space-between;margin-top:6px"><span class="xs mu">Tocá para cambiar: Casa → Trabajo → Fuera. El plan y las compras solo usan las comidas en casa.</span><button class="btn alt sm" data-a="placeLV">Almuerzo L–V en el trabajo</button></div></section>`;
}
function shortVar(v, vs) {
  // nombre corto de la variante: lo que la distingue del resto del grupo
  const words = n => n.split(/\s+/);
  const base = words(vs[0].nombre); let i = 0; while (vs.every(x => words(x.nombre)[i] === base[i]) && i < base.length) i++;
  const rest = words(v.nombre).slice(i).join(' ').replace(/^[(\-–·\s]+|[)\s]+$/g, '');
  return rest || v.nombre;
}
function planAdvice(t, G) {
  const out = [];
  if (t.p < G.p * 0.9) out.push(`faltan ${r0(G.p - t.p)} g de proteína`);
  if (t.kcal > G.kcal + 80) out.push(`sobran ${fmt(t.kcal - G.kcal)} kcal`);
  else if (t.kcal < G.kcal - 150) out.push(`quedan ${fmt(G.kcal - t.kcal)} kcal libres`);
  if (t.g > G.g * 1.15) out.push(`grasa alta (${r0(t.g)} g de ${G.g})`);
  return out.length ? 'Para cerrar el día: ' + out.join(' · ') + '.' : 'Día equilibrado con tus objetivos.';
}
const RAW = [[/arroz/, 2.6, 'arroz'], [/pasta|espagueti|macarr|fideo/, 2.2, 'pasta'], [/lenteja|garbanzo|alubia|judia|frijol/, 2.5, 'legumbre'], [/quinoa/, 2.7, 'quinoa'], [/avena/, 1, '']];
function shopList(n) {
  const map = new Map(), used = [];
  for (let i = 0; i < n; i++) {
    const d = addDays(todayS(), i), dow = dOf(d).getDay();
    planOf(dow).forEach(p => { if (p.momento !== 'snack' && placeOf(dow, p.momento) !== 'casa') return; const ds = dishOf(p.dish_id); used.push(p); ds.items.forEach(it => {
      const key = it.food_id || norm(it.nombre); const e = map.get(key) || { key, nombre: it.nombre, marca: it.marca, gr: 0, dias: new Set(), platos: new Set() };
      e.gr += (Number(it.gr) || 0) * (Number(p.porcion) || 1); e.dias.add(DL[dow]); e.platos.add(ds.nombre); map.set(key, e); }); });
  }
  return { items: [...map.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)), n: used.length };
}
const rawOf = e => { const n = norm(e.nombre); if (!/cocid|hervid/.test(n)) return null; const r = RAW.find(([re]) => re.test(n)); return r && r[1] > 1 ? e.gr / r[1] : null; };
const shopChk = () => { try { return new Set(JSON.parse(localStorage.getItem('pf_shop') || '[]')); } catch (e) { return new Set(); } };
function vCompras() {
  const { items, n } = shopList(S.shopN), ck = shopChk();
  const qty = g => g >= 1000 ? f1(g / 1000) + ' kg' : fmt(Math.round(g / 5) * 5) + ' g';
  const rows = items.map(e => { const raw = rawOf(e), on = ck.has(e.key);
    return `<label class="li sh-it ${on ? 'done' : ''}"><input type="checkbox" data-ch="shop" data-k="${esc(e.key)}" ${on ? 'checked' : ''}><div class="sp"><div class="nm">${esc(e.nombre)}</div><div class="de">${[...e.dias].join(' ')} · ${esc([...e.platos].slice(0, 2).join(', '))}${e.platos.size > 2 ? ` +${e.platos.size - 2}` : ''}</div></div><div style="text-align:right"><div class="kc">${qty(e.gr)}</div>${raw ? `<div class="xs mu">≈ ${qty(raw)} en crudo</div>` : ''}</div></label>`; }).join('');
  return `<section class="card cmp"><div class="row" style="justify-content:space-between"><span class="i2 sm">Días desde hoy</span><div class="seg">${[3, 5, 7].map(v => `<button class="${S.shopN === v ? 'on' : ''}" data-a="shopN" data-v="${v}">${v}</button>`).join('')}</div></div>
      <div class="xs mu" style="margin-top:6px">${items.length ? `${items.length} ingredientes de ${n} comidas en casa del plan (${DL[dOf(todayS()).getDay()]} a ${DL[dOf(addDays(todayS(), S.shopN - 1)).getDay()]}). Tildá lo que ya tenés en casa.` : 'Tu plan no tiene platos en estos días.'}</div></section>
    ${items.length ? `<section class="card cmp"><div class="list">${rows}</div></section>
    <div class="grid2"><button class="btn" data-a="shopCopy">Copiar lista</button><button class="btn alt" data-a="shopClear">Desmarcar todo</button></div>
    <div class="xs mu">Cantidades tal como están en el plato (cocido si el plato lo pesa cocido). El “en crudo” es aproximado.</div>` : `<button class="btn full" data-a="ctab" data-v="plan">Armar el plan semanal</button>`}`;
}
function vPlatos() {
  const m = S.momento || defMom();
  head('Platos', `Agregar a: ${momL(m)} · ${dayLbl(S.day).toLowerCase()}`, `<select class="in" style="height:34px;width:auto;padding:0 8px;font-weight:600" data-ch="momento">${MOM.map(([k, l]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${l}</option>`).join('')}</select>`);
  const q = S.q.trim();
  let ds = S.dishes.slice();
  if (S.filt !== 'frec') ds = ds.filter(d => d.momento === S.filt);
  if (q) ds = ds.filter(d => norm(d.nombre + ' ' + d.items.map(i => i.nombre).join(' ')).includes(norm(q)));
  ds.sort((a, b) => b.usos - a.usos || a.nombre.localeCompare(b.nombre));
  const dl = ds.map(d => { const t = tot(d.items), nv = variantsOf(d).length, na = d.items.filter(i => i.alts?.length).length;
    return `<div class="li">${d.foto ? thumb(d.foto, 38) : `<span class="thumb ph" role="button" aria-label="Agregar foto" data-a="dishFoto" data-id="${d.id}" style="width:38px;height:38px">${ico.cam}</span>`}<button class="sp tap" data-a="openDish" data-id="${d.id}"><div class="nm">${esc(d.nombre)}</div><div class="de">${fmt(t.kcal)} kcal · ${macs(t)}</div><div class="de">${d.items.length} ingr. · ${fmt(t.gr)} g${d.usos ? ' · ' + d.usos + (d.usos === 1 ? ' vez' : ' veces') : ''}${nv > 1 ? ` · <span class="cp">${nv} variantes</span>` : ''}${na ? ` · <span class="cc">${na} con alternativa</span>` : ''}</div></button><button class="plus" data-a="logDish" data-id="${d.id}" data-m="${m}" aria-label="Registrar">+</button></div>`; }).join('');
  const fs = q ? searchFoods(q, 15) : [];
  const fl = fs.map(f => `<button class="li" data-a="newFromFood" data-id="${f.id}"><div class="sp"><div class="nm">${esc(f.nombre)}</div><div class="de">${esc(f.marca ? f.marca + ' · ' : '')}${fmt(f.kcal)} kcal/100 g · porción ${fmt(f.porcion)} g</div></div><span class="plus" aria-hidden="true">+</span></button>`).join('');
  return `<div class="grid3"><button class="act" data-a="tab" data-v="foto"><b>Por foto</b><span>la app estima todo</span></button><button class="act" data-a="scan"><b>Código</b><span>escanear envase</span></button><button class="act" data-a="newDish"><b>Plato nuevo</b><span>armar receta</span></button></div>
    <input class="in" placeholder="Buscar plato, receta o alimento" value="${esc(S.q)}" data-in="q" autocomplete="off">
    <div class="chips">${[['frec', 'Frecuentes'], ...MOM].map(([k, l]) => `<button class="chip ${S.filt === k ? 'on' : ''}" data-a="filt" data-v="${k}">${l}</button>`).join('')}</div>
    <section class="card cmp"><div class="ch"><h2>Mis platos · ${S.dishes.length}</h2><span class="r">tocá para ver o editar</span></div><div class="list">${dl || `<div class="empty">${S.dishes.length ? 'Nada coincide.' : 'Todavía no tenés platos. Armá uno con "Plato nuevo" o guardá una comida como plato.'}</div>`}</div></section>
    ${q ? `<section class="card cmp"><div class="ch"><h2>Alimentos</h2><span class="r">tocá para armar la comida</span></div><div class="list">${fl || '<div class="empty">Sin resultados. Creá el alimento desde "Plato nuevo" → Agregar alimento.</div>'}</div></section>` : ''}
    ${recentMeals()}`;
}
function recentMeals() {
  const seen = new Set(), out = [];
  S.meals.slice().sort((a, b) => a.created_at < b.created_at ? 1 : -1).forEach(m => { const k = norm(m.nombre); if (!m.dish_id && k && !seen.has(k) && out.length < 5) { seen.add(k); out.push(m); } });
  if (!out.length) return '';
  return `<section class="card"><div class="ch"><h2>Comidas recientes sin plato</h2><span class="r">repetir o guardar</span></div><div class="list">${out.map(m => { const t = mealT(m); return `<div class="li">${thumb(m.foto, 36)}<div class="sp"><div class="nm">${esc(m.nombre)}</div><div class="de">${dateLbl(m.fecha)} · ${m.origen === 'foto' ? 'desde foto' : m.items.length + ' ingredientes'}</div></div><div class="kc">${fmt(t.kcal)} <small>kcal</small></div><button class="plus" data-a="repeatMeal" data-id="${m.id}" aria-label="Repetir">+</button></div>`; }).join('')}</div></section>`;
}

/* ---------- EDITOR de comida o plato ---------- */
function itemsHtml(dr, foto) {
  return dr.items.map((it, i) => {
    const m = itemM(it); const rev = foto && (it.conf < 0.7 || it.vis === false);
    const sub = foto ? `${fmt(m.kcal)} kcal · <span class="${rev ? 'warn' : 'mu'}">${rev ? 'revisá · ' : ''}${it.vis === false ? 'no se ve' : 'conf. ' + r0((it.conf ?? 1) * 100) + ' %'}</span>` : `${esc(it.marca ? it.marca + ' · ' : '')}${fmt(m.kcal)} kcal · <span class="cp">P${r0(m.p)}</span> <span class="cc">C${r0(m.c)}</span> <span class="cg">G${r0(m.g)}</span>`;
    return `<div class="li" ${it.nuevo ? 'style="background:#16243A;margin:0 -14px;padding-left:14px;padding-right:14px;width:auto"' : ''}><div class="sp"><div class="nm">${esc(it.nombre)}${it.nuevo ? ' <span class="tag">nuevo</span>' : ''}</div><div class="de">${sub}</div></div>
      <div class="step"><button data-a="gr" data-i="${i}" data-n="-1" aria-label="Menos">−</button><input type="number" inputmode="numeric" value="${r0(it.gr)}" data-in="gr" data-i="${i}" aria-label="Gramos de ${esc(it.nombre)}"><span class="u">g</span><button data-a="gr" data-i="${i}" data-n="1" aria-label="Más">+</button></div>
      ${foto ? '' : `<button class="ib sw ${it.alts?.length ? 'has' : ''}" data-a="swapIt" data-i="${i}" aria-label="Alternativas de ${esc(it.nombre)}">${ico.swap}${it.alts?.length ? `<i>${it.alts.length}</i>` : ''}</button>`}<button class="x" data-a="rmItem" data-i="${i}" aria-label="Quitar">×</button></div>`;
  }).join('');
}
function vEditor() {
  const dr = S.draft; if (!dr) { S.view = 'comidas'; return vComidas(); }
  const t = tot(dr.items, dr.porcion), dish = dr.dish_id && S.dishes.find(d => d.id === dr.dish_id);
  const isDish = dr.kind === 'dish';
  head(isDish ? (dr.id ? 'Editar plato' : 'Plato nuevo') : (dr.id ? 'Editar comida' : 'Nueva comida'), isDish ? 'se guarda en Mis platos' : dayLbl(dr.fecha), dr.id ? `<button class="btn danger sm" data-a="delDraft">Borrar</button>` : '', S.back);
  const changed = dish && JSON.stringify(cleanItems(dr.items)) !== JSON.stringify(cleanItems(dish.items));
  return `${draftFotoHtml(dr)}<section class="card hl"><div class="row" style="align-items:flex-start"><div class="sp">
      ${isDish ? '' : `<select class="in" style="height:28px;width:auto;padding:0 6px;font-size:11.5px;margin-bottom:4px" data-ch="drMom">${MOM.map(([k, l]) => `<option value="${k}" ${k === dr.momento ? 'selected' : ''}>${l}</option>`).join('')}</select>`}
      <input class="in" style="height:32px;font-weight:600;font-size:14px;padding:0 8px" value="${esc(dr.nombre)}" placeholder="Nombre (ej. Pollo, arroz y pimientos)" data-in="drName"></div>
      <div style="text-align:right;margin-left:10px"><span class="big" id="ed-k">${fmt(t.kcal)}</span> <span class="sm mu">kcal</span><div class="xs mu">${fmt(t.gr)} g en total</div></div></div>
      <div class="grid3" style="margin-top:8px" id="ed-m"><div class="tile"><div class="l cp">Proteína</div><div class="v">${r0(t.p)} g</div></div><div class="tile"><div class="l cc">Carbohidratos</div><div class="v">${r0(t.c)} g</div></div><div class="tile"><div class="l cg">Grasa</div><div class="v">${r0(t.g)} g</div></div></div></section>
    <section class="card"><div class="ch"><h2>Ingredientes · ${dr.items.length}</h2><span class="r">tocá los gramos para escribirlos</span></div><div class="list">${itemsHtml(dr) || '<div class="empty">Agregá el primer alimento.</div>'}</div>
      <button class="btn alt full" style="margin-top:8px;justify-content:flex-start;color:var(--mu)" data-a="addFood">+ Agregar alimento (buscar o escanear código)</button></section>
    ${variantsHtml(dr)}
    ${isDish ? `<div class="grid2"><button class="btn alt" data-a="cancelDraft">Cancelar</button><button class="btn" data-a="saveDish">Guardar plato</button></div>` : `<section class="card"><div class="row" style="justify-content:space-between"><span class="i2">Porción</span><div class="seg">${[[0.5, '½'], [0.75, '¾'], [1, '1'], [1.5, '1½'], [2, '2']].map(([v, l]) => `<button class="${dr.porcion == v ? 'on' : ''}" data-a="porc" data-v="${v}">${l}</button>`).join('')}</div></div>
      <button class="btn full" style="margin-top:10px" data-a="saveMeal">${dr.id ? 'Guardar cambios' : 'Registrar en ' + momL(dr.momento)}</button>
      <div class="grid2" style="margin-top:8px"><button class="btn alt" data-a="cancelDraft">${dr.id ? 'Cancelar edición' : 'Cancelar'}</button><button class="btn alt" data-a="saveAsDish">Guardar como plato nuevo</button></div>
      ${dish ? `<div class="sm mu" style="margin-top:8px">${changed ? `El plato “${esc(dish.nombre)}” queda igual; este cambio es solo para esta comida. <a data-a="updDish">Actualizar también el plato</a>` : `Basado en tu plato “${esc(dish.nombre)}”. <a data-a="editDish" data-id="${dish.id}">Editar el plato</a>`}</div>` : ''}</section>`}`;
}
function variantsHtml(dr) {
  const isDish = dr.kind === 'dish', base = isDish ? (dr.id && dishOf(dr.id)) : (dr.dish_id && dishOf(dr.dish_id));
  if (!base) return isDish && !dr.id && dr.grupo ? `<div class="xs mu">Es una variante de “${esc(variantsOf({ grupo: dr.grupo })[0]?.nombre || '')}”. Cambiá los ingredientes que cambian y guardala.</div>` : '';
  const vs = variantsOf(base).filter(v => v.id !== base.id), me = tot(dr.items, isDish ? 1 : dr.porcion);
  const rows = vs.map(v => { const vt = tot(v.items, isDish ? 1 : dr.porcion);
    return `<div class="li"><div class="sp"><div class="nm">${esc(v.nombre)}</div><div class="de">${fmt(vt.kcal)} kcal · ${deltaTxt(vt, me)}</div></div>${isDish ? `<button class="btn alt sm" data-a="editDish" data-id="${v.id}">Abrir</button>` : `<button class="btn alt sm" data-a="useVar" data-id="${v.id}">Usar esta</button>`}</div>`; }).join('');
  if (!isDish && !vs.length) return '';
  return `<section class="card cmp"><div class="ch"><h2>Variantes${vs.length ? ' · ' + (vs.length + 1) : ''}</h2><span class="r">${isDish ? 'otras versiones del plato' : 'cambiar por otra versión'}</span></div>
    <div class="list">${rows || '<div class="empty sm">Una variante es otra versión del plato (ej. con boniato en vez de patata). Se elige en el plan y se compara la diferencia de macros.</div>'}</div>
    ${isDish ? '<button class="btn alt full" style="margin-top:6px" data-a="newVariant">+ Crear variante de este plato</button>' : ''}</section>`;
}
function swapSheet(i) {
  const dr = S.draft, cur = dr.items[i]; if (!cur) return;
  const mc = itemM(cur), alts = cur.alts || [];
  sheet(`<div class="row"><h3 class="sp">Alternativas</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    <div class="tile"><div class="l">Ahora</div><div class="row"><b class="sp">${esc(cur.nombre)}</b><span class="sm">${fmt(cur.gr)} g · ${fmt(mc.kcal)} kcal</span></div><div class="xs">${macs(mc)}</div></div>
    <div class="list">${alts.map((a, j) => { const am = itemM(a), eq = a.kcal ? r0(mc.kcal / a.kcal * 100) : 0;
      return `<div class="li"><div class="sp"><div class="nm">${esc(a.nombre)} <span class="mu">· ${fmt(a.gr)} g</span></div><div class="de">${deltaTxt(am, mc)}</div>${eq && Math.abs(eq - a.gr) > 5 ? `<div class="xs mu">mismas kcal con ${fmt(eq)} g</div>` : ''}</div><button class="btn sm" data-a="swapUse" data-i="${i}" data-j="${j}">Usar</button><button class="x" data-a="altRm" data-i="${i}" data-j="${j}" aria-label="Quitar alternativa">×</button></div>`; }).join('') || '<div class="empty sm">Sin alternativas todavía. Agregá, por ejemplo, boniato como alternativa de patata: se guarda en el plato y la podés cambiar en un toque.</div>'}</div>
    <input class="in" id="alt-q" placeholder="Agregar alternativa: buscar alimento" autocomplete="off"><div class="list" id="alt-l"></div>`, w => {
    const q = w.querySelector('#alt-q'), l = w.querySelector('#alt-l');
    q.oninput = () => { const fs = searchFoods(q.value, 8); l.innerHTML = fs.map(f => { const am = itemM(foodItem(f, cur.gr)); return `<button class="li" data-a="altAdd" data-i="${i}" data-id="${f.id}"><div class="sp"><div class="nm">${esc(f.nombre)}</div><div class="de">a ${fmt(cur.gr)} g: ${deltaTxt(am, mc)}</div></div><span class="plus" aria-hidden="true">+</span></button>`; }).join(''); };
  });
}
function refreshTotals() {
  const dr = S.draft; if (!dr) return;
  if (S.view === 'foto') { render(); return; }
  const t = tot(dr.items, dr.porcion);
  const k = $('ed-k'); if (k) k.textContent = fmt(t.kcal);
  const m = $('ed-m'); if (m) m.innerHTML = `<div class="tile"><div class="l cp">Proteína</div><div class="v">${r0(t.p)} g</div></div><div class="tile"><div class="l cc">Carbohidratos</div><div class="v">${r0(t.c)} g</div></div><div class="tile"><div class="l cg">Grasa</div><div class="v">${r0(t.g)} g</div></div>`;
}
const snap = d => JSON.stringify([d.nombre, d.momento, d.porcion, cleanItems(d.items || []), d.foto || null, !!d.fotoData]);
function openDraft(dr, back) { S.draft = Object.assign({ kind: 'meal', momento: S.momento || defMom(), fecha: S.day, porcion: 1, origen: 'plato', nombre: '', items: [] }, dr); S.draft._orig = snap(S.draft); S.back = back || S.view; go('editor'); }
/* Cancelar: descarta el borrador (pide confirmación si hubo cambios). Nada se guarda hasta tocar Guardar. */
function cancelDraft() {
  const dr = S.draft;
  if (dr && S.view !== 'foto' && dr._orig && snap(dr) !== dr._orig && !confirm('¿Descartar los cambios?')) return;
  const back = S.view === 'foto' ? 'hoy' : (S.back || 'hoy');
  S.draft = null; S.foto = null; go(back);
}
async function saveMeal(dr) {
  if (!dr.items.length) return toast('Agregá al menos un alimento', true);
  if (!(await flushDraftFoto(dr))) return false;
  const row = { fecha: dr.fecha, momento: dr.momento, nombre: dr.nombre || dr.items.map(i => i.nombre).slice(0, 3).join(', '), dish_id: dr.dish_id || null, origen: dr.origen || 'plato', porcion: dr.porcion || 1, items: cleanItems(dr.items) };
  if (dr.foto || dr.fotoRm) row.foto = dr.foto || null;
  const q = dr.id ? sb.from('meals').update(row).eq('id', dr.id).select().single() : sb.from('meals').insert(row).select().single();
  const { data, error } = await q; if (await dbErr(error)) return false;
  S.meals = S.meals.filter(m => m.id !== data.id).concat(data);
  if (!dr.id && dr.dish_id) bumpDish(dr.dish_id);
  return data;
}
async function bumpDish(id) { const d = S.dishes.find(x => x.id === id); if (!d) return; d.usos = (d.usos || 0) + 1; await sb.from('dishes').update({ usos: d.usos }).eq('id', id); }
async function saveDishRow(row, id) {
  row.updated_at = new Date().toISOString();
  const { data, error } = id ? await sb.from('dishes').update(row).eq('id', id).select().single() : await sb.from('dishes').insert(row).select().single();
  if (await dbErr(error)) return null;
  S.dishes = S.dishes.filter(d => d.id !== data.id).concat(data); return data;
}

/* ---------- agregar alimento / código de barras ---------- */
function addFoodSheet() {
  sheet(`<div class="row"><h3 class="sp">Agregar alimento</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    <input class="in" id="af-q" placeholder="Buscar (pollo, arroz, aguacate…)" autocomplete="off">
    <div class="list" id="af-l" style="min-height:120px"></div>
    <div class="grid2"><button class="btn alt" data-a="scan">Escanear código</button><button class="btn alt" data-a="newFood">Crear alimento</button></div>`, w => {
    const q = w.querySelector('#af-q'), l = w.querySelector('#af-l');
    const draw = () => {
      const v = q.value.trim();
      const rec = []; const seen = new Set();
      if (!v) S.meals.slice().sort((a, b) => a.created_at < b.created_at ? 1 : -1).forEach(m => m.items.forEach(it => { if (it.food_id && !seen.has(it.food_id) && rec.length < 8) { const f = S.foods.find(x => x.id === it.food_id); if (f) { seen.add(it.food_id); rec.push(f); } } }));
      const fs = v ? searchFoods(v, 25) : rec;
      l.innerHTML = (v ? '' : `<div class="xs mu" style="padding:4px 0">${rec.length ? 'Usados hace poco' : 'Escribí para buscar en el catálogo'}</div>`) + fs.map(f => `<button class="li" data-a="pickFood" data-id="${f.id}"><div class="sp"><div class="nm">${esc(f.nombre)}</div><div class="de">${esc(f.marca ? f.marca + ' · ' : '')}${fmt(f.kcal)} kcal · P${f1(f.p)} C${f1(f.c)} G${f1(f.g)} /100 g</div></div><span class="xs mu">${fmt(f.porcion)} g</span></button>`).join('') + (v && !fs.length ? `<div class="empty">No está en el catálogo. Creálo con los valores de la etiqueta.</div>` : '');
    };
    q.oninput = draw; draw(); setTimeout(() => q.focus(), 50);
  });
}
function newFoodSheet(pre = {}) {
  sheet(`<div class="row"><h3 class="sp">${pre.codigo ? 'Producto encontrado' : 'Crear alimento'}</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    ${pre.codigo ? `<div class="sm mu">Código ${esc(pre.codigo)}${pre.fuente ? ' · ' + esc(pre.fuente) : ''}. Revisá los valores con la etiqueta.</div>` : '<div class="sm mu">Valores por 100 g, de la etiqueta.</div>'}
    <label class="fl">Nombre<input class="in" id="nf-n" value="${esc(pre.nombre || '')}"></label>
    <label class="fl">Marca<input class="in" id="nf-m" value="${esc(pre.marca || '')}"></label>
    <div class="grid2"><label class="fl">kcal / 100 g<input class="in" id="nf-k" type="number" inputmode="decimal" value="${pre.kcal ?? ''}"></label><label class="fl">Porción habitual (g)<input class="in" id="nf-po" type="number" inputmode="decimal" value="${pre.porcion ?? 100}"></label></div>
    <div class="grid3"><label class="fl"><span class="cp">Proteína</span><input class="in" id="nf-p" type="number" inputmode="decimal" value="${pre.p ?? ''}"></label><label class="fl"><span class="cc">Carbos</span><input class="in" id="nf-c" type="number" inputmode="decimal" value="${pre.c ?? ''}"></label><label class="fl"><span class="cg">Grasa</span><input class="in" id="nf-g" type="number" inputmode="decimal" value="${pre.g ?? ''}"></label></div>
    <button class="btn full" data-a="saveFood" data-code="${esc(pre.codigo || '')}">Guardar y agregar</button>`);
}
async function lookupCode(code) {
  code = String(code || '').replace(/\D/g, ''); if (code.length < 8) return toast('Código no válido', true);
  const own = S.foods.find(f => f.codigo === code); if (own) { closeSheet(); return addItem(foodItem(own)); }
  toast('Buscando el producto…');
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_es,brands,nutriments,serving_quantity`);
    const j = await r.json(); const p = j.product;
    if (!p) return newFoodSheet({ codigo: code });
    const n = p.nutriments || {};
    newFoodSheet({ codigo: code, fuente: 'Open Food Facts', nombre: p.product_name_es || p.product_name || '', marca: (p.brands || '').split(',')[0].trim(),
      kcal: r0(n['energy-kcal_100g'] ?? (n.energy_100g ? n.energy_100g / 4.184 : '')), p: n.proteins_100g ?? '', c: n.carbohydrates_100g ?? '', g: n.fat_100g ?? '', porcion: r0(p.serving_quantity) || 100 });
  } catch (e) { newFoodSheet({ codigo: code }); }
}
function askCode() {
  sheet(`<div class="row"><h3 class="sp">Código de barras</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    ${'BarcodeDetector' in window ? '<button class="btn full" data-a="scanPhoto">Sacar foto del código</button><div class="or">o escribilo</div>' : '<div class="sm mu">Este navegador no lee códigos desde la cámara: escribí los números de debajo de las barras.</div>'}
    <input class="in" id="cd-v" inputmode="numeric" placeholder="8410000000000"><button class="btn alt full" data-a="codeGo">Buscar</button>`);
}
function addItem(it) {
  if (!S.draft) openDraft({ items: [] });
  it.nuevo = S.draft.items.length > 0 && (S.draft.id || S.draft.dish_id || S.view === 'foto');
  S.draft.items.push(it); closeSheet(); render();
}

/* ---------- FOTO del plato ---------- */
function shrink(file, max = 1280) {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.82)); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('No se pudo abrir la foto')); }; img.src = u;
  });
}
async function fnErr(error) {
  try { const r = error.context; if (r && typeof r.json === 'function') { const j = await r.json(); if (j.error) return j.error; } } catch (e) { /* sin cuerpo */ }
  if (/Failed to send|fetch/i.test((error.name || '') + (error.message || ''))) return 'La función analizar-foto no está desplegada en Supabase o no responde.';
  return error.message || 'Error';
}
async function analyze(file, tipo) {
  const img = await shrink(file);
  const { data, error } = await sb.functions.invoke('analizar-foto', { body: { tipo, imagen: img } });
  if (error) throw new Error(await fnErr(error));
  if (data?.error) throw new Error(data.error);
  return { img, res: data.resultado };
}
async function onPlatePhoto(file) {
  S.foto = { loading: true, img: await shrink(file).catch(() => null) }; S.draft = null; go('foto');
  try {
    const { res } = await analyze(file, 'plato');
    S.foto.loading = false; S.foto.res = res;
    S.draft = { kind: 'meal', fotoData: S.foto.img || undefined, momento: S.momento || defMom(), fecha: S.day, porcion: 1, origen: 'foto', nombre: res.nombre || '', items: (res.ingredientes || []).map(i => ({ nombre: i.nombre, gr: r0(i.gramos), kcal: +i.kcal_100g, p: +i.proteina_100g, c: +i.carbs_100g, g: +i.grasas_100g, conf: +i.confianza, vis: i.visible !== false })) };
  } catch (e) { S.foto.loading = false; S.foto.err = e.message; }
  if (S.view === 'foto') render();
}
function similarDish(items) {
  const words = s => norm(s).split(/[^a-zñ]+/).filter(w => w.length > 3 && !['plancha', 'cocido', 'cocida', 'asado', 'asados', 'blanco', 'natural', 'cruda', 'crudo', 'horno'].includes(w));
  const fw = items.map(i => words(i.nombre));
  let best = null, bs = 0;
  S.dishes.forEach(d => {
    const dw = new Set(d.items.flatMap(i => words(i.nombre)));
    const hit = fw.filter(ws => ws.some(w => dw.has(w))).length;
    const sc = hit / Math.max(fw.filter(w => w.length).length, d.items.length);
    if (sc > bs) { bs = sc; best = d; }
  });
  return bs >= 0.5 ? best : null;
}
function vFoto() {
  const F = S.foto;
  head('Agregar comida por foto', F?.res ? `${momL(S.draft?.momento || defMom())} · analizado` : 'la app estima ingredientes y macros', F ? `<button class="btn alt sm" data-a="pickPhoto">Repetir</button>` : '', F ? 'hoy' : null);
  if (!F) return `<section class="card hl" style="text-align:center;padding:22px 14px"><div style="font-size:40px">📷</div><h2 style="margin:6px 0 4px;font-size:15px">Sacale una foto al plato</h2><div class="sm mu" style="margin-bottom:14px">Detecta los ingredientes, estima gramos y macros, y vos corregís lo que haga falta.</div>
      <button class="btn full" data-a="pickPhoto">Abrir cámara</button><button class="btn ghost" style="margin-top:6px" data-a="pickGallery">Elegir de la galería</button></section>
    <section class="card"><div class="ch"><h2>Para que estime mejor</h2></div><div class="sm i2" style="display:flex;flex-direction:column;gap:4px"><span>• Desde arriba y con el plato entero a la vista.</span><span>• Con buena luz; un tenedor al lado ayuda con el tamaño.</span><span>• Lo que no se ve (aceite, salsas) sale marcado para que lo revises.</span></div></section>`;
  const img = F.img ? `<img class="photo" src="${F.img}" alt="Foto del plato">` : '';
  if (F.loading) return `${img}<section class="card row" style="justify-content:center;gap:10px;padding:18px"><span class="spin"></span><span class="i2">Analizando el plato…</span></section>`;
  if (F.err) return `${img}<section class="card"><div class="ch"><h2 class="bad">No se pudo analizar</h2></div><div class="sm i2">${esc(F.err)}</div><div class="grid2" style="margin-top:10px"><button class="btn alt" data-a="pickPhoto">Probar otra foto</button><button class="btn" data-a="manualFromFoto">Cargar a mano</button></div></section>`;
  const dr = S.draft, t = tot(dr.items, dr.porcion), sim = similarDish(dr.items), nrev = dr.items.filter(i => i.conf < 0.7 || i.vis === false).length;
  return `${img}<div class="row xs mu" style="justify-content:space-between;margin-top:-4px"><span>${esc(F.res.referencia || '')}</span></div>
    <section class="card hl"><div class="row" style="justify-content:space-between;align-items:flex-end"><div><div class="sm mu">Estimación del plato</div><span class="big">${fmt(t.kcal)}</span> <span class="sm mu">kcal</span></div><div class="sm" style="text-align:right">≈ ${fmt(t.gr)} g<br>${macs(t)}</div></div><input class="in" style="height:32px;font-weight:600;padding:0 8px;margin-top:6px" value="${esc(dr.nombre)}" data-in="drName" aria-label="Nombre">
      ${F.res.nota ? `<div class="sm warn" style="margin-top:6px">${esc(F.res.nota)}</div>` : ''}</section>
    <section class="card"><div class="ch"><h2>Ingredientes detectados · ${dr.items.length}</h2>${nrev ? `<span class="r warn">${nrev} para revisar</span>` : '<span class="r ok">todo claro</span>'}</div><div class="list">${itemsHtml(dr, true)}</div>
      <button class="btn alt full" style="margin-top:8px;justify-content:flex-start;color:var(--mu)" data-a="addFood">+ Agregar alimento que no detectó</button></section>
    ${sim ? `<section class="card row"><div class="sp sm">Se parece a tu plato <b>${esc(sim.nombre)}</b>${sim.usos ? ` (usado ${sim.usos} ${sim.usos === 1 ? 'vez' : 'veces'})` : ''}</div><button class="btn alt sm" data-a="useSim" data-id="${sim.id}">Usar mi plato</button></section>` : ''}
    <section class="card"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px"><span class="i2">Momento</span><div class="seg">${MOM.map(([k, l]) => `<button class="${dr.momento === k ? 'on' : ''}" data-a="fotoMom" data-v="${k}">${l.slice(0, 4)}</button>`).join('')}</div></div>
      <button class="btn full" style="margin-top:10px" data-a="saveFoto">Registrar en ${momL(dr.momento)}</button>
      <div class="grid2" style="margin-top:8px"><button class="btn alt" data-a="cancelDraft">Descartar</button><button class="btn alt" data-a="saveAsDish">Guardar como plato</button></div></section>`;
}

/* ---------- CUERPO ---------- */
function vCuerpo() {
  head('Cuerpo', `${esc(S.prof?.nombre || '')}${S.prof?.altura ? ' · ' + S.prof.altura + ' cm' : ''}`, `<button class="btn alt sm" data-a="pesoMano">+ Peso</button>`);
  const ws = wsorted(), l = ws[ws.length - 1];
  let wc;
  if (!l) wc = `<section class="card hl"><div class="ch"><h2>Peso</h2></div><div class="sm mu">Todavía no hay mediciones. Cargalo a mano o conectá la Renpho (Perfil → Balanza).</div><div class="grid2" style="margin-top:10px"><button class="btn" data-a="pesoMano">Cargar peso</button><button class="btn alt" data-a="renpho">Conectar Renpho</button></div></section>`;
  else {
    const since = new Date(Date.now() - 30 * 864e5).toISOString(), w30 = ws.filter(w => w.ts >= since);
    const first = w30[0] || l, d30 = l.kg - first.kg, w7 = ws.filter(w => w.ts >= new Date(Date.now() - 7 * 864e5).toISOString());
    const avg7 = w7.reduce((a, w) => a + +w.kg, 0) / (w7.length || 1), obj = S.prof?.peso_obj;
    wc = `<section class="card hl"><div class="row xs mu" style="justify-content:space-between"><span>Peso · ${l.fuente === 'renpho' ? 'Renpho' : 'manual'} · ${dateLbl(iso(new Date(l.ts)))} ${hhmm(l.ts)}</span>${l.fuente === 'renpho' ? '<span class="ok">● Sincronizado</span>' : '<a data-a="renpho">Conectar Renpho</a>'}</div>
      <div class="big" style="font-size:28px;margin-top:2px">${f1(l.kg)} kg</div>
      <div class="sm ${d30 <= 0 ? 'ok' : 'bad'}">${d30 > 0 ? '+' : '−'}${f1(Math.abs(d30))} kg en ${w30.length > 1 ? '30 días' : 'el periodo'}${obj ? ` · <span class="mu">faltan ${f1(Math.max(0, l.kg - obj))} kg para ${f1(obj)}</span>` : ''}</div>
      <div style="margin:8px 0 2px">${lineSvg((w30.length > 1 ? w30 : ws.slice(-30)).map(w => +w.kg), 320, 80)}</div>
      <div class="row xs mu" style="justify-content:space-between"><span>${w30.length > 1 ? dateLbl(iso(new Date(w30[0].ts))) : ''}</span><span>media 7 días: ${f1(avg7)}</span><span>hoy</span></div></section>`;
  }
  return wc + trendCard() + weeklyTable() + inbodyCard() + `<div class="grid2"><button class="act" data-a="inbodyFoto"><b>Cargar InBody</b><span>foto de la hoja, se lee sola</span></button><button class="act" data-a="inbodyMano"><b>InBody a mano</b><span>escribir los valores</span></button></div>` + weightLog();
}
function trendCard() {
  const T = trend(21);
  if (!T) return S.weights.length ? `<section class="card cmp"><div class="ch"><h2>Tendencia semanal</h2></div><div class="sm mu">Hacen falta al menos 3 pesadas en una semana o más para calcularla.</div></section>` : '';
  const obj = S.prof?.peso_obj, wk = T.wk;
  let proj = '';
  if (obj && T.cur > obj) {
    if (wk < -0.05) { const w = (T.cur - obj) / -wk, d = new Date(Date.now() + w * 7 * 864e5); proj = `A este ritmo llegás a ${f1(obj)} kg en ~${fmt(w)} semanas (${MES[d.getMonth()]} ${d.getFullYear()}).`; }
    else proj = `A este ritmo no te acercás a ${f1(obj)} kg.`;
  }
  const pct = T.cur ? wk / T.cur * 100 : 0;
  const tip = wk > 0.05 ? 'Estás subiendo: revisá si registrás todo lo que comés.' : wk > -0.2 ? 'Prácticamente estable.' : pct < -1 ? 'Bajás rápido (más de 1 % por semana): cuidá la proteína y el entreno para no perder músculo.' : 'Buen ritmo para bajar grasa sin perder músculo (0,5–1 % por semana).';
  return `<section class="card cmp"><div class="ch"><h2>Tendencia semanal</h2><span class="r">últimos ${T.span} días · ${T.n} días con pesada</span></div>
    <div class="row" style="align-items:baseline;gap:8px"><span class="big ${wk <= -0.05 ? 'ok' : wk >= 0.05 ? 'bad' : ''}" style="white-space:nowrap">${sgn(wk, 2)} kg</span><span class="sm mu">por semana · ${sgn(pct, 1)} % · peso de tendencia ${f1(T.cur)} kg</span></div>
    <div class="sm i2" style="margin-top:4px">${tip}${proj ? ' ' + proj : ''}</div>
    ${T.kc != null ? `<div class="xs mu" style="margin-top:6px">Comiste en promedio ${fmt(T.kc)} kcal/día (${T.kdays} días registrados).${T.tdee != null ? ` Con ese ritmo de peso, tu gasto real estimado es ~${fmt(Math.round(T.tdee / 10) * 10)} kcal/día.` : ' Con 10 días registrados o más se estima tu gasto real.'}</div>` : ''}</section>`;
}
function weeklyTable() {
  const rows = []; let m = monday(todayS());
  const G = goals();
  for (let i = 0; i < 4; i++) {
    const end = addDays(m, 6), inW = s => s >= m && s <= end;
    const ws = S.weights.filter(w => inW(iso(new Date(w.ts))));
    const days = [...new Set(S.meals.filter(x => inW(x.fecha)).map(x => x.fecha))];
    const kc = days.length ? days.reduce((a, d) => a + dayTot(d).kcal, 0) / days.length : null;
    const ent = S.workouts.filter(w => inW(iso(new Date(w.inicio))) && (w.fin || S.sets.some(s => s.workout_id === w.id))).length;
    rows.push({ lbl: `${dOf(m).getDate()}–${dOf(end).getDate()} ${MES[dOf(end).getMonth()]}`, avg: ws.length ? ws.reduce((a, w) => a + +w.kg, 0) / ws.length : null, kc, ent, days: days.length });
    m = addDays(m, -7);
  }
  rows.forEach((r, i) => { const p = rows[i + 1]; r.ch = r.avg != null && p && p.avg != null ? r.avg - p.avg : null; });
  return `<section class="card"><div class="ch"><h2>Por semana</h2><span class="r">kcal media vs objetivo ${fmt(G.kcal)}</span></div><table class="t"><thead><tr><th>Semana</th><th>Peso medio</th><th>Cambio</th><th>kcal/día</th><th>Entrenos</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td style="${i ? 'color:var(--i2)' : 'font-weight:600'}">${r.lbl}</td><td>${r.avg != null ? f1(r.avg) + ' kg' : '—'}</td><td class="${r.ch == null ? 'mu' : r.ch <= 0 ? 'ok' : 'bad'}">${r.ch == null ? '—' : (r.ch > 0 ? '+' : '−') + f1(Math.abs(r.ch))}</td><td class="${r.kc == null ? 'mu' : r.kc > G.kcal * 1.05 ? 'warn' : ''}">${r.kc == null ? '—' : fmt(r.kc)}${r.days && r.days < 5 ? `<span class="mu xs"> (${r.days}d)</span>` : ''}</td><td>${r.ent}</td></tr>`).join('')}</tbody></table></section>`;
}
const IBF = [['grasa_pct', 'Grasa corporal', ' %', -1], ['masa_grasa', 'Masa grasa', ' kg', -1], ['musculo', 'Músculo esquelético', ' kg', 1], ['agua', 'Agua corporal', ' kg', 0], ['visceral', 'Grasa visceral', '', -1], ['basal', 'Metabolismo basal', ' kcal', 0]];
function inbodyCard() {
  const ib = S.inbody.slice().sort((a, b) => a.fecha < b.fecha ? 1 : -1), a = ib[0], b = ib[1];
  if (!a) return '';
  return `<section class="card"><div class="ch"><h2>InBody · ${dateLbl(a.fecha)}</h2><span class="r">${b ? 'vs ' + dateLbl(b.fecha) : ''}${ib.length > 1 ? ` · <a data-a="inbodyHist">${ib.length} registros</a>` : ''}</span></div><div class="grid2">
    ${IBF.map(([k, l, u, good]) => { if (a[k] == null) return ''; const d = b && b[k] != null ? a[k] - b[k] : null; const cls = d == null || Math.abs(d) < 0.05 || !good ? 'mu' : (d * good > 0 ? 'ok' : 'bad');
      return `<div class="tile"><div class="l">${l}</div><div class="row" style="justify-content:space-between"><span class="v">${k === 'visceral' ? 'nivel ' : ''}${k === 'basal' ? fmt(a[k]) : f1(a[k])}${k === 'visceral' ? '' : u}</span>${d != null ? `<span class="xs ${cls}">${d > 0 ? '+' : d < 0 ? '−' : ''}${k === 'basal' ? fmt(Math.abs(d)) : f1(Math.abs(d))}</span>` : ''}</div></div>`; }).join('')}</div></section>`;
}
function weightLog() {
  const ws = wsorted().slice(-6).reverse(); if (!ws.length) return '';
  return `<section class="card"><div class="ch"><h2>Últimas mediciones</h2></div><div class="list">${ws.map(w => `<div class="li"><span class="sp sm">${dateLbl(iso(new Date(w.ts)))} · ${hhmm(w.ts)} <span class="mu">· ${w.fuente}</span></span><b>${f1(w.kg)} kg</b><button class="x" data-a="delW" data-id="${w.id}" aria-label="Borrar">×</button></div>`).join('')}</div></section>`;
}
function inbodySheet(v = {}) {
  sheet(`<div class="row"><h3 class="sp">InBody</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    ${v._foto ? '<div class="sm mu">Leído de la foto. Revisá que coincida con la hoja antes de guardar.</div>' : ''}
    <div class="grid2"><label class="fl">Fecha<input class="in" id="ib-fecha" type="date" value="${esc(v.fecha || todayS())}"></label><label class="fl">Peso (kg)<input class="in" id="ib-peso" type="number" inputmode="decimal" value="${v.peso ?? ''}"></label>
    ${IBF.map(([k, l, u]) => `<label class="fl">${l}${u ? ' (' + u.trim() + ')' : ''}<input class="in" id="ib-${k}" type="number" inputmode="decimal" value="${v[k] ?? ''}"></label>`).join('')}</div>
    <button class="btn full" data-a="saveInbody">Guardar InBody</button>`);
}
function pesoSheet() {
  const now = new Date(); const loc = new Date(now - now.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  sheet(`<div class="row"><h3 class="sp">Peso a mano</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    <div class="grid2"><label class="fl">Kg<input class="in" id="pw-kg" type="number" inputmode="decimal" step="0.1" value="${latestW()?.kg ?? ''}"></label><label class="fl">Fecha y hora<input class="in" id="pw-ts" type="datetime-local" value="${loc}"></label></div>
    <button class="btn full" data-a="savePeso">Guardar</button>`, w => setTimeout(() => w.querySelector('#pw-kg').select(), 50));
}
function renphoSheet() {
  const url = `${C.supabaseUrl}/functions/v1/peso?token=${S.prof?.renpho_token || ''}&kg=`;
  sheet(`<div class="row"><h3 class="sp">Balanza Renpho</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    <div class="sm i2">Renpho no tiene una conexión abierta para apps, pero manda cada pesada a <b>Apple Salud</b>. Un Atajo de iPhone puede leer el peso de Salud y mandarlo acá solo, cada mañana.</div>
    <ol class="sm i2" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:3px">
      <li>En la app Renpho: Perfil → Apple Salud → activá <b>Peso</b>.</li>
      <li>En Atajos: nuevo atajo → <b>Buscar muestras de salud</b> (Peso, últimas 1, ordenadas por fecha).</li>
      <li><b>Obtener contenido de URL</b> con esta dirección y, al final, el valor de la muestra (en kg):</li></ol>
    <input class="in" readonly value="${esc(url)}" style="font-size:11px" onclick="this.select()">
    <div class="grid2"><button class="btn alt" data-a="copyUrl" data-url="${esc(url)}">Copiar dirección</button><button class="btn alt" data-a="rotToken">Cambiar token</button></div>
    <div class="sm i2">4. En Automatización: <b>Hora del día</b> (ej. 9:00, todos los días) → ejecutar el atajo, sin pedir confirmación.</div>
    <div class="xs mu">El token identifica tu cuenta: no lo compartas. Si se filtró, cambialo y actualizá el atajo. En Android no hay atajos: usá "Peso a mano".</div>`);
}

/* ---------- ENTRENO ---------- */
function vEntreno() {
  head('Entreno', `${dayLbl(todayS())}`, `<div class="seg"><button class="${lb() ? 'on' : ''}" data-a="unit" data-v="lb">lb</button><button class="${lb() ? '' : 'on'}" data-a="unit" data-v="kg">kg</button></div>`);
  const m = monday(todayS()), td = todayS();
  const week = [...Array(7)].map((_, i) => { const d = addDays(m, i); const ws = S.workouts.filter(w => iso(new Date(w.inicio)) === d && (w.fin || S.sets.some(s => s.workout_id === w.id)));
    const ab = n => n.replace(/^Upper/, 'Up').replace(/^Lower/, 'Lo').replace(/^Full body/, 'FB');
    return `<div class="${d === td ? 'today' : ws.length ? 'done' : ''}"><b>${DL[dOf(d).getDay()]}</b>${ws.length ? (ws[0].fin ? '✓ ' : '') + esc(ab(ws[0].nombre)) : d === td && S.cur ? esc(ab(S.cur.nombre)) : '—'}</div>`; }).join('');
  const nw = S.workouts.filter(w => iso(new Date(w.inicio)) >= m && (w.fin || S.sets.some(s => s.workout_id === w.id))).length;
  const top = `<section class="card"><div class="ch"><h2>Semana · ${nw} ${nw === 1 ? 'entreno' : 'entrenos'}</h2><a class="r" data-a="go" data-v="rutinas">Editar rutinas</a></div><div class="week">${week}</div></section>`;
  if (S.cur) return top + curHtml();
  if (!S.routines.length) return top + plansHtml();
  const r = todayRoutine();
  const others = S.routines.slice().sort((a, b) => a.orden - b.orden);
  return top + `<section class="card hl"><div class="ch"><h2>Hoy toca · ${esc(r.nombre)}</h2><span class="r">${r.items.length} ejercicios</span></div><div class="list">${r.items.map(it => { const ls = lastSessionSets(it.ej); const best = ls.reduce((a, s) => Math.max(a, +s.kg), 0);
      return `<div class="li"><div class="sp"><div class="nm">${esc(it.ej)}</div><div class="de">${it.series} × ${it.reps}${best ? ' · última: ' + wTxt(best).replace(/<\/?b>/g, '') : ''}</div></div></div>`; }).join('')}</div>
    <button class="btn full" style="margin-top:8px" data-a="startR" data-id="${r.id}">Empezar ${esc(r.nombre)}</button></section>
    <section class="card"><div class="ch"><h2>Otra rutina</h2></div><div class="row" style="flex-wrap:wrap;gap:6px">${others.map(o => `<button class="chip" data-a="startR" data-id="${o.id}">${esc(o.nombre)}</button>`).join('')}<button class="chip" data-a="startFree">Sesión libre</button></div></section>` + histHtml();
}
function plansHtml() {
  return `<section class="card hl"><div class="ch"><h2>Elegí un plan para empezar</h2></div><div class="sm mu" style="margin-bottom:6px">Se copia a tus rutinas y después lo editás como quieras.</div><div class="list">${window.PF_PLANES.map(p => `<div class="li"><div class="sp"><div class="nm">${esc(p.nombre)}</div><div class="de">${esc(p.desc)}</div></div><button class="btn sm" data-a="usePlan" data-id="${p.id}">Usar</button></div>`).join('')}</div>
    <button class="btn alt full" style="margin-top:8px" data-a="newRoutine">Crear rutina desde cero</button></section>` + histHtml();
}
function histHtml() {
  const ws = S.workouts.filter(w => w.fin).sort((a, b) => a.inicio < b.inicio ? 1 : -1).slice(0, 5);
  if (!ws.length) return '';
  return `<section class="card"><div class="ch"><h2>Últimas sesiones</h2></div><div class="list">${ws.map(w => { const ss = S.sets.filter(s => s.workout_id === w.id); const vol = ss.reduce((a, s) => a + s.kg * s.reps, 0); const min = Math.round((new Date(w.fin) - new Date(w.inicio)) / 6e4);
    return `<div class="li"><div class="sp"><div class="nm">${esc(w.nombre)}</div><div class="de">${dayLbl(iso(new Date(w.inicio)))} · ${min} min · ${ss.length} series · ${fmt(toU(vol))} ${uL()} de volumen</div></div></div>`; }).join('')}</div></section>`;
}
function curHtml() {
  const c = S.cur, ss = S.sets.filter(s => s.workout_id === c.id);
  const it = c.items[c.sel] || c.items[0];
  const rows = c.items.map((x, i) => {
    const mine = ss.filter(s => s.ej === x.ej), ls = lastSessionSets(x.ej, c.id);
    const lastTop = ls.reduce((a, s) => Math.max(a, +s.kg), 0), nowTop = mine.reduce((a, s) => Math.max(a, +s.kg), 0);
    const ref = nowTop || lastTop; const dlt = nowTop && lastTop ? toU(nowTop) - toU(lastTop) : null;
    const n = Math.max(x.series, mine.length);
    return `<div class="li ex ${i === c.sel ? 'sel' : ''}" data-a="selEx" data-i="${i}" style="cursor:pointer"><div class="sp"><div class="nm">${esc(x.ej)}</div><div class="de">${x.series} × ${x.reps}${ref ? ' · ' + wTxt(ref) : ''}${dlt != null ? (dlt === 0 ? ' · igual' : ` · ${dlt > 0 ? '+' : '−'}${fmt(Math.abs(dlt), lb() ? 0 : 1)} ${uL()} vs última`) : lastTop && !nowTop ? ' · última vez' : ''}</div></div>
      <div class="setc">${[...Array(n)].map((_, k) => `<i class="${k < mine.length ? 'on' : ''}">${k + 1}</i>`).join('')}</div>${!mine.length ? `<button class="x" data-a="rmEx" data-i="${i}" aria-label="Quitar ejercicio">×</button>` : ''}</div>`;
  }).join('');
  const done = it ? ss.filter(s => s.ej === it.ej).length : 0;
  const vol = ss.reduce((a, s) => a + s.kg * s.reps, 0);
  return `<section class="card hl"><div class="row"><div class="sp"><h2 style="margin:0;font-size:14px">${esc(c.nombre)} · en curso</h2><div class="xs mu"><span id="t-el"></span> · ${ss.length} series · ${fmt(toU(vol))} ${uL()}</div></div><div id="t-rest" style="font-size:20px;font-weight:700;color:var(--acc)"></div></div>
    <div class="list" style="margin-top:6px">${rows || '<div class="empty">Agregá un ejercicio.</div>'}</div>
    <button class="btn ghost" style="margin-top:4px" data-a="addEx">+ Ejercicio</button></section>
    ${it ? `<section class="card" style="position:sticky;bottom:calc(var(--nav) + 8px + env(safe-area-inset-bottom));z-index:3;box-shadow:0 -8px 24px rgba(10,13,18,.9)"><div class="row"><span class="sp sm i2">Serie ${done + 1} · <b style="color:var(--ink)">${esc(it.ej)}</b></span>
      <div class="step"><button data-a="cw" data-n="-1" aria-label="Menos peso">−</button><input type="number" inputmode="decimal" value="${c.w ?? ''}" data-in="cw" aria-label="Peso"><span class="u">${uL()}</span><button data-a="cw" data-n="1" aria-label="Más peso">+</button></div>
      <div class="step"><button data-a="cr" data-n="-1" aria-label="Menos reps">−</button><input type="number" inputmode="numeric" value="${c.r ?? ''}" data-in="cr" aria-label="Repeticiones" style="width:34px"><button data-a="cr" data-n="1" aria-label="Más reps">+</button></div></div>
      <button class="btn full" style="margin-top:8px" data-a="setDone">✓ Serie hecha · descanso ${c.restS || 90} s</button></section>` : ''}
    <div class="grid2"><button class="btn danger" data-a="cancelW">Cancelar sesión</button><button class="btn alt" data-a="finishW">Terminar</button></div>`;
}
function preload() {
  const c = S.cur; const it = c.items[c.sel]; if (!it) return;
  const mine = S.sets.filter(s => s.workout_id === c.id && s.ej === it.ej).sort((a, b) => a.n - b.n);
  const ls = lastSessionSets(it.ej, c.id);
  const src = mine[mine.length - 1] || ls[mine.length] || ls[ls.length - 1];
  c.w = src ? toU(+src.kg) : ''; c.r = src ? src.reps : (parseInt(it.reps) || '');
  saveCur();
}
const saveCur = () => { try { S.cur ? localStorage.setItem('pf_cur', JSON.stringify(S.cur)) : localStorage.removeItem('pf_cur'); } catch (e) { /* sin almacenamiento */ } };
let timer = null;
function tick() {
  clearInterval(timer);
  if (!S.cur || S.view !== 'entreno') return;
  const up = () => {
    const el = $('t-el'), rs = $('t-rest'); if (!el) return clearInterval(timer);
    const s = Math.floor((Date.now() - new Date(S.cur.inicio)) / 1000); el.textContent = `${Math.floor(s / 60)} min`;
    const left = Math.ceil(((S.cur.restUntil || 0) - Date.now()) / 1000);
    rs.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
    if (left === 0 && S.cur.restUntil) { S.cur.restUntil = 0; navigator.vibrate && navigator.vibrate([200, 100, 200]); }
  };
  up(); timer = setInterval(up, 1000);
}
async function startWorkout(r) {
  if (S.cur) return go('entreno');
  const { data, error } = await sb.from('workouts').insert({ routine_id: r?.id || null, nombre: r?.nombre || 'Sesión libre' }).select().single();
  if (await dbErr(error, 'No se pudo empezar')) return;
  S.workouts.push(data);
  S.cur = { id: data.id, routine_id: data.routine_id, nombre: data.nombre, inicio: data.inicio, items: r ? JSON.parse(JSON.stringify(r.items)) : [], sel: 0, restS: 90 };
  preload(); go('entreno');
}
/* Series sin conexión: quedan en el móvil y se reenvían al volver la red. */
const queue = () => { try { return JSON.parse(localStorage.getItem('pf_q') || '[]'); } catch (e) { return []; } };
const setQueue = q => { try { localStorage.setItem('pf_q', JSON.stringify(q)); } catch (e) { /* sin almacenamiento */ } };
async function flushQueue() {
  const q = queue(); if (!q.length || !sb) return;
  const { error } = await sb.from('sets').upsert(q.map(({ pend, ...s }) => s), { onConflict: 'id', ignoreDuplicates: true });
  if (!error) { setQueue([]); S.sets.forEach(s => delete s.pend); if (S.view === 'entreno') render(); }
}
window.addEventListener('online', flushQueue);

/* ---------- RUTINAS ---------- */
function vRutinas() {
  head('Rutinas', 'tus días de entreno', `<button class="btn sm" data-a="newRoutine">+ Rutina</button>`, 'entreno');
  const rs = S.routines.slice().sort((a, b) => a.orden - b.orden);
  if (!rs.length) return plansHtml();
  return rs.map(r => `<section class="card"><div class="row"><input class="in sp" style="height:32px;font-weight:600" value="${esc(r.nombre)}" data-in="rName" data-id="${r.id}">
      <select class="in" style="height:32px;width:auto;padding:0 6px" data-ch="rDia" data-id="${r.id}" aria-label="Día fijo"><option value="">Rotación</option>${DIA.map((d, i) => `<option value="${i}" ${r.dia === i ? 'selected' : ''}>${d}</option>`).join('')}</select></div>
    <div class="list" style="margin-top:6px">${r.items.map((it, i) => `<div class="li"><span class="sp nm">${esc(it.ej)}</span>
      <div class="step"><button data-a="rIt" data-id="${r.id}" data-i="${i}" data-k="series" data-n="-1">−</button><input value="${it.series}" readonly style="width:22px"><button data-a="rIt" data-id="${r.id}" data-i="${i}" data-k="series" data-n="1">+</button></div><span class="xs mu">×</span>
      <div class="step"><button data-a="rIt" data-id="${r.id}" data-i="${i}" data-k="reps" data-n="-1">−</button><input value="${esc(it.reps)}" readonly style="width:26px"><button data-a="rIt" data-id="${r.id}" data-i="${i}" data-k="reps" data-n="1">+</button></div>
      <button class="x" data-a="rRm" data-id="${r.id}" data-i="${i}" aria-label="Quitar">×</button></div>`).join('')}</div>
    <div class="row" style="justify-content:space-between;margin-top:6px"><button class="btn ghost" data-a="rAdd" data-id="${r.id}">+ Ejercicio</button><button class="btn ghost" style="color:var(--bad)" data-a="rDel" data-id="${r.id}">Borrar rutina</button></div></section>`).join('')
    + `<div class="xs mu">Los cambios se guardan solos. "Rotación": la app propone la siguiente a la última que hiciste; con un día fijo, la propone ese día.</div>`;
}
let rSaveT = {};
function saveRoutineSoon(r) { clearTimeout(rSaveT[r.id]); rSaveT[r.id] = setTimeout(async () => { const { error } = await sb.from('routines').update({ nombre: r.nombre, dia: r.dia, items: r.items }).eq('id', r.id); dbErr(error); }, 600); }
function exSheet(onPick) {
  const recent = [...new Set(S.sets.slice().sort((a, b) => a.ts < b.ts ? 1 : -1).map(s => s.ej))].slice(0, 8);
  sheet(`<div class="row"><h3 class="sp">Agregar ejercicio</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div><input class="in" id="ex-q" placeholder="Buscar o escribir uno nuevo" autocomplete="off"><div id="ex-l" class="list"></div>`, w => {
    const q = w.querySelector('#ex-q'), l = w.querySelector('#ex-l');
    const draw = () => {
      const v = norm(q.value.trim());
      const all = Object.entries(window.PF_EJ).flatMap(([g, xs]) => xs.map(x => [g, x]));
      const list = v ? all.filter(([g, x]) => norm(x + ' ' + g).includes(v)) : recent.map(x => ['Reciente', x]).concat(all);
      l.innerHTML = (v && !all.some(([, x]) => norm(x) === v) ? `<button class="li" data-pick="${esc(q.value.trim())}"><span class="sp nm">+ Crear “${esc(q.value.trim())}”</span></button>` : '') +
        list.slice(0, 60).map(([g, x]) => `<button class="li" data-pick="${esc(x)}"><span class="sp nm">${esc(x)}</span><span class="xs mu">${esc(g)}</span></button>`).join('');
    };
    l.onclick = e => { const b = e.target.closest('[data-pick]'); if (b) { closeSheet(); onPick(b.dataset.pick); } };
    q.oninput = draw; draw();
  });
}

/* ---------- PERFIL ---------- */
function vPerfil() {
  const tabs = `<div class="seg wide">${[['cuerpo', 'Cuerpo'], ['objetivos', 'Objetivos'], ['ajustes', 'Ajustes']].map(([k, l]) => `<button class="${S.ptab === k ? 'on' : ''}" data-a="ptab" data-v="${k}">${l}</button>`).join('')}</div>`;
  if (S.ptab === 'cuerpo') return tabs + vCuerpo();
  if (S.ptab === 'ajustes') { head('Ajustes', esc(S.user?.email || '')); return tabs + vAjustes(); }
  head('Objetivos', 'kcal, macros y lo que no te gusta');
  return tabs + vObjetivos();
}
function vAjustes() {
  const p = S.prof || {};
  return `<section class="card cmp"><div class="ch"><h2>Datos</h2></div><div class="grid2">
      <label class="fl">Nombre<input class="in" id="aj-nombre" value="${esc(p.nombre)}"></label><label class="fl">Altura (cm)<input class="in" id="aj-altura" type="number" inputmode="numeric" value="${p.altura ?? ''}"></label></div>
      <button class="btn alt full" style="margin-top:8px" data-a="saveAj">Guardar</button></section>
    <section class="card cmp row"><div class="sp"><b>Pesos del gimnasio</b><div class="xs mu">Cómo ves los pesos en Entreno</div></div><div class="seg"><button class="${lb() ? 'on' : ''}" data-a="unit" data-v="lb">lb</button><button class="${lb() ? '' : 'on'}" data-a="unit" data-v="kg">kg</button></div></section>
    <section class="card cmp row"><div class="sp"><b>Balanza Renpho</b><div class="xs mu">Peso automático con un Atajo de iPhone</div></div><button class="btn alt sm" data-a="renpho">Configurar</button></section>
    <section class="card cmp"><div class="ch"><h2>Cuenta</h2><span class="r">${esc(S.user?.email || '')}</span></div><div class="grid2"><button class="btn alt" data-a="chPass">Cambiar contraseña</button><button class="btn danger" data-a="logout">Cerrar sesión</button></div></section>`;
}
function vObjetivos() {
  const p = S.prof || {}, cg = calcGoals(), has = 'objetivo' in p;
  const calc = !has ? `<div class="sm warn">Para calcular objetivos y guardar lo que no te gusta, ejecutá <code>supabase/migrations/004_objetivos.sql</code> en Supabase.</div>` : !cg ? '<div class="sm mu">Cargá tu peso o un InBody para calcular.</div>' : `
    <div class="calc">
      <div class="cr"><span>Metabolismo basal</span><b>${fmt(cg.bmr)} kcal</b><small>${esc(cg.bmrSrc)}${cg.ib ? ' · ' + dateLbl(cg.ib.fecha) : ''}</small></div>
      ${cg.magra ? `<div class="cr"><span>Masa magra</span><b>${f1(cg.magra)} kg</b><small>${f1(cg.peso)} kg con ${f1(cg.grasa)} % de grasa</small></div>` : ''}
      <div class="cr"><span>Gasto diario</span><b>${fmt(cg.gasto)} kcal</b><small>${cg.medido ? 'medido con tu peso y lo que registraste (más fiable que la fórmula)' : `basal × ${fmt(cg.f, 3)} por actividad`}</small></div>
      <div class="cr"><span>${cg.obj === 'perder' ? `Déficit ${p.deficit ?? 20} %` : cg.obj === 'ganar' ? 'Superávit 10 %' : 'Mantenimiento'}</span><b>${fmt(cg.kcal)} kcal</b><small>${cg.obj === 'perder' ? `≈ ${f1((cg.gasto - cg.kcal) * 7 / 7700)} kg menos por semana` : ''}</small></div>
    </div>
    <div class="grid4"><div class="tile"><div class="l">kcal</div><div class="v">${fmt(cg.kcal)}</div></div><div class="tile"><div class="l cp">Proteína</div><div class="v">${cg.prot} g</div></div><div class="tile"><div class="l cc">Carbos</div><div class="v">${cg.carb} g</div></div><div class="tile"><div class="l cg">Grasa</div><div class="v">${cg.gr} g</div></div></div>
    <div class="xs mu">Proteína: ${cg.magra ? `${cg.obj === 'perder' ? '2,3' : '2'} g por kg de masa magra` : '1,8 g por kg'}. Grasa: 25 % de las kcal (mínimo 0,6 g/kg). Carbos: el resto.</div>
    ${cg.bajoBasal ? '<div class="sm warn">Queda por debajo de tu metabolismo basal: sirve un tiempo, pero no conviene sostenerlo meses. Probá un déficit menor.</div>' : ''}
    <button class="btn full" data-a="applyCalc">Usar estos objetivos</button>`;
  return `<section class="card cmp"><div class="ch"><h2>Objetivo</h2><span class="r">la base del plan semanal</span></div>
      ${has ? `<div class="seg wide" style="margin-bottom:8px">${OBJ.map(([k, l]) => `<button class="${(p.objetivo || 'perder') === k ? 'on' : ''}" data-a="setObj" data-v="${k}">${l}</button>`).join('')}</div>
      <label class="fl">Actividad<select class="in" data-ch="setAct">${ACT.map(([k, l, d]) => `<option value="${k}" ${(p.actividad || 'ligera') === k ? 'selected' : ''}>${l} · ${d}</option>`).join('')}</select></label>
      ${(p.objetivo || 'perder') === 'perder' ? `<div class="fl" style="margin-top:8px">Déficit<div class="seg wide">${[[15, 'Suave'], [20, 'Moderado'], [25, 'Fuerte']].map(([v, l]) => `<button class="${(p.deficit ?? 20) === v ? 'on' : ''}" data-a="setDef" data-v="${v}">${l} · ${v} %</button>`).join('')}</div></div>` : ''}` : ''}
      <div class="ch" style="margin-top:10px"><h2>Cálculo sugerido</h2></div>${calc}</section>
    <section class="card cmp"><div class="ch"><h2>Tus objetivos actuales</h2><span class="r">editables a mano</span></div><div class="grid2">
      <label class="fl">kcal por día<input class="in" id="pf-kcal" type="number" inputmode="numeric" value="${p.kcal}"></label><label class="fl">Proteína (g/día)<input class="in" id="pf-prot" type="number" inputmode="numeric" value="${p.prot}"></label>
      <label class="fl">% carbohidratos<input class="in" id="pf-pct_c" type="number" inputmode="numeric" value="${p.pct_c}"></label><label class="fl">% grasa<input class="in" id="pf-pct_g" type="number" inputmode="numeric" value="${p.pct_g}"></label>
      <label class="fl">Peso objetivo (kg)<input class="in" id="pf-peso_obj" type="number" inputmode="decimal" value="${p.peso_obj ?? ''}"></label></div>
      <div class="xs mu" style="margin-top:6px">Con ${fmt(p.kcal)} kcal: carbohidratos ${goals().c} g y grasa ${goals().g} g por día.</div>
      <button class="btn full" style="margin-top:10px" data-a="saveProf">Guardar</button></section>
    <section class="card cmp"><div class="ch"><h2>No me gusta</h2><span class="r">el plan no los usa</span></div>
      <div class="dl">${dislikes().map((t, i) => `<span class="dk">${esc(t)}<button data-a="dislikeRm" data-i="${i}" aria-label="Quitar ${esc(t)}">×</button></span>`).join('') || '<span class="sm mu">Nada todavía. También te lo pregunto cuando quitás un ingrediente de un plato.</span>'}</div>
      <div class="row" style="margin-top:8px"><input class="in sp" id="dl-in" placeholder="Ej. brócoli, atún, champiñones" style="height:36px" ${has ? '' : 'disabled'}><button class="btn alt sm" style="height:36px" data-a="dislikeAddIn" ${has ? '' : 'disabled'}>Agregar</button></div></section>
`;
}

/* ---------- generar el plan semanal ---------- */
const SHARE = { desayuno: 0.25, almuerzo: 0.35, merienda: 0.12, cena: 0.28 };
function genWeek(days, moms) {
  const G = goals(), H = momHist(), uses = {}, last = {}, out = [];
  const ok = S.dishes.filter(d => !dislikeIn(d) && d.items.length);
  const fam = d => d.grupo || d.id;
  const cands = {};
  moms.forEach(k => { let c = ok.filter(d => fitsMom(d, k, H)); if (!c.length) c = ok.filter(d => !d.momento && !H[fam(d)]); cands[k] = c; });
  out.missing = moms.filter(k => !cands[k].length);
  moms = moms.filter(k => cands[k].length); if (!moms.length) return out;
  const share = moms.reduce((a, k) => a + SHARE[k], 0);
  days.forEach(dia => {
    const mh = moms.filter(k => placeOf(dia, k) === 'casa'); if (!mh.length) return;
    const frac = mh.reduce((a, k) => a + SHARE[k], 0) / share;
    const opts = mh.map(k => {
      const tgt = G.kcal * SHARE[k] / share;
      return cands[k].map(d => { const t = tot(d.items); const por = PORC.reduce((b, v) => Math.abs(t.kcal * v - tgt) < Math.abs(t.kcal * b - tgt) ? v : b, 1);
        const rep = (uses[fam(d)] || 0) * 0.35 + (last[k] === fam(d) ? 1 : 0);
        return { k, d, por, t: tot(d.items, por), sc: Math.abs(t.kcal * por - tgt) / tgt + rep - Math.min(1, t.p * por / (G.p * SHARE[k] / share)) * 0.4 };
      }).sort((a, b) => a.sc - b.sc).slice(0, 6);
    });
    let best = null;
    const walk = (i, pick) => {
      if (i === opts.length) {
        const T = pick.reduce((a, o) => ({ kcal: a.kcal + o.t.kcal, p: a.p + o.t.p, g: a.g + o.t.g }), { kcal: 0, p: 0, g: 0 });
        const fams = pick.map(o => fam(o.d)); const dup = fams.length - new Set(fams).size;
        const sc = Math.abs(T.kcal - G.kcal * frac) / (G.kcal * frac) * 3 + Math.max(0, G.p * frac - T.p) / (G.p * frac) * 4 + Math.max(0, T.g - G.g * frac * 1.15) / (G.g * frac) * 1.5 + dup * 1.5 + pick.reduce((a, o) => a + (uses[fam(o.d)] || 0) * 0.3 + (last[o.k] === fam(o.d) ? 0.8 : 0), 0);
        if (!best || sc < best.sc) best = { sc, pick: pick.slice() }; return;
      }
      for (const o of opts[i]) { pick.push(o); walk(i + 1, pick); pick.pop(); }
    };
    walk(0, []);
    best.pick.forEach(o => { uses[fam(o.d)] = (uses[fam(o.d)] || 0) + 1; last[o.k] = fam(o.d); out.push({ dia, ...o }); });
  });
  return out;
}
function genSheet() {
  if (!S.planOk) return toast('Primero ejecutá 003_plan.sql en Supabase', true);
  const G = goals(), ok = S.dishes.filter(d => !dislikeIn(d)).length;
  sheet(`<div class="row"><h3 class="sp">Generar plan semanal</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    <div class="tile"><div class="l">Objetivo por día · <a data-a="perfil">ajustar</a></div><div class="sm"><b>${fmt(G.kcal)} kcal</b> · P ${G.p} g · C ${G.c} g · G ${G.g} g</div></div>
    <div class="sm i2">Solo llena las comidas que hacés en casa según <b>Tus hábitos</b>; en las de trabajo o fuera deja reservada su parte de kcal. Usa tus ${ok} platos${dislikes().length ? ` (sin los que llevan ${esc(dislikes().join(', '))})` : ''}, ajusta la porción de cada uno para acercarse a las kcal del día, prioriza la proteína y evita repetir el mismo plato seguido.</div>
    ${ok < 6 ? `<div class="sm warn">Con ${ok} platos se van a repetir mucho. Guardá más platos para tener variedad.</div>` : ''}
    <label class="fl">Días<select class="in" id="gn-d"><option value="all">Toda la semana (reemplaza el plan)</option><option value="lv">Lunes a viernes</option><option value="empty">Solo los días vacíos</option></select></label>
    <div class="fl">Comidas<div class="days pick" style="grid-template-columns:repeat(4,1fr)">${['desayuno', 'almuerzo', 'merienda', 'cena'].map(k => `<label><input type="checkbox" value="${k}" checked><span><b>${momL(k)}</b><small>${Math.round(SHARE[k] * 100)} %</small></span></label>`).join('')}</div></div>
    <button class="btn full" data-a="genDo">Generar</button>`);
}
async function saveObj() { const { error } = await sb.from('profiles').update({ objetivo: S.prof.objetivo, actividad: S.prof.actividad, deficit: S.prof.deficit }).eq('user_id', S.user.id); dbErr(error); }
async function saveDislikes(l) { const { data, error } = await sb.from('profiles').update({ no_gusta: l }).eq('user_id', S.user.id).select().single(); if (await dbErr(error, /no_gusta/.test(error?.message || '') ? 'Falta ejecutar 004_objetivos.sql' : undefined)) return false; S.prof = data; render(); return true; }
async function addDislike(t) { if (dislikes().map(norm).includes(norm(t))) return; if (await saveDislikes(dislikes().concat(t))) { const n = S.dishes.filter(d => dislikeIn(d)).length; toast(`${t} en "No me gusta"${n ? ` · ${n} ${n === 1 ? 'plato lo lleva' : 'platos lo llevan'}` : ''}`); } }
function dislikeSheet(t) {
  sheet(`<div class="row"><h3 class="sp">¿Agregar a “No me gusta”?</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
    <div class="sm i2">El plan semanal no va a usar platos que lo lleven, y las ideas tampoco. Podés acortarlo para que abarque más (ej. “brócoli” en vez de “brócoli al vapor”).</div>
    <input class="in" id="dk-v" value="${esc(t)}"><div class="grid2"><button class="btn alt" data-a="closeSheet">No, solo esta vez</button><button class="btn" data-a="dislikeSave">Sí, no me gusta</button></div>`);
}
/* ---------- acciones ---------- */
const A = {
  tab: el => { const v = el.dataset.v || el.dataset.tab; if (v === 'comidas') S.q = ''; go(v); if (v === 'foto' && !S.foto) A.pickPhoto(); },
  go: el => { const v = el.dataset.v; if (S.view === 'editor' || (S.view === 'foto' && v === 'hoy')) return cancelDraft(); go(v); },
  perfil: () => { S.ptab = 'objetivos'; go('perfil'); },
  ptab: el => { S.ptab = el.dataset.v; render(); window.scrollTo(0, 0); },
  saveAj: async () => { const n = $('aj-altura').value.trim(); const { data, error } = await sb.from('profiles').update({ nombre: $('aj-nombre').value.trim(), altura: n === '' ? null : +n }).eq('user_id', S.user.id).select().single(); if (await dbErr(error)) return; S.prof = data; toast('Guardado'); render(); },
  closeSheet,
  planDay: el => { S.ctab = 'plan'; S.pday = +el.dataset.v; go('comidas'); },
  setPlace: async el => {
    if (!('habitos' in (S.prof || {}))) return toast('Falta ejecutar 005_habitos.sql en Supabase', true);
    const d = el.dataset.d, k = el.dataset.m, cur = placeOf(+d, k), nx = PLACES[(PLACES.findIndex(x => x[0] === cur) + 1) % PLACES.length][0];
    const h = JSON.parse(JSON.stringify(S.prof.habitos || {})); h[d] = h[d] || {}; if (nx === 'casa') delete h[d][k]; else h[d][k] = nx; if (!Object.keys(h[d]).length) delete h[d];
    S.prof.habitos = h; render(); const { error } = await sb.from('profiles').update({ habitos: h }).eq('user_id', S.user.id); dbErr(error);
  },
  placeLV: async () => {
    if (!('habitos' in (S.prof || {}))) return toast('Falta ejecutar 005_habitos.sql en Supabase', true);
    const h = JSON.parse(JSON.stringify(S.prof.habitos || {})); [1, 2, 3, 4, 5].forEach(d => { h[d] = h[d] || {}; h[d].almuerzo = 'trabajo'; });
    S.prof.habitos = h; render(); const { error } = await sb.from('profiles').update({ habitos: h }).eq('user_id', S.user.id); if (!(await dbErr(error))) toast('Lunes a viernes: almuerzo en el trabajo');
  },
  setDay: el => { const d = el.dataset.v; if (d > todayS()) return; S.day = d; if (S.mealsFrom && d < S.mealsFrom) loadMeals(addDays(d, -30)).then(render); render(); },
  day: el => { const n = +el.dataset.n, d = addDays(S.day, n); if (d > todayS()) return; S.day = d; if (d < S.mealsFrom) loadMeals(addDays(d, -30)).then(render); render(); },
  filt: el => { S.filt = el.dataset.v; render(); },
  addTo: el => { S.momento = el.dataset.m; S.q = ''; S.ctab = 'platos'; go('comidas'); },
  genSheet,
  genDo: async () => {
    const mode = $('gn-d').value, moms = [...document.querySelectorAll('#sheet .pick input:checked')].map(i => i.value);
    if (!moms.length) return toast('Elegí al menos una comida', true);
    let days = mode === 'lv' ? [1, 2, 3, 4, 5] : DOW.slice(); if (mode === 'empty') days = days.filter(d => !planOf(d).length);
    if (!days.length) return toast('No hay días vacíos', true);
    const gen = genWeek(days, moms); if (!gen.length) return toast('No encontré platos que encajen. Guardá más platos o revisá "No me gusta".', true);
    const prev = S.plan.filter(p => days.includes(p.dia) && moms.includes(p.momento));
    if (prev.length) { const { error } = await sb.from('plan').delete().in('id', prev.map(p => p.id)); if (await dbErr(error)) return; }
    const rows = gen.map((o, i) => ({ dia: o.dia, momento: o.k, dish_id: o.d.id, porcion: o.por, orden: 0 }));
    const { data, error } = await sb.from('plan').insert(rows).select(); if (await dbErr(error)) return;
    S.plan = S.plan.filter(p => !prev.includes(p)).concat(data); closeSheet(); S.ctab = 'plan'; if (S.pday == null) S.pday = new Date().getDay(); go('comidas');
    toast(`Plan generado: ${days.length} ${days.length === 1 ? 'día' : 'días'}${gen.missing.length ? ` · sin platos para ${gen.missing.map(momL).join(' y ').toLowerCase()}` : ''}`, false, ['Deshacer', async () => {
      await sb.from('plan').delete().in('id', data.map(p => p.id)); let back = [];
      if (prev.length) { const r = await sb.from('plan').insert(prev).select(); back = r.data || []; }
      S.plan = S.plan.filter(p => !data.some(x => x.id === p.id)).concat(back); render(); }]);
  },
  setObj: el => { S.prof.objetivo = el.dataset.v; saveObj(); render(); },
  setDef: el => { S.prof.deficit = +el.dataset.v; saveObj(); render(); },
  applyCalc: async () => { const cg = calcGoals(); if (!cg) return; const row = { kcal: cg.kcal, prot: cg.prot, pct_g: Math.round(cg.gr * 9 / cg.kcal * 100), pct_c: Math.round(cg.carb * 4 / cg.kcal * 100) }; row.pct_p = Math.max(0, 100 - row.pct_g - row.pct_c);
    const { data, error } = await sb.from('profiles').update(row).eq('user_id', S.user.id).select().single(); if (await dbErr(error)) return; S.prof = data; toast(`Objetivos: ${fmt(cg.kcal)} kcal · P ${cg.prot} · C ${cg.carb} · G ${cg.gr}`); render(); },
  dislikeAddIn: () => { const v = $('dl-in').value.trim(); if (v) addDislike(v); },
  dislikeRm: async el => { const l = dislikes().slice(); l.splice(+el.dataset.i, 1); await saveDislikes(l); },
  dislikeSave: () => { const v = $('dk-v').value.trim(); closeSheet(); if (v) addDislike(v); },
  toPlan: () => { S.ctab = 'plan'; S.pday = dOf(S.day).getDay(); go('comidas'); },
  ctab: el => { S.ctab = el.dataset.v; if (S.ctab === 'plan' && S.pday == null) S.pday = new Date().getDay(); if (S.view !== 'comidas') go('comidas'); else { render(); window.scrollTo(0, 0); } },
  pday: el => { S.pday = +el.dataset.v; render(); },
  shopN: el => { S.shopN = +el.dataset.v; render(); },
  delMeal: async el => {
    const m = S.meals.find(x => x.id === el.dataset.id); if (!m) return;
    const { error } = await sb.from('meals').delete().eq('id', m.id); if (await dbErr(error, 'No se pudo borrar')) return;
    S.meals = S.meals.filter(x => x.id !== m.id); render();
    toast(`${m.nombre || 'Comida'} borrada`, false, ['Deshacer', async () => { const { data, error: e2 } = await sb.from('meals').insert(m).select().single(); if (await dbErr(e2, 'No se pudo recuperar')) return; S.meals.push(data); render(); }]);
  },
  openPlan: el => { const p = S.plan.find(x => x.id === el.dataset.id), d = p && dishOf(p.dish_id); if (d) openDraft({ dish_id: d.id, nombre: d.nombre, porcion: +p.porcion || 1, items: JSON.parse(JSON.stringify(d.items)), momento: el.dataset.m || p.momento }, 'hoy'); },
  logPlan: async el => {
    const p = S.plan.find(x => x.id === (el.dataset.id)), d = p && dishOf(el.dataset.d || p.dish_id); if (!d) return;
    const saved = await saveMeal({ fecha: S.day, momento: el.dataset.m || p.momento, nombre: d.nombre, dish_id: d.id, origen: 'plato', porcion: +p.porcion || 1, items: d.items });
    if (saved) { closeSheet(); toast(`${d.nombre} · ${fmt(mealT(saved).kcal)} kcal en ${momL(saved.momento)}`, false, ['Editar', () => openDraft({ ...JSON.parse(JSON.stringify(saved)), kind: 'meal' }, 'hoy')]); render(); }
  },
  planSwapSheet: el => {
    const p = S.plan.find(x => x.id === el.dataset.id), ds = p && dishOf(p.dish_id); if (!ds) return;
    const vs = variantsOf(ds), me = planT(p), por = +p.porcion || 1;
    sheet(`<div class="row"><h3 class="sp">¿Qué comiste?</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
      <div class="list">${vs.map(v => { const vt = tot(v.items, por); return `<div class="li"><div class="sp"><div class="nm">${esc(v.nombre)}${v.id === ds.id ? ' <span class="tag">plan</span>' : ''}</div><div class="de">${fmt(vt.kcal)} kcal · ${v.id === ds.id ? macs(vt) : deltaTxt(vt, me)}</div></div><button class="btn sm" data-a="logPlan" data-id="${p.id}" data-d="${v.id}">Comí esta</button></div>`; }).join('')}</div>
      <button class="btn alt full" data-a="openPlan" data-id="${p.id}">Cambiar ingredientes o gramos</button>`);
  },
  planAdd: el => {
    const m = el.dataset.m, dia = S.pday ?? new Date().getDay();
    sheet(`<div class="row"><h3 class="sp">${momL(m)} · ${DIAL[dia]}</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div><input class="in" id="pa-q" placeholder="Buscar plato" autocomplete="off"><div class="list" id="pa-l"></div>
      <button class="btn alt full" data-a="newDish">+ Plato nuevo</button>`, w => {
      const q = w.querySelector('#pa-q'), l = w.querySelector('#pa-l');
      const draw = () => { const v = norm(q.value.trim());
        const ds = S.dishes.filter(d => !v || norm(d.nombre + ' ' + d.items.map(i => i.nombre).join(' ')).includes(v)).sort((a, b) => (b.momento === m) - (a.momento === m) || b.usos - a.usos || a.nombre.localeCompare(b.nombre));
        l.innerHTML = ds.slice(0, 40).map(d => { const t = tot(d.items); return `<button class="li" data-a="planPick" data-id="${d.id}" data-m="${m}" data-dia="${dia}"><div class="sp"><div class="nm">${esc(d.nombre)}</div><div class="de">${fmt(t.kcal)} kcal · ${macs(t)}</div></div><span class="plus" aria-hidden="true">+</span></button>`; }).join('') || '<div class="empty">No hay platos. Creá uno con “Plato nuevo”.</div>'; };
      q.oninput = draw; draw();
    });
  },
  planPick: async el => {
    const row = { dia: +el.dataset.dia, momento: el.dataset.m, dish_id: el.dataset.id, porcion: 1, orden: S.plan.filter(p => p.dia === +el.dataset.dia && p.momento === el.dataset.m).length };
    const { data, error } = await sb.from('plan').insert(row).select().single(); if (await dbErr(error)) return;
    S.plan.push(data); closeSheet(); render();
  },
  planRm: async el => { const id = el.dataset.id; const p = S.plan.find(x => x.id === id); const { error } = await sb.from('plan').delete().eq('id', id); if (await dbErr(error, 'No se pudo quitar')) return; S.plan = S.plan.filter(x => x.id !== id); render();
    toast(`${dishOf(p.dish_id)?.nombre || 'Plato'} quitado del plan`, false, ['Deshacer', async () => { const { data, error: e2 } = await sb.from('plan').insert(p).select().single(); if (!(await dbErr(e2))) { S.plan.push(data); render(); } }]); },
  planPorc: async el => { const p = S.plan.find(x => x.id === el.dataset.id); const i = PORC.indexOf(+p.porcion); p.porcion = PORC[(i + 1) % PORC.length]; render(); const { error } = await sb.from('plan').update({ porcion: p.porcion }).eq('id', p.id); dbErr(error); },
  planVar: async el => { const p = S.plan.find(x => x.id === el.dataset.id); if (!p || p.dish_id === el.dataset.d) return; p.dish_id = el.dataset.d; render(); const { error } = await sb.from('plan').update({ dish_id: p.dish_id }).eq('id', p.id); dbErr(error); },
  copyDay: () => {
    const src = S.pday ?? new Date().getDay();
    sheet(`<div class="row"><h3 class="sp">Copiar ${DIAL[src].toLowerCase()} a…</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div>
      <div class="days pick">${DOW.filter(d => d !== src).map(d => `<label><input type="checkbox" value="${d}"><span><b>${DIA[d]}</b><small>${planOf(d).length ? planOf(d).length + ' platos' : 'vacío'}</small></span></label>`).join('')}</div>
      <div class="xs mu">Los días elegidos se reemplazan por una copia del ${DIAL[src].toLowerCase()}.</div><button class="btn full" data-a="copyDo">Copiar</button>`);
  },
  copyDo: async () => {
    const src = S.pday ?? new Date().getDay(), tgt = [...document.querySelectorAll('#sheet .pick input:checked')].map(i => +i.value);
    if (!tgt.length) return toast('Elegí al menos un día', true);
    const { error } = await sb.from('plan').delete().in('dia', tgt); if (await dbErr(error)) return;
    const rows = tgt.flatMap(d => planOf(src).map(p => ({ dia: d, momento: p.momento, dish_id: p.dish_id, porcion: p.porcion, orden: p.orden })));
    const { data, error: e2 } = await sb.from('plan').insert(rows).select(); if (await dbErr(e2)) return;
    S.plan = S.plan.filter(p => !tgt.includes(p.dia)).concat(data); closeSheet(); toast(`Copiado a ${tgt.length} ${tgt.length === 1 ? 'día' : 'días'}`); render();
  },
  shopCopy: async () => {
    const { items } = shopList(S.shopN), ck = shopChk();
    const qty = g => g >= 1000 ? f1(g / 1000) + ' kg' : fmt(Math.round(g / 5) * 5) + ' g';
    const txt = `Compras · próximos ${S.shopN} días\n` + items.filter(e => !ck.has(e.key)).map(e => { const r = rawOf(e); return `- ${e.nombre}: ${qty(e.gr)}${r ? ` (≈ ${qty(r)} en crudo)` : ''}`; }).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Lista copiada (sin lo que ya tenés)'); } catch (e) { sheet(`<textarea class="in" style="height:240px;padding:10px">${esc(txt)}</textarea><button class="btn alt full" data-a="closeSheet">Cerrar</button>`); }
  },
  shopClear: () => { try { localStorage.removeItem('pf_shop'); } catch (e) { /* sin almacenamiento */ } render(); },
  swapIt: el => swapSheet(+el.dataset.i),
  swapUse: el => {
    const i = +el.dataset.i, j = +el.dataset.j, dr = S.draft, cur = dr.items[i], alts = cur.alts.slice(), a = alts.splice(j, 1)[0];
    const { alts: _x, ...curNo } = cur; const before = itemM(cur);
    dr.items[i] = { ...a, alts: [...alts, curNo] }; closeSheet(); render();
    toast(`${cur.nombre} → ${a.nombre}: ${sgn(itemM(a).kcal - before.kcal)} kcal`);
  },
  altRm: el => { const it = S.draft.items[+el.dataset.i]; it.alts.splice(+el.dataset.j, 1); render(); swapSheet(+el.dataset.i); },
  altAdd: el => { const i = +el.dataset.i, it = S.draft.items[i], f = S.foods.find(x => x.id === el.dataset.id); if (!f) return; (it.alts = it.alts || []).push(foodItem(f, it.gr)); render(); swapSheet(i); },
  newVariant: async () => {
    const dr = S.draft, base = dr.id && dishOf(dr.id); if (!base) return;
    if (!base.grupo) { const { error } = await sb.from('dishes').update({ grupo: base.id }).eq('id', base.id); if (await dbErr(error, /grupo/.test(error?.message || '') ? 'Falta ejecutar 003_plan.sql' : undefined)) return; base.grupo = base.id; }
    openDraft({ kind: 'dish', grupo: base.grupo, nombre: base.nombre + ' (variante)', items: JSON.parse(JSON.stringify(dr.items)) }, 'comidas');
    toast('Cambiá lo que es distinto y guardá la variante');
  },
  useVar: el => { const v = dishOf(el.dataset.id), dr = S.draft; if (!v) return; dr.dish_id = v.id; dr.nombre = v.nombre; dr.items = JSON.parse(JSON.stringify(v.items)); render(); },
  fotoM: el => { S.momento = el.dataset.m; A.pickPhoto(); },
  editMeal: el => { const m = S.meals.find(x => x.id === el.dataset.id); if (m) openDraft({ ...JSON.parse(JSON.stringify(m)), kind: 'meal' }); },
  openDish: el => { const d = S.dishes.find(x => x.id === el.dataset.id); if (d) openDraft({ dish_id: d.id, nombre: d.nombre, items: JSON.parse(JSON.stringify(d.items)), momento: el.dataset.m || S.momento || defMom() }); },
  logDish: async el => {
    const d = S.dishes.find(x => x.id === el.dataset.id); if (!d) return;
    const saved = await saveMeal({ fecha: S.day, momento: el.dataset.m || defMom(), nombre: d.nombre, dish_id: d.id, origen: 'plato', porcion: 1, items: d.items });
    if (saved) { toast(`${d.nombre} · ${fmt(tot(d.items).kcal)} kcal en ${momL(saved.momento)}`, false, ['Editar', () => openDraft({ ...JSON.parse(JSON.stringify(saved)), kind: 'meal' }, 'hoy')]); if (S.view === 'comidas') go('hoy'); else render(); }
  },
  repeatMeal: async el => { const m = S.meals.find(x => x.id === el.dataset.id); if (!m) return; const s = await saveMeal({ ...m, id: null, fecha: S.day, momento: S.momento || defMom() }); if (s) { toast(`${s.nombre} registrado`); go('hoy'); } },
  newFromFood: el => { const f = S.foods.find(x => x.id === el.dataset.id); if (f) openDraft({ nombre: '', items: [foodItem(f)] }); },
  newDish: () => openDraft({ kind: 'dish', items: [] }),
  cancelDraft,
  editDish: el => { const d = S.dishes.find(x => x.id === el.dataset.id); if (d) openDraft({ kind: 'dish', id: d.id, nombre: d.nombre, grupo: d.grupo || null, foto: d.foto || null, items: JSON.parse(JSON.stringify(d.items)) }); },
  drFoto: () => $('f-dish').click(),
  drFotoRm: () => { const dr = S.draft; delete dr.fotoData; if (dr.foto) { dr.foto = null; dr.fotoRm = true; } render(); },
  dishFoto: el => { S.fotoFor = el.dataset.id; $('f-dish').click(); },
  viewSrc: el => sheet(`<img src="${el.src}" alt="" style="width:100%;border-radius:12px"><button class="btn alt full" data-a="closeSheet">Cerrar</button>`),
  viewFoto: el => { const p = el.dataset.p, u = S.urls[p]; if (!u) return; const d = S.dishes.find(x => x.foto === p);
    sheet(`<img src="${u}" alt="" style="width:100%;border-radius:12px;max-height:70vh;object-fit:contain;background:#000">${d ? `<div class="row"><b class="sp">${esc(d.nombre)}</b><span class="mu">${fmt(tot(d.items).kcal)} kcal</span></div><div class="grid2"><button class="btn alt" data-a="editDish" data-id="${d.id}">Editar plato</button><button class="btn" data-a="logDish" data-id="${d.id}" data-m="${S.momento || defMom()}">Registrar</button></div>` : '<button class="btn alt full" data-a="closeSheet">Cerrar</button>'}`); },
  gr: el => { const it = S.draft.items[+el.dataset.i]; const g = Number(it.gr) || 0; const st = g < 30 ? 5 : 10; it.gr = Math.max(0, Math.round((g + st * +el.dataset.n) / st) * st); const inp = el.parentNode.querySelector('input'); if (inp) inp.value = it.gr; refreshTotals(); },
  rmItem: el => { const it = S.draft.items.splice(+el.dataset.i, 1)[0]; render(); if (it && 'objetivo' in (S.prof || {}) && S.view === 'editor') { const t = baseName(it.nombre); if (t && !dislikes().map(norm).includes(norm(t))) toast(`Quitaste ${it.nombre}`, false, ['¿No te gusta?', () => dislikeSheet(t)]); } },
  porc: el => { S.draft.porcion = +el.dataset.v; render(); },
  addFood: addFoodSheet,
  pickFood: el => { const f = S.foods.find(x => x.id === el.dataset.id); if (f) addItem(foodItem(f)); },
  newFood: () => newFoodSheet({ nombre: $('af-q')?.value || '' }),
  saveFood: async el => {
    const v = id => $(id).value.trim(), n = id => Number(String(v(id)).replace(',', '.')) || 0;
    if (!v('nf-n')) return toast('Poné un nombre', true);
    const row = { nombre: v('nf-n'), marca: v('nf-m'), kcal: n('nf-k'), p: n('nf-p'), c: n('nf-c'), g: n('nf-g'), porcion: n('nf-po') || 100, codigo: el.dataset.code || null };
    const { data, error } = await sb.from('foods').insert(row).select().single(); if (await dbErr(error)) return;
    S.foods.push(data); addItem(foodItem(data));
  },
  scan: askCode,
  scanPhoto: () => $('f-code').click(),
  codeGo: () => lookupCode($('cd-v').value),
  saveMeal: async () => { const dr = S.draft; const s = await saveMeal(dr); if (s) { toast(dr.id ? 'Cambios guardados' : `Registrado en ${momL(s.momento)}`); S.draft = null; S.momento = null; S.day = s.fecha; go('hoy'); } },
  saveAsDish: async () => {
    const dr = S.draft; if (!dr.items.length) return toast('Agregá al menos un alimento', true);
    const nombre = (dr.nombre || '').trim() || prompt('Nombre del plato'); if (!nombre) return;
    if (!(await flushDraftFoto(dr))) return;
    const row = { nombre, momento: dr.momento || null, items: cleanItems(dr.items) }; if (dr.foto) row.foto = dr.foto;
    const d = await saveDishRow(row); if (!d) return;
    dr.dish_id = d.id; dr.nombre = nombre; toast(`Plato “${nombre}” guardado`); render();
  },
  saveDish: async () => {
    const dr = S.draft; if (!dr.items.length) return toast('Agregá al menos un alimento', true);
    if (!dr.nombre.trim()) return toast('Poné un nombre al plato', true);
    if (!(await flushDraftFoto(dr))) return;
    const row = { nombre: dr.nombre.trim(), items: cleanItems(dr.items) }; if (dr.grupo) row.grupo = dr.grupo; if (dr.foto || dr.fotoRm) row.foto = dr.foto || null;
    const d = await saveDishRow(row, dr.id); if (!d) return;
    toast('Plato guardado'); S.draft = null; go('comidas');
  },
  updDish: async () => { const dr = S.draft; if (!(await flushDraftFoto(dr))) return; const row = { items: cleanItems(dr.items) }; if (dr.foto) row.foto = dr.foto; const d = await saveDishRow(row, dr.dish_id); if (d) { toast(`Plato “${d.nombre}” actualizado`); render(); } },
  delDraft: async () => {
    const dr = S.draft; if (!confirm(dr.kind === 'dish' ? '¿Borrar este plato?' : '¿Borrar esta comida?')) return;
    const { error } = await sb.from(dr.kind === 'dish' ? 'dishes' : 'meals').delete().eq('id', dr.id); if (await dbErr(error, 'No se pudo borrar')) return;
    if (dr.kind === 'dish') S.dishes = S.dishes.filter(d => d.id !== dr.id); else S.meals = S.meals.filter(m => m.id !== dr.id);
    S.draft = null; toast('Borrado'); go(S.back || 'hoy');
  },
  pickPhoto: () => $('f-photo').click(),
  manualFromFoto: () => { S.foto = null; openDraft({ items: [], origen: 'manual' }, 'hoy'); },
  useSim: el => { const d = S.dishes.find(x => x.id === el.dataset.id); if (!d) return; S.draft = { ...S.draft, dish_id: d.id, nombre: d.nombre, origen: 'plato', items: JSON.parse(JSON.stringify(d.items)) }; S.foto = null; S.back = 'hoy'; go('editor'); },
  fotoMom: el => { S.draft.momento = el.dataset.v; render(); },
  saveFoto: async () => { const s = await saveMeal(S.draft); if (s) { toast(`Registrado en ${momL(s.momento)} · ${fmt(mealT(s).kcal)} kcal`); S.foto = null; S.draft = null; S.momento = null; go('hoy'); } },
  pesoMano: pesoSheet,
  savePeso: async () => {
    const kg = Number($('pw-kg').value.replace(',', '.')); if (!(kg > 20 && kg < 400)) return toast('Peso no válido', true);
    const ts = $('pw-ts').value ? new Date($('pw-ts').value).toISOString() : new Date().toISOString();
    const { data, error } = await sb.from('weights').insert({ kg, ts, fuente: 'manual' }).select().single(); if (await dbErr(error)) return;
    S.weights.push(data); closeSheet(); toast(`${f1(kg)} kg guardado`); render();
  },
  delW: async el => { if (!confirm('¿Borrar esta medición?')) return; const { error } = await sb.from('weights').delete().eq('id', el.dataset.id); if (await dbErr(error, 'No se pudo borrar')) return; S.weights = S.weights.filter(w => w.id !== el.dataset.id); render(); },
  renpho: renphoSheet,
  copyUrl: async el => { try { await navigator.clipboard.writeText(el.dataset.url); toast('Dirección copiada'); } catch (e) { toast('Mantené apretado el texto para copiarlo', true); } },
  rotToken: async () => { if (!confirm('El atajo actual va a dejar de funcionar hasta que pongas la dirección nueva. ¿Cambiar el token?')) return; const { data, error } = await sb.rpc('rotate_renpho_token'); if (await dbErr(error)) return; S.prof.renpho_token = data; renphoSheet(); },
  inbodyFoto: () => { $('f-inbody').dataset.mode = 'inbody'; $('f-inbody').click(); },
  inbodyMano: () => inbodySheet(),
  inbodyHist: () => sheet(`<div class="row"><h3 class="sp">Historial InBody</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div><table class="t"><thead><tr><th>Fecha</th><th>Peso</th><th>Grasa</th><th>Músculo</th><th>Visceral</th><th></th></tr></thead><tbody>${S.inbody.slice().sort((a, b) => a.fecha < b.fecha ? 1 : -1).map(i => `<tr><td>${dateLbl(i.fecha)} ${i.fecha.slice(0, 4)}</td><td>${i.peso != null ? f1(i.peso) : '—'}</td><td>${i.grasa_pct != null ? f1(i.grasa_pct) + ' %' : '—'}</td><td>${i.musculo != null ? f1(i.musculo) : '—'}</td><td>${i.visceral ?? '—'}</td><td><button class="x" data-a="delIb" data-id="${i.id}" aria-label="Borrar">×</button></td></tr>`).join('')}</tbody></table>`),
  delIb: async el => { if (!confirm('¿Borrar este InBody?')) return; const { error } = await sb.from('inbody').delete().eq('id', el.dataset.id); if (await dbErr(error, 'No se pudo borrar')) return; S.inbody = S.inbody.filter(i => i.id !== el.dataset.id); closeSheet(); render(); },
  saveInbody: async () => {
    const n = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v.replace(',', '.')); };
    const row = { fecha: $('ib-fecha').value || todayS(), peso: n('ib-peso') }; IBF.forEach(([k]) => row[k] = n('ib-' + k));
    const { data, error } = await sb.from('inbody').insert(row).select().single(); if (await dbErr(error)) return;
    S.inbody.push(data); closeSheet(); toast('InBody guardado'); render();
  },
  unit: async el => { S.prof.unidad = el.dataset.v; if (S.cur) preload(); render(); await sb.from('profiles').update({ unidad: el.dataset.v }).eq('user_id', S.user.id); },
  usePlan: async el => {
    const p = window.PF_PLANES.find(x => x.id === el.dataset.id);
    const rows = p.dias.map(([nombre, its], i) => ({ nombre, orden: i, items: its.map(([ej, series, reps]) => ({ ej, series, reps })) }));
    const { data, error } = await sb.from('routines').insert(rows).select(); if (await dbErr(error)) return;
    S.routines.push(...data); toast(`Plan ${p.nombre} listo`); render();
  },
  newRoutine: async () => {
    const nombre = prompt('Nombre de la rutina (ej. Upper A)'); if (!nombre) return;
    const { data, error } = await sb.from('routines').insert({ nombre, orden: S.routines.length, items: [] }).select().single(); if (await dbErr(error)) return;
    S.routines.push(data); go('rutinas');
  },
  startR: el => startWorkout(S.routines.find(r => r.id === el.dataset.id)),
  startFree: () => startWorkout(null),
  selEx: (el, e) => { if (e.target.closest('[data-a="rmEx"]')) return; S.cur.sel = +el.dataset.i; preload(); render(); },
  rmEx: el => { S.cur.items.splice(+el.dataset.i, 1); S.cur.sel = Math.min(S.cur.sel, Math.max(0, S.cur.items.length - 1)); preload(); render(); },
  addEx: () => exSheet(ej => { S.cur.items.push({ ej, series: 3, reps: 10 }); S.cur.sel = S.cur.items.length - 1; preload(); render(); }),
  cw: el => { const c = S.cur; const v = (Number(c.w) || 0) + stepU() * +el.dataset.n; c.w = Math.max(0, Math.round(v / stepU()) * stepU()); saveCur(); el.parentNode.querySelector('input').value = c.w; },
  cr: el => { const c = S.cur; c.r = Math.max(0, (Number(c.r) || 0) + +el.dataset.n); saveCur(); el.parentNode.querySelector('input').value = c.r; },
  setDone: async () => {
    const c = S.cur, it = c.items[c.sel]; if (!it) return;
    const reps = Number(c.r) || 0, kg = Math.round(fromU(Number(c.w) || 0) * 100) / 100;
    if (!reps) return toast('Poné las repeticiones', true);
    const n = S.sets.filter(s => s.workout_id === c.id && s.ej === it.ej).length + 1;
    const row = { id: uuid(), workout_id: c.id, ej: it.ej, n, kg, reps, ts: new Date().toISOString() };
    S.sets.push(row);
    const { error } = await sb.from('sets').insert(row);
    if (error) { row.pend = true; setQueue(queue().concat(row)); toast('Sin conexión: la serie queda guardada en el móvil y se envía sola', true); }
    c.restUntil = Date.now() + (c.restS || 90) * 1000;
    if (n >= it.series) { const nx = c.items.findIndex((x, i) => i > c.sel && S.sets.filter(s => s.workout_id === c.id && s.ej === x.ej).length < x.series); if (nx >= 0) { c.sel = nx; preload(); } }
    saveCur(); render();
  },
  finishW: async () => {
    const c = S.cur, ss = S.sets.filter(s => s.workout_id === c.id);
    if (!ss.length && !confirm('No guardaste ninguna serie. ¿Terminar igual?')) return;
    const fin = new Date().toISOString();
    const { error } = await sb.from('workouts').update({ fin }).eq('id', c.id); if (await dbErr(error)) return;
    const w = S.workouts.find(x => x.id === c.id); if (w) w.fin = fin;
    S.cur = null; saveCur(); toast(`${c.nombre} terminado · ${ss.length} series`); go('entreno');
  },
  cancelW: async () => {
    if (!confirm('Se borra la sesión con todas sus series. ¿Seguro?')) return;
    const { error } = await sb.from('workouts').delete().eq('id', S.cur.id); if (await dbErr(error, 'No se pudo cancelar')) return;
    S.workouts = S.workouts.filter(w => w.id !== S.cur.id); S.sets = S.sets.filter(s => s.workout_id !== S.cur.id); S.cur = null; saveCur(); render();
  },
  rIt: el => { const r = S.routines.find(x => x.id === el.dataset.id), it = r.items[+el.dataset.i], k = el.dataset.k; it[k] = Math.max(1, (parseInt(it[k]) || 0) + +el.dataset.n); saveRoutineSoon(r); render(); },
  rRm: el => { const r = S.routines.find(x => x.id === el.dataset.id); r.items.splice(+el.dataset.i, 1); saveRoutineSoon(r); render(); },
  rAdd: el => { const r = S.routines.find(x => x.id === el.dataset.id); exSheet(ej => { r.items.push({ ej, series: 3, reps: 10 }); saveRoutineSoon(r); render(); }); },
  rDel: async el => { if (!confirm('¿Borrar esta rutina? El historial de sesiones se mantiene.')) return; const { error } = await sb.from('routines').delete().eq('id', el.dataset.id); if (await dbErr(error, 'No se pudo borrar')) return; S.routines = S.routines.filter(r => r.id !== el.dataset.id); render(); },
  saveProf: async () => {
    const v = id => $('pf-' + id).value.trim(), n = id => v(id) === '' ? null : Number(v(id).replace(',', '.'));
    const pc = n('pct_c') ?? 40, pg = n('pct_g') ?? 20;
    const row = { kcal: n('kcal') || 1600, prot: n('prot') || 160, pct_c: pc, pct_g: pg, pct_p: Math.max(0, 100 - pc - pg), peso_obj: n('peso_obj') };
    const { data, error } = await sb.from('profiles').update(row).eq('user_id', S.user.id).select().single(); if (await dbErr(error)) return;
    S.prof = data; toast('Objetivos guardados'); render();
  },
  chPass: () => sheet(`<div class="row"><h3 class="sp">Cambiar contraseña</h3><button class="x" data-a="closeSheet" aria-label="Cerrar">×</button></div><input class="in" id="cp-1" type="password" placeholder="Contraseña nueva" autocomplete="new-password"><input class="in" id="cp-2" type="password" placeholder="Repetila" autocomplete="new-password"><button class="btn full" data-a="chPassGo">Guardar</button>`),
  chPassGo: async () => { const a = $('cp-1').value, b = $('cp-2').value; if (a.length < 6) return toast('Mínimo 6 caracteres', true); if (a !== b) return toast('No coinciden', true); const { error } = await sb.auth.updateUser({ password: a }); if (await dbErr(error, 'No se pudo cambiar')) return; closeSheet(); toast('Contraseña cambiada'); },
  logout: async () => { await sb.auth.signOut(); },
};
A.pickGallery = () => { $('f-inbody').dataset.mode = 'plato'; $('f-inbody').click(); };

document.addEventListener('click', e => {
  const t = e.target.closest('[data-a],[data-tab]'); if (!t || t.disabled) return;
  const fn = A[t.dataset.a || 'tab']; if (fn) { e.preventDefault(); fn(t, e); }
});
document.addEventListener('input', e => {
  const t = e.target, k = t.dataset?.in; if (!k) return;
  if (k === 'q') { S.q = t.value; const pos = t.selectionStart; render(); const n = document.querySelector('[data-in="q"]'); n.focus(); n.setSelectionRange(pos, pos); }
  else if (k === 'gr') { S.draft.items[+t.dataset.i].gr = Number(t.value) || 0; if (S.view === 'foto') { clearTimeout(t._t); t._t = setTimeout(render, 700); } else refreshTotals(); }
  else if (k === 'drName') S.draft.nombre = t.value;
  else if (k === 'cw') { S.cur.w = t.value; saveCur(); }
  else if (k === 'cr') { S.cur.r = t.value; saveCur(); }
  else if (k === 'rName') { const r = S.routines.find(x => x.id === t.dataset.id); r.nombre = t.value; saveRoutineSoon(r); }
});
document.addEventListener('change', e => {
  const t = e.target, k = t.dataset?.ch; if (!k) return;
  if (k === 'momento') { S.momento = t.value; render(); }
  else if (k === 'drMom') { S.draft.momento = t.value; render(); }
  else if (k === 'setAct') { S.prof.actividad = t.value; saveObj(); render(); }
  else if (k === 'shop') { const ck = shopChk(); t.checked ? ck.add(t.dataset.k) : ck.delete(t.dataset.k); try { localStorage.setItem('pf_shop', JSON.stringify([...ck])); } catch (e) { /* sin almacenamiento */ } t.closest('label').classList.toggle('done', t.checked); }
  else if (k === 'rDia') { const r = S.routines.find(x => x.id === t.dataset.id); r.dia = t.value === '' ? null : +t.value; saveRoutineSoon(r); }
});
$('f-dish').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const data = await shrink(f, 1024).catch(() => null); if (!data) return toast('No se pudo abrir la foto', true);
  if (S.fotoFor) { const id = S.fotoFor; S.fotoFor = null; toast('Subiendo foto…'); const p = await uploadFoto(data); if (!p) return; const d = await saveDishRow({ foto: p }, id); if (d) { toast('Foto guardada'); render(); } return; }
  if (S.draft) { S.draft.fotoData = data; delete S.draft.fotoRm; render(); }
};
$('f-photo').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) onPlatePhoto(f); };
$('f-inbody').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (e.target.dataset.mode === 'plato') return onPlatePhoto(f);
  toast('Leyendo la hoja del InBody…');
  try { const { res } = await analyze(f, 'inbody'); inbodySheet({ ...res, _foto: true }); }
  catch (err) { toast(err.message, true); inbodySheet(); }
};
$('f-code').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const bmp = await createImageBitmap(f); const r = await new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] }).detect(bmp); if (r[0]) return lookupCode(r[0].rawValue); toast('No encontré el código en la foto. Escribilo.', true); }
  catch (err) { toast('No pude leer el código. Escribilo.', true); }
};

/* ---------- datos ---------- */
async function loadMeals(from) {
  const { data, error } = await sb.from('meals').select('*').gte('fecha', from).order('created_at');
  if (error) return dbErr(error, 'No se pudieron leer las comidas');
  const ids = new Set(S.meals.map(m => m.id)); S.meals = S.meals.concat((data || []).filter(m => !ids.has(m.id))); if (S.prof) loadUrls((data || []).map(m => m.foto));
  S.mealsFrom = S.mealsFrom && S.mealsFrom < from ? S.mealsFrom : from;
}
async function loadAll() {
  const uid = S.user.id;
  let { data: prof } = await sb.from('profiles').select('*').eq('user_id', uid).maybeSingle();
  if (!prof) {
    const nombre = S.user.user_metadata?.full_name?.split(' ')[0] || S.user.email.split('@')[0];
    const r = await sb.from('profiles').insert({ nombre }).select().single();
    if (r.error) { dbErr(r.error, 'No se pudo crear tu perfil'); return false; }
    prof = r.data;
  }
  S.prof = prof;
  const from = addDays(todayS(), -60), since = new Date(Date.now() - 120 * 864e5).toISOString();
  const [fo, di, we, ib, ro, wo, se] = await Promise.all([
    sb.from('foods').select('*').limit(5000),
    sb.from('dishes').select('*'),
    sb.from('weights').select('*').gte('ts', since).order('ts'),
    sb.from('inbody').select('*').order('fecha'),
    sb.from('routines').select('*').order('orden'),
    sb.from('workouts').select('*').gte('inicio', since).order('inicio'),
    sb.from('sets').select('*').gte('ts', since).order('ts'),
    loadMeals(from)
  ]);
  for (const r of [fo, di, we, ib, ro, wo, se]) if (r.error) { dbErr(r.error, 'No se pudieron leer tus datos'); return false; }
  S.foods = fo.data; S.dishes = di.data; S.weights = we.data; S.inbody = ib.data; S.routines = ro.data; S.workouts = wo.data;
  const q = queue(); S.sets = se.data.concat(q.filter(x => !se.data.some(s => s.id === x.id)).map(x => ({ ...x, pend: true })));
  try { const c = JSON.parse(localStorage.getItem('pf_cur') || 'null'); S.cur = c && S.workouts.some(w => w.id === c.id && !w.fin) ? c : null; } catch (e) { S.cur = null; }
  if (!S.cur) { const open = S.workouts.filter(w => !w.fin && Date.now() - new Date(w.inicio) < 4 * 3600e3).pop(); if (open) { const r = S.routines.find(x => x.id === open.routine_id); S.cur = { id: open.id, routine_id: open.routine_id, nombre: open.nombre, inicio: open.inicio, items: r ? JSON.parse(JSON.stringify(r.items)) : [], sel: 0, restS: 90 }; preload(); } }
  const pr = await sb.from('plan').select('*');
  if (pr.error) { console.warn('plan:', pr.error.message); S.plan = []; S.planOk = false; } else { S.plan = pr.data; S.planOk = true; }
  flushQueue();
  return true;
}

/* ---------- ingreso ---------- */
const authErr = e => {
  const c = e?.code || '', m = e?.message || String(e);
  if (c === 'over_email_send_rate_limit' || /rate limit/i.test(m)) return 'Se mandaron demasiados emails en poco tiempo. Esperá un rato o pedí que desactiven la confirmación por email en Supabase.';
  if (c === 'invalid_credentials' || /Invalid login/i.test(m)) return 'Email o contraseña incorrectos.';
  if (c === 'email_not_confirmed' || /not confirmed/i.test(m)) return 'Confirmá tu email: te mandamos un enlace.';
  if (c === 'user_already_exists' || /already registered/i.test(m)) return 'Ya hay una cuenta con ese email. Entrá o recuperá la contraseña.';
  if (c === 'weak_password' || /Password should/i.test(m)) return 'La contraseña es muy corta (mínimo 6 caracteres).';
  return m;
};
let signUp = false;
$('a-toggle').onclick = () => { signUp = !signUp; $('a-go').textContent = signUp ? 'Crear cuenta' : 'Entrar'; $('a-toggle').textContent = signUp ? 'Ya tengo cuenta' : 'Crear cuenta'; $('a-pass').autocomplete = signUp ? 'new-password' : 'current-password'; };
$('a-go').onclick = async () => {
  const email = $('a-email').value.trim(), password = $('a-pass').value, m = $('a-msg');
  if (!email || !password) { m.className = 'msg err'; m.textContent = 'Completá email y contraseña.'; return; }
  m.className = 'msg'; m.textContent = '…';
  const { data, error } = signUp ? await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } }) : await sb.auth.signInWithPassword({ email, password });
  if (error) { m.className = 'msg err'; m.textContent = authErr(error); return; }
  if (signUp && !data.session) { m.className = 'msg ok'; m.textContent = 'Listo. Revisá tu email para confirmar la cuenta.'; } else m.textContent = '';
};
$('a-pass').onkeydown = e => { if (e.key === 'Enter') $('a-go').click(); };
$('a-forgot').onclick = async () => {
  const email = $('a-email').value.trim(), m = $('a-msg');
  if (!email) { m.className = 'msg err'; m.textContent = 'Escribí tu email arriba y tocá de nuevo.'; return; }
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  m.className = error ? 'msg err' : 'msg ok'; m.textContent = error ? authErr(error) : 'Te mandamos un enlace para crear una contraseña nueva.';
};
$('a-google').onclick = async () => {
  const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  if (error) { const m = $('a-msg'); m.className = 'msg err'; m.textContent = /not enabled|unsupported provider/i.test(error.message) ? 'El ingreso con Google todavía no está activado en Supabase.' : authErr(error); }
};
$('r-go').onclick = async () => {
  const a = $('r-p1').value, b = $('r-p2').value, m = $('r-msg');
  if (a.length < 6) { m.className = 'msg err'; m.textContent = 'Mínimo 6 caracteres.'; return; }
  if (a !== b) { m.className = 'msg err'; m.textContent = 'No coinciden.'; return; }
  const { error } = await sb.auth.updateUser({ password: a });
  if (error) { m.className = 'msg err'; m.textContent = authErr(error); return; }
  recovering = false; history.replaceState(null, '', location.pathname); enter(S.user);
};

async function enter(user) {
  if (recovering) return;
  if (S.user?.id === user.id && S.prof) return;
  S.user = user; S.day = todayS(); S.view = 'hoy';
  show('s-load');
  if (await loadAll()) { show('s-app'); render(); loadUrls(S.dishes.map(d => d.foto).concat(S.meals.map(m => m.foto))); } else show('s-auth');
}
function boot() {
  if (!C.supabaseUrl || !C.supabaseKey || !window.supabase) { show('s-setup'); return; }
  sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey);
  sb.auth.onAuthStateChange((ev, session) => {
    if (ev === 'PASSWORD_RECOVERY') { recovering = true; S.user = session?.user; show('s-reset'); return; }
    if (session?.user) setTimeout(() => enter(session.user), 0);
    else if (ev === 'SIGNED_OUT' || ev === 'INITIAL_SESSION') { S.user = null; S.prof = null; S.meals = []; S.mealsFrom = null; show('s-auth'); }
  });
  setInterval(() => { if (S.prof && S.day !== todayS() && S.view === 'hoy' && S.day === addDays(todayS(), -1)) { S.day = todayS(); render(); } }, 60000);
}
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
