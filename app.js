'use strict';
/* PulseFlow · comidas y macros, peso e InBody, y entreno. Datos en Supabase (cada usuario ve solo lo suyo). */
const $ = id => document.getElementById(id);
const C = window.PF_CONFIG || {};
let sb = null, recovering = false;
const S = { user: null, prof: null, foods: [], dishes: [], meals: [], mealsFrom: null, weights: [], inbody: [], routines: [], workouts: [], sets: [],
  urls: {}, view: 'hoy', day: null, draft: null, back: 'hoy', foto: null, filt: 'frec', q: '', momento: null, cur: null, rEdit: null };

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
const cleanItems = items => items.map(it => ({ nombre: it.nombre, marca: it.marca || '', food_id: it.food_id || null, gr: r0(it.gr), kcal: +it.kcal || 0, p: +it.p || 0, c: +it.c || 0, g: +it.g || 0 }));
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
const avatar = () => `<button class="av" data-a="perfil" aria-label="Perfil">${esc((S.prof?.nombre || S.user?.email || '?')[0].toUpperCase())}</button>`;
function head(title, sub, right = '', back = null) {
  $('h-left').innerHTML = (back ? `<button class="back" data-a="go" data-v="${back}" aria-label="Volver">‹</button>` : avatar()) + `<div style="min-width:0"><h1>${esc(title)}</h1><div class="sub">${sub}</div></div>`;
  $('h-right').innerHTML = right;
}
const TABOF = { hoy: 'hoy', comidas: 'comidas', editor: 'comidas', foto: 'foto', cuerpo: 'cuerpo', entreno: 'entreno', rutinas: 'entreno', perfil: '' };
function go(v) { closeSheet(); S.view = v; render(); window.scrollTo(0, 0); }
function render() {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === TABOF[S.view]));
  const fn = { hoy: vHoy, comidas: vComidas, editor: vEditor, foto: vFoto, cuerpo: vCuerpo, entreno: vEntreno, rutinas: vRutinas, perfil: vPerfil }[S.view] || vHoy;
  $('view').innerHTML = fn();
  tick();
}

/* ---------- HOY ---------- */
function vHoy() {
  const d = S.day, G = goals(), t = dayTot(d), left = G.kcal - t.kcal, isT = d === todayS();
  head(isT ? 'Hoy' : d === addDays(todayS(), -1) ? 'Ayer' : dayLbl(d), `${esc(S.prof?.nombre || '')} · objetivo ${fmt(G.kcal)} kcal`,
    `<div class="dn"><button data-a="day" data-n="-1" aria-label="Día anterior">‹</button><span>${dayLbl(d)}</span><button data-a="day" data-n="1" aria-label="Día siguiente" ${isT ? 'disabled style="opacity:.3"' : ''}>›</button></div>`);
  const st = left < -100 ? ['Te pasaste', 'bad'] : t.kcal === 0 ? ['Sin registros', 'mu'] : (t.p < G.p * 0.5 && left < G.kcal * 0.35) ? ['Falta proteína', 'warn'] : ['En ritmo', 'ok'];
  const ms = dayMeals(d);
  const slots = MOM.slice(0, 4).map(([k, l]) => {
    const list = ms.filter(m => m.momento === k);
    if (list.length) return list.map(m => { const x = mealT(m); return `<button class="li" data-a="editMeal" data-id="${m.id}">${thumb(fotoOf(m), 36)}<div class="sp"><div class="nm">${l} <span class="mu" style="font-weight:400">· ${hhmm(m.created_at)}</span></div><div class="de">${esc(m.nombre || m.items.map(i => i.nombre).join(', '))}${m.porcion != 1 ? ' · ×' + fmt(m.porcion, 2).replace(/,?0+$/, '') : ''}</div></div><div><div class="kc">${fmt(x.kcal)} <small>kcal</small></div><div class="xs" style="text-align:right">${macs(x)}</div></div></button>`; }).join('');
    const sug = suggest(k, left);
    return `<div class="li"><div class="sp"><div class="nm">${l}</div><div class="de">${sug ? `Sugerido: <a data-a="logDish" data-id="${sug.id}" data-m="${k}">${esc(sug.nombre)}</a> (${fmt(tot(sug.items).kcal)} kcal)` : 'Sin registrar'}</div></div><button class="btn alt sm" data-a="fotoM" data-m="${k}" aria-label="Foto">📷</button><button class="btn sm" data-a="addTo" data-m="${k}">+ Agregar</button></div>`;
  }).join('');
  const snacks = ms.filter(m => m.momento === 'snack').map(m => { const x = mealT(m); return `<button class="li" data-a="editMeal" data-id="${m.id}">${thumb(fotoOf(m), 36)}<div class="sp"><div class="nm">Snack <span class="mu" style="font-weight:400">· ${hhmm(m.created_at)}</span></div><div class="de">${esc(m.nombre)}</div></div><div class="kc">${fmt(x.kcal)} <small>kcal</small></div></button>`; }).join('');
  return `<section class="card hl"><div class="row" style="gap:14px">${ring(r0(left), G.kcal)}<div class="sp" style="display:flex;flex-direction:column;gap:7px">
      <div class="row" style="justify-content:space-between;font-size:11.5px"><span class="mu">Comido <b style="color:var(--ink)">${fmt(t.kcal)}</b> de ${fmt(G.kcal)} kcal</span><span class="${st[1]}" style="font-weight:600">${st[0]}</span></div>
      ${mbar('Proteína', t.p, G.p, 'var(--p)')}${mbar('Carbohidratos', t.c, G.c, 'var(--c)')}${mbar('Grasa', t.g, G.g, 'var(--g)')}</div></div></section>
    <section class="card"><div class="ch"><h2>Comidas</h2><span class="r">${ms.length} registradas</span></div><div class="list">${slots}${snacks}<div class="li"><button class="btn ghost" data-a="addTo" data-m="snack">+ Snack</button></div></div></section>
    <div class="grid2">${hoyEntreno()}${hoyPeso()}</div>`;
}
function suggest(k, left) {
  if (!S.dishes.length) return null;
  const fit = S.dishes.filter(x => (!x.momento || x.momento === k) && tot(x.items).kcal <= Math.max(left + 60, 150));
  return fit.sort((a, b) => b.usos - a.usos)[0] || null;
}
function hoyEntreno() {
  const td = todayS();
  const done = S.workouts.filter(w => w.fin && iso(new Date(w.inicio)) === td);
  let body;
  if (S.cur) body = `<b style="font-size:14px">${esc(S.cur.nombre)}</b><div class="sm mu">En curso · ${S.sets.filter(s => s.workout_id === S.cur.id).length} series</div><button class="btn full sm" style="margin-top:8px" data-a="tab" data-v="entreno">Continuar</button>`;
  else if (done.length) body = `<b style="font-size:14px">${esc(done[0].nombre)} <span class="ok">✓</span></b><div class="sm mu">${S.sets.filter(s => s.workout_id === done[0].id).length} series hechas</div>`;
  else { const r = todayRoutine(); body = r ? `<b style="font-size:14px">${esc(r.nombre)}</b><div class="sm mu">${r.items.length} ejercicios</div><button class="btn full sm" style="margin-top:8px" data-a="startR" data-id="${r.id}">Empezar</button>` : `<div class="sm mu">Sin rutinas todavía</div><button class="btn alt full sm" style="margin-top:8px" data-a="tab" data-v="entreno">Elegir plan</button>`; }
  return `<section class="card" style="padding:10px 12px"><div class="xs mu">Entreno de hoy</div>${body}</section>`;
}
function hoyPeso() {
  const ws = wsorted(), l = ws[ws.length - 1];
  if (!l) return `<section class="card" style="padding:10px 12px"><div class="xs mu">Peso</div><div class="sm mu" style="margin:4px 0">Sin mediciones</div><button class="btn alt full sm" data-a="pesoMano">Cargar peso</button></section>`;
  const wk = ws.filter(w => w.ts >= new Date(Date.now() - 7 * 864e5).toISOString());
  const prev = ws.filter(w => w.ts < new Date(Date.now() - 6 * 864e5).toISOString()).pop();
  const dlt = prev ? l.kg - prev.kg : null, avg = wk.reduce((a, w) => a + +w.kg, 0) / (wk.length || 1);
  return `<section class="card" style="padding:10px 12px" data-a="tab" data-v="cuerpo"><div class="xs mu">Peso · ${l.fuente === 'renpho' ? 'Renpho' : 'manual'} ${new Date(l.ts).toDateString() === new Date().toDateString() ? 'hoy ' + hhmm(l.ts) : dateLbl(iso(new Date(l.ts)))}</div>
    <div class="row" style="gap:6px;align-items:baseline"><b style="font-size:16px">${f1(l.kg)} kg</b>${dlt != null ? `<span class="xs ${dlt <= 0 ? 'ok' : 'bad'}">${dlt > 0 ? '+' : '−'}${f1(Math.abs(dlt))}</span>` : ''}</div>
    ${lineSvg(ws.slice(-14).map(w => +w.kg), 150, 30, { sw: 1.6 })}<div class="xs mu">media 7 días ${f1(avg)}${S.prof?.peso_obj ? ' · meta ' + f1(S.prof.peso_obj) : ''}</div></section>`;
}

/* ---------- COMIDAS ---------- */
function vComidas() {
  const m = S.momento || defMom();
  head('Comidas', `Agregar a: ${momL(m)} · ${dayLbl(S.day).toLowerCase()}`, `<select class="in" style="height:34px;width:auto;padding:0 8px;font-weight:600" data-ch="momento">${MOM.map(([k, l]) => `<option value="${k}" ${k === m ? 'selected' : ''}>${l}</option>`).join('')}</select>`);
  const q = S.q.trim();
  let ds = S.dishes.slice();
  if (S.filt !== 'frec') ds = ds.filter(d => d.momento === S.filt);
  if (q) ds = ds.filter(d => norm(d.nombre + ' ' + d.items.map(i => i.nombre).join(' ')).includes(norm(q)));
  ds.sort((a, b) => b.usos - a.usos || a.nombre.localeCompare(b.nombre));
  const dl = ds.map(d => { const t = tot(d.items); return `<div class="li">${d.foto ? thumb(d.foto, 40) : `<span class="thumb ph" role="button" aria-label="Agregar foto" data-a="dishFoto" data-id="${d.id}" style="width:40px;height:40px">📷</span>`}<button class="sp" style="background:none;border:0;padding:0;text-align:left;min-width:0" data-a="openDish" data-id="${d.id}"><div class="nm">${esc(d.nombre)}</div><div class="de">${d.items.length} ingredientes · ${fmt(t.gr)} g${d.usos ? ' · ' + d.usos + (d.usos === 1 ? ' vez' : ' veces') : ''}</div></button><div><div class="kc">${fmt(t.kcal)} <small>kcal</small></div><div class="xs" style="text-align:right">${macs(t)}</div></div><button class="plus" data-a="logDish" data-id="${d.id}" data-m="${m}" aria-label="Registrar">+</button></div>`; }).join('');
  const fs = q ? searchFoods(q, 15) : [];
  const fl = fs.map(f => `<button class="li" data-a="newFromFood" data-id="${f.id}"><div class="sp"><div class="nm">${esc(f.nombre)}</div><div class="de">${esc(f.marca ? f.marca + ' · ' : '')}${fmt(f.kcal)} kcal/100 g · porción ${fmt(f.porcion)} g</div></div><span class="plus" aria-hidden="true">+</span></button>`).join('');
  return `<input class="in" placeholder="Buscar plato, receta o alimento" value="${esc(S.q)}" data-in="q" autocomplete="off">
    <div class="chips">${[['frec', 'Frecuentes'], ...MOM].map(([k, l]) => `<button class="chip ${S.filt === k ? 'on' : ''}" data-a="filt" data-v="${k}">${l}</button>`).join('')}</div>
    <section class="card"><div class="ch"><h2>Mis platos · ${S.dishes.length}</h2><span class="r">ordenados por uso</span></div><div class="list">${dl || `<div class="empty">${S.dishes.length ? 'Nada coincide.' : 'Todavía no tenés platos. Armá uno con "Plato nuevo" o guardá una comida como plato.'}</div>`}</div></section>
    ${q ? `<section class="card"><div class="ch"><h2>Alimentos</h2><span class="r">tocá para armar la comida</span></div><div class="list">${fl || '<div class="empty">Sin resultados. Creá el alimento desde "Plato nuevo" → Agregar alimento.</div>'}</div></section>` : ''}
    <div class="grid3"><button class="act" data-a="tab" data-v="foto"><b>Foto</b><span>la app estima todo</span></button><button class="act" data-a="scan"><b>Código</b><span>escanear envase</span></button><button class="act" data-a="newDish"><b>Plato nuevo</b><span>armar receta</span></button></div>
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
      <button class="x" data-a="rmItem" data-i="${i}" aria-label="Quitar">×</button></div>`;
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
    ${isDish ? `<div class="grid2"><button class="btn alt" data-a="cancelDraft">Cancelar</button><button class="btn" data-a="saveDish">Guardar plato</button></div>` : `<section class="card"><div class="row" style="justify-content:space-between"><span class="i2">Porción</span><div class="seg">${[[0.5, '½'], [0.75, '¾'], [1, '1'], [1.5, '1½'], [2, '2']].map(([v, l]) => `<button class="${dr.porcion == v ? 'on' : ''}" data-a="porc" data-v="${v}">${l}</button>`).join('')}</div></div>
      <button class="btn full" style="margin-top:10px" data-a="saveMeal">${dr.id ? 'Guardar cambios' : 'Registrar en ' + momL(dr.momento)}</button>
      <div class="grid2" style="margin-top:8px"><button class="btn alt" data-a="cancelDraft">${dr.id ? 'Cancelar edición' : 'Cancelar'}</button><button class="btn alt" data-a="saveAsDish">Guardar como plato nuevo</button></div>
      ${dish ? `<div class="sm mu" style="margin-top:8px">${changed ? `El plato “${esc(dish.nombre)}” queda igual; este cambio es solo para esta comida. <a data-a="updDish">Actualizar también el plato</a>` : `Basado en tu plato “${esc(dish.nombre)}”. <a data-a="editDish" data-id="${dish.id}">Editar el plato</a>`}</div>` : ''}</section>`}`;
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
  head('Foto del plato', F?.res ? `${momL(S.draft?.momento || defMom())} · analizado` : 'la app estima ingredientes y macros', F ? `<button class="btn alt sm" data-a="pickPhoto">Repetir</button>` : '', F ? 'hoy' : null);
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
  return wc + weeklyTable() + inbodyCard() + `<div class="grid2"><button class="act" data-a="inbodyFoto"><b>Cargar InBody</b><span>foto de la hoja, se lee sola</span></button><button class="act" data-a="inbodyMano"><b>InBody a mano</b><span>escribir los valores</span></button></div>` + weightLog();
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
  const p = S.prof || {};
  head('Perfil', esc(S.user?.email || ''), '', S.back && S.back !== 'perfil' ? S.back : 'hoy');
  return `<section class="card"><div class="ch"><h2>Objetivos</h2></div><div class="grid2">
      <label class="fl">Nombre<input class="in" id="pf-nombre" value="${esc(p.nombre)}"></label><label class="fl">kcal por día<input class="in" id="pf-kcal" type="number" inputmode="numeric" value="${p.kcal}"></label>
      <label class="fl">Proteína (g/día)<input class="in" id="pf-prot" type="number" inputmode="numeric" value="${p.prot}"></label><label class="fl">Peso objetivo (kg)<input class="in" id="pf-peso_obj" type="number" inputmode="decimal" value="${p.peso_obj ?? ''}"></label>
      <label class="fl">% carbohidratos<input class="in" id="pf-pct_c" type="number" inputmode="numeric" value="${p.pct_c}"></label><label class="fl">% grasa<input class="in" id="pf-pct_g" type="number" inputmode="numeric" value="${p.pct_g}"></label>
      <label class="fl">Altura (cm)<input class="in" id="pf-altura" type="number" inputmode="numeric" value="${p.altura ?? ''}"></label><label class="fl">Pesos del gimnasio<select class="in" id="pf-unidad"><option value="kg" ${p.unidad === 'kg' ? 'selected' : ''}>kg</option><option value="lb" ${p.unidad === 'lb' ? 'selected' : ''}>lb</option></select></label></div>
      <div class="xs mu" style="margin-top:6px">Con ${fmt(p.kcal)} kcal: carbohidratos ${goals().c} g y grasa ${goals().g} g por día.</div>
      <button class="btn full" style="margin-top:10px" data-a="saveProf">Guardar</button></section>
    <section class="card row"><div class="sp"><b>Balanza Renpho</b><div class="xs mu">Peso automático con un Atajo de iPhone</div></div><button class="btn alt sm" data-a="renpho">Configurar</button></section>
    <section class="card"><div class="ch"><h2>Cuenta</h2></div><div class="grid2"><button class="btn alt" data-a="chPass">Cambiar contraseña</button><button class="btn danger" data-a="logout">Cerrar sesión</button></div></section>`;
}

/* ---------- acciones ---------- */
const A = {
  tab: el => { const v = el.dataset.v || el.dataset.tab; if (v === 'comidas') S.q = ''; go(v); if (v === 'foto' && !S.foto) A.pickPhoto(); },
  go: el => { const v = el.dataset.v; if (S.view === 'editor' || (S.view === 'foto' && v === 'hoy')) return cancelDraft(); go(v); },
  perfil: () => { if (S.view !== 'perfil') S.back = S.view; go('perfil'); },
  closeSheet,
  day: el => { const n = +el.dataset.n, d = addDays(S.day, n); if (d > todayS()) return; S.day = d; if (d < S.mealsFrom) loadMeals(addDays(d, -30)).then(render); render(); },
  filt: el => { S.filt = el.dataset.v; render(); },
  addTo: el => { S.momento = el.dataset.m; S.q = ''; go('comidas'); },
  fotoM: el => { S.momento = el.dataset.m; A.pickPhoto(); },
  editMeal: el => { const m = S.meals.find(x => x.id === el.dataset.id); if (m) openDraft({ ...JSON.parse(JSON.stringify(m)), kind: 'meal' }); },
  openDish: el => { const d = S.dishes.find(x => x.id === el.dataset.id); if (d) openDraft({ dish_id: d.id, nombre: d.nombre, items: JSON.parse(JSON.stringify(d.items)), momento: S.momento || defMom() }); },
  logDish: async el => {
    const d = S.dishes.find(x => x.id === el.dataset.id); if (!d) return;
    const saved = await saveMeal({ fecha: S.day, momento: el.dataset.m || defMom(), nombre: d.nombre, dish_id: d.id, origen: 'plato', porcion: 1, items: d.items });
    if (saved) { toast(`${d.nombre} · ${fmt(tot(d.items).kcal)} kcal en ${momL(saved.momento)}`, false, ['Editar', () => openDraft({ ...JSON.parse(JSON.stringify(saved)), kind: 'meal' }, 'hoy')]); if (S.view === 'comidas') go('hoy'); else render(); }
  },
  repeatMeal: async el => { const m = S.meals.find(x => x.id === el.dataset.id); if (!m) return; const s = await saveMeal({ ...m, id: null, fecha: S.day, momento: S.momento || defMom() }); if (s) { toast(`${s.nombre} registrado`); go('hoy'); } },
  newFromFood: el => { const f = S.foods.find(x => x.id === el.dataset.id); if (f) openDraft({ nombre: '', items: [foodItem(f)] }); },
  newDish: () => openDraft({ kind: 'dish', items: [] }),
  cancelDraft,
  editDish: el => { const d = S.dishes.find(x => x.id === el.dataset.id); if (d) openDraft({ kind: 'dish', id: d.id, nombre: d.nombre, foto: d.foto || null, items: JSON.parse(JSON.stringify(d.items)) }); },
  drFoto: () => $('f-dish').click(),
  drFotoRm: () => { const dr = S.draft; delete dr.fotoData; if (dr.foto) { dr.foto = null; dr.fotoRm = true; } render(); },
  dishFoto: el => { S.fotoFor = el.dataset.id; $('f-dish').click(); },
  viewSrc: el => sheet(`<img src="${el.src}" alt="" style="width:100%;border-radius:12px"><button class="btn alt full" data-a="closeSheet">Cerrar</button>`),
  viewFoto: el => { const p = el.dataset.p, u = S.urls[p]; if (!u) return; const d = S.dishes.find(x => x.foto === p);
    sheet(`<img src="${u}" alt="" style="width:100%;border-radius:12px;max-height:70vh;object-fit:contain;background:#000">${d ? `<div class="row"><b class="sp">${esc(d.nombre)}</b><span class="mu">${fmt(tot(d.items).kcal)} kcal</span></div><div class="grid2"><button class="btn alt" data-a="editDish" data-id="${d.id}">Editar plato</button><button class="btn" data-a="logDish" data-id="${d.id}" data-m="${S.momento || defMom()}">Registrar</button></div>` : '<button class="btn alt full" data-a="closeSheet">Cerrar</button>'}`); },
  gr: el => { const it = S.draft.items[+el.dataset.i]; const g = Number(it.gr) || 0; const st = g < 30 ? 5 : 10; it.gr = Math.max(0, Math.round((g + st * +el.dataset.n) / st) * st); const inp = el.parentNode.querySelector('input'); if (inp) inp.value = it.gr; refreshTotals(); },
  rmItem: el => { S.draft.items.splice(+el.dataset.i, 1); render(); },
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
    const row = { nombre: dr.nombre.trim(), items: cleanItems(dr.items) }; if (dr.foto || dr.fotoRm) row.foto = dr.foto || null;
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
    const row = { nombre: v('nombre'), kcal: n('kcal') || 1600, prot: n('prot') || 160, pct_c: pc, pct_g: pg, pct_p: Math.max(0, 100 - pc - pg), peso_obj: n('peso_obj'), altura: n('altura'), unidad: v('unidad') };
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
