/*
 * Prueba de la interfaz en Chromium (Playwright) con el backend real (.gs)
 * corriendo en la página sobre los servicios simulados.
 * Ejecutar:  node test/ui.test.js   (requiere playwright instalado)
 * Deja capturas en test/screenshots/.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(root, 'src', f), 'utf8');

function buildPage() {
  const gs = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.gs')).sort().map(src).join('\n');
  const runMock = `
    window.google = { script: { get run() {
      let ok = () => {}, fail = () => {};
      const p = new Proxy({}, { get(_, name) {
        if (name === 'withSuccessHandler') return (f) => { ok = f; return p; };
        if (name === 'withFailureHandler') return (f) => { fail = f; return p; };
        const delay = name === 'apiBootstrap' && localStorage.getItem('__slow') ? Number(localStorage.getItem('__slow')) : 20;
        return (...args) => setTimeout(() => {
          let r;
          try { r = window[name](...args); } catch (e) { return fail(e); }
          ok(JSON.parse(JSON.stringify(r === undefined ? null : r)));
        }, delay);
      } });
      return p;
    } } };`;
  const head = '<script>' + fs.readFileSync(path.join(__dirname, 'gas-mocks.js'), 'utf8') + '</script>' +
    '<script>' + gs + `
      // Para probar recargas: si se guardó la "base de datos" simulada, se restaura.
      (function () {
        var db = localStorage.getItem('__mockdb');
        if (!db) return;
        db = JSON.parse(db);
        Object.assign(__props, db.props);
        __SS.sheets = [];
        db.sheets.forEach(function (x) { var sh = __SS.insertSheet(x.name); sh.data = x.data; });
      })();
      setup(); __props.ANTHROPIC_API_KEY = "test";` + runMock + '</script>';
  return src('Index.html')
    .replace("<?!= include('Styles'); ?>", src('Styles.html').replace(/<link[^>]*fonts[^>]*>/g, '') + head)
    .replace("<?!= include('App'); ?>", src('App.html'));
}

(async () => {
  const outDir = path.join(__dirname, 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, 'page.html');
  fs.writeFileSync(file, buildPage());

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file://' + file);
  const shot = (n) => page.screenshot({ path: path.join(outDir, n + '.png'), fullPage: true });

  // 1. Crear usuario
  await page.waitForSelector('#nu-nombre');
  await shot('01-crear-usuario');
  await page.fill('#nu-nombre', 'Diego');
  await page.fill('#nu-pin', '1234');
  await page.fill('#nu-pin2', '1234');
  await page.click('[data-a="createUser"]');
  await page.waitForSelector('text=Entrenar sin rutina');
  await shot('02-home');

  // 2. Empezar sesión de gym: se abre el selector
  await page.click('[data-a="freeSess"]');
  await page.click('[data-a="viewMod"][data-id="gym"]');
  await page.waitForSelector('.sheet >> text=Empezar sesión libre');
  await page.click('[data-a="startMod"][data-id="gym"]');
  await page.waitForSelector('#pick-q');
  await shot('03-selector');
  // Etiquetas: Espalda + Mancuernas deja solo el remo con mancuerna; Barra suma dentro de Material.
  await page.click('[data-a="pickTag"][data-v="Espalda"]');
  assert.strictEqual(await page.locator('[data-a="pickTag"][data-v="Mancuernas"]').count(), 0, 'material oculto hasta abrir Filtros');
  await page.click('[data-a="pickMore"]');
  await page.click('[data-a="pickTag"][data-v="Mancuernas"]');
  assert.deepStrictEqual(await page.locator('[data-a="pickEx"] .nm > span:first-child').allTextContents(), ['Remo con mancuerna']);
  await page.click('[data-a="pickTag"][data-v="Barra"]');
  assert.strictEqual(await page.locator('[data-a="pickEx"]').count(), 3, 'Espalda y (Mancuernas o Barra)');
  await shot('03b-selector-etiquetas');
  await page.click('[data-a="pickClear"]');
  await page.click('[data-a="pickTag"][data-v="Pull"]');
  assert.ok(await page.locator('[data-a="pickTag"][data-v="Pecho"]').count() === 0, 'oculta etiquetas sin resultados');
  await page.click('[data-a="pickClear"]');
  await page.fill('#pick-q', 'pecho maq');
  await page.waitForSelector('[data-a="pickEx"][data-id="gym-press-de-pecho-en-maquina"]');
  assert.strictEqual(await page.locator('[data-a="pickEx"]').count(), 1, 'el buscador filtra');
  await page.click('[data-a="pickEx"][data-id="gym-press-de-pecho-en-maquina"]');
  await page.waitForSelector('text=Primera vez con este ejercicio');

  // 3. Peso con el teclado numérico: 47,5
  await page.click('[data-a="kp"][data-k="peso"]');
  for (const k of ['4', '7', ',', '5']) await page.click(`[data-a="kpKey"][data-v="${k}"]`);
  await shot('04-teclado');
  await page.click('[data-a="kpKey"][data-v="ok"]');
  assert.match(await page.textContent('[data-a="kp"][data-k="peso"]'), /47,5 kg/);

  // 4. Botones de salto: +10 y luego −(2,5)
  await page.click('[data-a="step"][data-k="peso"][data-v="10"]');
  await page.click('[data-a="inc"][data-k="peso"]');
  assert.match(await page.textContent('[data-a="kp"][data-k="peso"]'), /57,5 kg/);
  await page.click('[data-a="step"][data-k="peso"][data-v="2.5"]');
  await page.click('[data-a="dec"][data-k="peso"]');
  await page.click('[data-a="rir"][data-v="2"]');
  await page.click('[data-a="save"]');
  await page.waitForSelector('.set-row');
  assert.match(await page.textContent('.set-row'), /55 kg × 8 · RIR 2/);

  // 5. Repetir ×2
  await page.click('[data-a="repN"][data-v="2"]');
  await page.click('[data-a="repeat"]');
  assert.strictEqual(await page.locator('.set-row').count(), 3);
  await page.waitForFunction(() => !document.querySelector('.set-row .warn'), null, { timeout: 5000 });
  const saved = await page.evaluate(() => readRows_('sets').length);
  assert.strictEqual(saved, 3, 'las 3 series llegaron al Sheet');
  assert.match(await page.textContent('[data-a="save"]'), /Guardar serie 4/);

  // 5b. Editar la serie 2: lápiz, subir 2 reps, guardar cambios (llega al Sheet)
  await page.click('[data-a="editSet"] >> nth=1');
  await page.waitForSelector('text=Editando serie 2');
  assert.strictEqual(await page.locator('[data-a="repeat"]').count(), 0, 'sin repetir mientras se edita');
  await page.click('[data-a="inc"][data-k="reps"]');
  await page.click('[data-a="inc"][data-k="reps"]');
  await shot('05b-editar-serie');
  await page.click('[data-a="saveEdit"]');
  assert.match(await page.locator('.set-row').nth(1).textContent(), /55 kg × 10/);
  await page.waitForFunction(() => readRows_('sets').some((r) => r.n === 2 && r.reps === 10), null, { timeout: 5000 });
  assert.match(await page.textContent('[data-a="save"]'), /Guardar serie 4/);
  // Cancelar no cambia nada
  await page.click('[data-a="editSet"] >> nth=0');
  await page.click('[data-a="inc"][data-k="reps"]');
  await page.click('[data-a="cancelEdit"]');
  assert.match(await page.locator('.set-row').nth(0).textContent(), /55 kg × 8/);

  // 6. Claude
  await page.click('[data-a="ai"]');
  await page.waitForSelector('.aibox');
  await page.click('[data-a="aiApply"]');
  assert.match(await page.textContent('[data-a="kp"][data-k="peso"]'), /52,5 kg/);
  await shot('05-sesion');

  // 7. Sin conexión: la serie queda en el móvil (⏳) y se envía al volver
  await page.evaluate(() => { window.__realSave = window.apiSaveSets; window.apiSaveSets = () => { throw new Error('Sin red'); }; });
  await page.click('[data-a="save"]');
  await page.waitForSelector('#toast.err');
  assert.ok(await page.locator('.set-row .warn').count() === 1, 'serie pendiente marcada');
  assert.strictEqual(await page.evaluate(() => readRows_('sets').length), 3);
  await shot('06-sin-conexion');
  await page.evaluate(() => { window.apiSaveSets = window.__realSave; window.dispatchEvent(new Event('online')); });
  await page.waitForFunction(() => readRows_('sets').length === 4, null, { timeout: 5000 });

  // 8. Terminar sesión (dos toques) y volver al inicio
  await page.click('[data-a="finish"]');
  await page.click('[data-a="finish"]');
  await page.waitForSelector('text=Entrenar sin rutina');

  // 9. Nueva sesión: el ejercicio se precarga con la serie 1 de la vez anterior
  await page.click('[data-a="freeSess"]');
  await page.click('[data-a="viewMod"][data-id="gym"]');
  await page.waitForSelector('.sheet >> text=Empezar sesión libre');
  await page.click('[data-a="startMod"][data-id="gym"]');
  await page.waitForSelector('#pick-q');
  await page.fill('#pick-q', 'pecho maq');
  await page.click('[data-a="pickEx"][data-id="gym-press-de-pecho-en-maquina"]');
  await page.waitForSelector('text=precargado de la última vez');
  assert.match(await page.textContent('[data-a="kp"][data-k="peso"]'), /55 kg/);
  await shot('07-precarga');

  // 10. Crear ejercicio nuevo desde el selector
  await page.click('[data-a="openPicker"] >> nth=0');
  await page.fill('#pick-q', 'Press Hammer');
  await page.click('[data-a="newEx"]');
  await page.selectOption('#cx-grupo', 'Pecho');
  await page.click('[data-a="createEx"]');
  await page.waitForSelector('.ex-tab.on >> text=Press Hammer');
  await shot('08-ejercicio-nuevo');

  // 11. Perfil y análisis semanal
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.click('[data-a="review"]');
  await page.waitForSelector('text=Entrenaste 2 días.');

  // 12. Insights: recalcular, verlos en Inicio y aplicar el peso sugerido
  await page.click('[data-a="insRefresh"]');
  await page.waitForSelector('text=Insights actualizados');
  await shot('09-perfil');

  await page.click('[data-a="nav"][data-v="train"] >> nth=0');
  await page.click('[data-a="selEx"][data-id="gym-press-de-pecho-en-maquina"]');
  await page.waitForSelector('.ins >> text=Press de pecho en máquina: sube a 57,5 kg');
  await page.click('[data-a="insApply"]');
  assert.match(await page.textContent('[data-a="kp"][data-k="peso"]'), /57,5 kg/);
  await page.waitForSelector('text=según el insight de hoy');
  await shot('10-insight-ejercicio');
  await page.click('[data-a="save"]');
  await page.waitForFunction(() => !document.querySelector('.set-row .warn'), null, { timeout: 5000 });
  await page.click('[data-a="finish"]');
  await page.click('[data-a="finish"]');
  await page.waitForSelector('text=Insights de hoy');
  await shot('11-insights-inicio');

  // 13. Progreso: resumen, evolución, gráfica por ejercicio y detalle de sesión
  await page.click('[data-a="nav"][data-v="progress"] >> nth=0');
  await page.waitForSelector('text=Evolución');
  await page.waitForSelector('text=MÁS EVOLUCIÓN');
  await shot('12-progreso');
  await page.click('[data-a="progDays"][data-v="7"]');
  await page.waitForSelector('text=Evolución');
  await page.click('[data-a="progEx"][data-id="gym-press-de-pecho-en-maquina"] >> nth=0');
  await page.waitForSelector('svg.chart');
  assert.strictEqual(await page.locator('svg.chart .pt').count(), 2, 'un punto por sesión');
  await page.click('[data-a="progTip"][data-v="0"]', { force: true });
  await page.waitForSelector('.tipline >> text=mejor serie');
  await shot('13-progreso-ejercicio');
  await page.click('[data-a="progBack"]');
  await page.click('[data-a="progSess"] >> nth=0');
  await page.waitForSelector('.sess-detail');

  // 14. Progreso: ranking de series y mapa muscular (pecho trabajado = verde)
  await page.click('[data-a="progDays"][data-v="30"]');
  await page.waitForSelector('text=Series por ejercicio');
  await page.waitForSelector('svg.bodymap');
  const pechoFill = await page.getAttribute('svg.bodymap .mu[data-m="pecho"] >> nth=0', 'fill');
  const gemFill = await page.getAttribute('svg.bodymap .mu[data-m="gemelos"] >> nth=0', 'fill');
  assert.strictEqual(pechoFill, 'rgb(74,222,128)', 'el músculo más trabajado sale verde');
  assert.strictEqual(gemFill, 'rgb(255,107,91)', 'el no trabajado sale rojo');
  await page.locator('text=Mapa muscular').scrollIntoViewIfNeeded();
  await shot('14-mapa-muscular');
  await page.click('[data-a="progSex"][data-v="mujer"] >> nth=0');
  await page.waitForSelector('[data-a="progSex"][data-v="mujer"].on');
  await shot('14b-mapa-mujer');

  // 15. Peso y cuerpo
  await page.click('[data-a="progTab"][data-v="body"]');
  await page.waitForSelector('text=Aún no hay mediciones');
  await page.click('[data-a="bodyForm"]');
  await page.fill('#bd-peso_kg', '105,2');
  await page.fill('#bd-grasa_pct', '34,4');
  await page.click('[data-a="saveBody"]');
  await page.waitForSelector('text=Medición guardada');
  await page.click('[data-a="bodyForm"]');
  await page.fill('#bd-fecha', '2026-11-30');
  await page.fill('#bd-peso_kg', '105,7');
  await page.click('[data-a="saveBody"]');
  await page.waitForSelector('svg.chart .ln');
  await shot('15-cuerpo');

  // 16. Rutinas: crear "Día 1 · Upper A" con 2 ejercicios
  await page.click('[data-a="nav"][data-v="train"] >> nth=0');
  await page.click('[data-a="homeTab"][data-v="routines"]');
  await page.click('[data-a="newRoutine"] >> nth=0');
  await page.click('[data-a="rTipo"][data-v="Upper A"]');
  await page.click('[data-a="rAdd"]');
  await page.fill('#pick-q', 'pecho maq');
  await page.click('[data-a="pickEx"][data-id="gym-press-de-pecho-en-maquina"]');
  await page.fill('#pick-q', 'remo en maq');
  await page.click('[data-a="pickEx"][data-id="gym-remo-en-maquina"]');
  await page.click('[data-a="closeSheet"] >> nth=-1');
  assert.strictEqual(await page.locator('.ritem').count(), 2);
  await page.click('[data-a="rSeries"][data-i="1"][data-v="1"]');
  await page.fill('#ri-obj-1', '8–10');
  await page.click('[data-a="rMove"][data-i="1"][data-v="-1"]');
  assert.strictEqual(await page.inputValue('#ri-obj-0'), '8–10', 'el objetivo se mueve con su ejercicio');
  await shot('16-editor-rutina');
  await page.click('[data-a="rSave"]');
  await page.waitForSelector('text=Rutina guardada');
  const rut = await page.evaluate(() => readRows_('routines')[0]);
  assert.strictEqual(rut.tipo, 'Upper A');
  // Segunda rutina para comprobar la rotación
  await page.click('[data-a="newRoutine"] >> nth=0');
  await page.fill('#re-tipo', 'Lower A');
  await page.click('[data-a="rAdd"]');
  await page.fill('#pick-q', 'prensa');
  await page.click('[data-a="pickEx"] >> nth=0');
  await page.click('[data-a="closeSheet"] >> nth=-1');
  await page.click('[data-a="rSave"]');
  await page.waitForSelector('text=Día 2 · Lower A');
  await shot('17-rutinas');

  // 17. Iniciar: "Hoy te toca" y sesión con los ejercicios ya cargados
  await page.click('[data-a="homeTab"][data-v="start"]');
  await page.waitForSelector('text=HOY TE TOCA');
  await shot('18-hoy-toca');
  // Ver otra rutina NO empieza la sesión
  await page.click('[data-a="viewRut"][aria-label="Día 2 · Lower A"]');
  await page.waitForSelector('text=VISTA PREVIA');
  assert.match(await page.textContent('.today .rut-list'), /Prensa/);
  assert.strictEqual(await page.evaluate(() => readRows_('sessions').filter((x) => !x.fin).length), 0, 'mirar no abre sesión');
  await shot('18b-vista-previa');
  await page.click('[data-a="viewRut"][aria-label="Día 1 · Upper A"]');
  await page.waitForSelector('text=HOY TE TOCA');
  await page.click('.today [data-a="startRut"]');
  await page.waitForSelector('.ex-tab .cnt');
  assert.strictEqual(await page.locator('[data-a="selEx"]').count(), 2, 'los 2 ejercicios de la rutina como pestañas');
  assert.match(await page.textContent('.ex-tab.on'), /0\/4/, 'el remo pide 4 series');
  // Etiquetas de rutina en el selector, con la del día marcada
  await page.click('[data-a="openPicker"] >> nth=0');
  await page.waitForSelector('[data-a="pickRut"].on');
  assert.strictEqual(await page.locator('[data-a="pickEx"]').count(), 2, 'filtrado por la rutina de hoy');
  await shot('19-selector-rutina');
  await page.click('[data-a="pickRut"][data-v=""]');
  assert.ok(await page.locator('[data-a="pickEx"]').count() > 2);
  await page.click('[data-a="closeSheet"] >> nth=-1');

  // 18. Quitar un ejercicio con series (doble toque) y cambiar otro
  await page.click('[data-a="save"]');
  await page.waitForFunction(() => !document.querySelector('.set-row .warn'), null, { timeout: 5000 });
  const exQuit = await page.getAttribute('.ex-tab.on', 'data-id');
  await page.click('[data-a="rmEx"]');
  await page.waitForSelector('text=Toca otra vez: borra 1 serie');
  await shot('20-quitar-ejercicio');
  await page.click('[data-a="rmEx"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-a="selEx"]').length === 1);
  await page.waitForFunction((id) => !readRows_('sets').some((r) => r.exercise_id === id && r.session_id === readRows_('sessions').slice(-1)[0].id), exQuit, { timeout: 5000 });
  // Alternativas: mismos músculos, sustituye en su lugar y hereda el objetivo de la rutina
  await page.waitForSelector('[data-a="altEx"]');
  const before = await page.getAttribute('.ex-tab.on', 'data-id');
  const altNames = await page.locator('[data-a="altEx"]').allTextContents();
  assert.ok(altNames.length >= 2 && altNames.length <= 3, 'entre 2 y 3 alternativas: ' + altNames.join(' | '));
  await shot('20b-alternativas');
  await page.click('[data-a="altEx"] >> nth=0');
  await page.waitForSelector('text=EN LUGAR DE');
  assert.strictEqual(await page.locator('[data-a="selEx"]').count(), 1, 'reemplaza, no agrega');
  assert.notStrictEqual(await page.getAttribute('.ex-tab.on', 'data-id'), before);
  assert.match(await page.textContent('.ex-tab.on'), /0\/3/, 'hereda las 3 series de la rutina');
  await page.click('[data-a="swapEx"]');
  await page.waitForSelector('.sheet h2 >> text=Cambiar');
  assert.ok(await page.locator('[data-a="pickTag"][aria-pressed="true"]').count() === 1, 'filtrado por el músculo');
  await page.click('[data-a="pickEx"] >> nth=0');
  assert.strictEqual(await page.locator('[data-a="selEx"]').count(), 1);
  await page.click('[data-a="rmEx"]');
  assert.strictEqual(await page.locator('[data-a="selEx"]').count(), 0);

  // 19. Cancelar sesión: borra la sesión y sus series
  await page.click('[data-a="openPicker"] >> nth=0');
  await page.fill('#pick-q', 'pecho maq');
  await page.click('[data-a="pickEx"][data-id="gym-press-de-pecho-en-maquina"]');
  await page.click('[data-a="save"]');
  await page.waitForFunction(() => !document.querySelector('.set-row .warn'), null, { timeout: 5000 });
  const nSets = await page.evaluate(() => readRows_('sets').length);
  const nSess = await page.evaluate(() => readRows_('sessions').length);
  await page.click('[data-a="cancelSess"]');
  await page.waitForSelector('text=se borra todo lo de esta sesión');
  await shot('21-cancelar');
  await page.click('[data-a="cancelSess"]');
  await page.waitForSelector('text=Sesión cancelada');
  assert.strictEqual(await page.evaluate(() => readRows_('sets').length), nSets - 1);
  assert.strictEqual(await page.evaluate(() => readRows_('sessions').length), nSess - 1);
  await page.waitForSelector('text=HOY TE TOCA');
  assert.match(await page.textContent('.today'), /Día 1 · Upper A/, 'cancelada no cuenta: sigue tocando el día 1');

  // 20. Historial y semana
  await page.click('[data-a="homeTab"][data-v="history"]');
  await page.waitForSelector('[data-a="histSess"]');
  await page.click('[data-a="histSess"] >> nth=0');
  await page.waitForSelector('.sess-detail');
  await shot('22-historial');
  await page.click('[data-a="homeTab"][data-v="week"]');
  await page.waitForSelector('text=Series por grupo');
  await shot('23-semana');

  // 21. Dieta: registrar alimento con gramos, receta y a mano
  await page.click('[data-a="nav"][data-v="diet"] >> nth=0');
  await page.waitForSelector('text=Desayuno');
  await page.click('[data-a="addMeal"][data-v="Almuerzo"]');
  await page.fill('#food-q', 'pechuga');
  await page.click('[data-a="selFood"][data-id="G001"]');
  await page.click('[data-a="gramSize"][data-v="50"]');
  await page.click('[data-a="gramStep"][data-v="1"]');
  assert.match(await page.textContent('[data-a="kpGrams"]'), /200 g/);
  await shot('24-registrar-alimento');
  await page.click('[data-a="saveFood"]');
  await page.waitForSelector('text=Registrado en Almuerzo');
  await page.waitForSelector('.food-row >> text=Pechuga de pollo');
  assert.match(await page.textContent('.food-row'), /240 kcal/);
  await page.click('[data-a="addMeal"][data-v="Cena"]');
  await page.click('[data-a="addTab"][data-v="recipes"]');
  await page.click('[data-a="selRecipe"][data-id="R-salmon-patata"]');
  await page.click('[data-a="saveRecipeMeal"]');
  await page.waitForSelector('.food-row >> text=Salmón con patata');
  await page.click('[data-a="addMeal"][data-v="Snack"]');
  await page.click('[data-a="addTab"][data-v="manual"]');
  await page.fill('#mn-desc', 'Croqueta del bar');
  await page.fill('#mn-kcal', '120');
  await page.fill('#mn-p', '4');
  await page.click('[data-a="saveManual"]');
  await page.waitForSelector('.food-row >> text=Croqueta del bar');
  await shot('25-dieta-hoy');
  // Borrar con doble toque
  await page.click('.food-row:has-text("Croqueta") [data-a="delMeal"]');
  await page.click('.food-row:has-text("Croqueta") [data-a="delMeal"]');
  await page.waitForFunction(() => !document.body.textContent.includes('Croqueta del bar'));

  // 22. Crear alimento nuevo desde la etiqueta
  await page.click('[data-a="addMeal"][data-v="Merienda"]');
  await page.fill('#food-q', 'skyr');
  await page.click('[data-a="newFood"]');
  await page.fill('#nf-nombre', 'Skyr natural');
  await page.fill('#nf-kcal', '63'); await page.fill('#nf-p', '11'); await page.fill('#nf-c', '4'); await page.fill('#nf-g', '0,2');
  await page.click('[data-a="saveNewFood"]');
  await page.waitForSelector('[data-a="kpGrams"]');
  await page.click('[data-a="closeSheet"] >> nth=-1');

  // 23. Crear plato: proteína + carbo + vegetal + grasa, registrar y guardar como receta
  await page.click('[data-a="dietTab"][data-v="plate"]');
  await page.click('[data-a="slotPick"][data-i="0"]');
  await page.click('[data-a="slotFood"][data-id="G003"]');
  await page.click('[data-a="slotPick"][data-i="1"]');
  await page.click('[data-a="slotFood"][data-id="G011"]');
  await page.click('[data-a="slotPick"][data-i="2"]');
  await page.click('[data-a="slotFood"][data-id="G015"]');
  await page.click('[data-a="slotPick"][data-i="3"]');
  await page.click('[data-a="slotFood"][data-id="G020"]');
  await page.click('[data-a="slotG"][data-i="0"][data-v="1"]');
  await page.waitForSelector('text=Tu plato');
  await shot('26-crear-plato');
  await page.fill('#plate-name', 'Salmón con boniato');
  await page.click('[data-a="plateSave"]');
  await page.waitForSelector('text=Receta guardada');
  await page.click('[data-a="plateTipo"][data-v="Cena"]');
  await page.click('[data-a="plateLog"]');
  await page.waitForSelector('text=Plato registrado en Cena');
  await page.waitForSelector('.food-row >> text=Boniato', { timeout: 5000 }).catch(() => page.waitForSelector('.food-row >> text=Batata'));

  // 24. Recetas y progreso de la dieta
  await page.click('[data-a="dietTab"][data-v="recipes"]');
  await page.waitForSelector('text=Salmón con boniato');
  await page.click('[data-a="openRecipe"][data-id="R-pollo-arroz"]');
  await page.waitForSelector('.pasos');
  await shot('27-receta');
  await page.click('[data-a="closeSheet"] >> nth=-1');
  await page.click('[data-a="dietTab"][data-v="progress"]');
  await page.waitForSelector('text=Calorías por día');
  await shot('28-dieta-progreso');

  // 25. Perfil: objetivos
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.fill('#pf-kcal', '1600');
  await page.fill('#pf-prot', '160');
  await page.fill('#pf-pp', '40'); await page.fill('#pf-pc', '40'); await page.fill('#pf-pg', '20');
  await page.click('[data-a="saveTargets"]');
  await page.waitForSelector('text=Objetivos guardados');
  await page.click('[data-a="nav"][data-v="diet"] >> nth=0');
  await page.click('[data-a="dietTab"][data-v="today"]');
  await page.waitForFunction(() => /\/ 1\.?600 kcal/.test((document.querySelector('.big') || {}).textContent || ''));
  await shot('29-dieta-con-objetivos');

  // 26. Objetivo de entreno: fuerza + movilidad
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.click('[data-a="setGoal"][data-v="fuerza"]');
  await page.waitForSelector('text=Objetivo: Ganar fuerza');
  await page.click('[data-a="toggleMob"]');
  await page.waitForSelector('[data-a="toggleMob"].on');
  assert.strictEqual(await page.evaluate(() => readRows_('users')[0].objetivo_entreno), 'fuerza');
  await page.click('[data-a="applyGoal"]');
  await page.waitForSelector('text=ajustados a ganar fuerza');
  await page.locator('text=Objetivo de entreno').scrollIntoViewIfNeeded();
  await shot('30-objetivo');
  await page.click('[data-a="nav"][data-v="train"] >> nth=0');
  await page.click('[data-a="homeTab"][data-v="start"]');
  await page.waitForSelector('.goal-card >> text=Ganar fuerza');
  assert.match(await page.textContent('.goal-card'), /3–6/);
  assert.match(await page.textContent('.today .rut-list'), /3–6/, 'la rutina ya muestra las reps de fuerza');
  assert.strictEqual(await page.locator('[data-a="viewMod"][data-id="gym"]').count(), 0, 'sin lista de sesión libre en Iniciar');
  await page.click('.goal-card [data-a="viewMod"][data-id="movilidad"]');
  await page.waitForSelector('.sheet >> text=90/90 de cadera');
  await page.click('[data-a="closeSheet"] >> nth=-1');
  await shot('31-inicio-objetivo');

  // 27. Temas: 4 paletas y modo claro
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.click('[data-a="setPalette"][data-v="oceano"]');
  await page.click('[data-a="setMode"][data-v="light"]');
  assert.strictEqual(await page.getAttribute('html', 'data-theme'), 'oceano');
  assert.strictEqual(await page.getAttribute('html', 'data-mode'), 'light');
  await page.click('[data-a="nav"][data-v="train"] >> nth=0');
  await shot('32-claro-oceano');
  assert.deepStrictEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('pf_theme'))), { palette: 'oceano', mode: 'light' }, 'el tema se guarda en el dispositivo');
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.click('[data-a="setPalette"][data-v="violeta"]');
  await page.click('[data-a="setMode"][data-v="dark"]');
  await page.click('[data-a="nav"][data-v="progress"] >> nth=0');
  await page.click('[data-a="progTab"][data-v="train"]');
  await page.waitForSelector('text=Series por ejercicio');
  await shot('33-oscuro-violeta');
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.click('[data-a="setPalette"][data-v="coral"]');
  await page.click('[data-a="setMode"][data-v="light"]');
  await shot('33b-perfil-claro');
  await page.click('[data-a="nav"][data-v="diet"] >> nth=0');
  await page.waitForSelector('text=Desayuno');
  await shot('34-claro-coral-dieta');
  // 27b. Abrir con el servidor lento: se pinta al instante con lo guardado y luego se actualiza
  await page.click('[data-a="nav"][data-v="train"] >> nth=0');
  await page.click('[data-a="homeTab"][data-v="start"]');
  await page.waitForSelector('.goal-card');
  await page.evaluate(() => {
    localStorage.setItem('__mockdb', JSON.stringify({ props: __props, sheets: __SS.sheets.map((x) => ({ name: x.name, data: x.data })) }));
    localStorage.setItem('__slow', '2500');
    localStorage.removeItem('pf_perf');
  });
  await page.reload();
  const t0 = Date.now();
  await page.waitForSelector('.goal-card', { timeout: 1500 });
  const firstPaint = Date.now() - t0;
  assert.ok(firstPaint < 1500, 'pinta desde lo guardado sin esperar al servidor (' + firstPaint + ' ms)');
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('pf_perf')) || []).some((x) => x.f === 'apiBootstrap'), null, { timeout: 6000 });
  assert.ok(await page.locator('.goal-card').count() === 1, 'sigue en Iniciar tras actualizar');
  await page.evaluate(() => { localStorage.removeItem('__slow'); });
  await page.click('[data-a="nav"][data-v="diet"] >> nth=0');
  await page.waitForSelector('text=Desayuno');
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.waitForSelector('text=Rendimiento');
  const perfRows = await page.locator('.card:has-text("Rendimiento") tbody tr').allTextContents();
  assert.ok(perfRows.some((r) => /Abrir \(servidor\)/.test(r)) && perfRows.some((r) => /arranque \(guardado\)/.test(r)), perfRows.join(' | '));
  await page.locator('text=Rendimiento').scrollIntoViewIfNeeded();
  await shot('37-rendimiento');
  await page.evaluate(() => localStorage.removeItem('__mockdb'));

  // 28. Usuario nuevo: ve los planes y adopta uno
  await page.evaluate(() => { localStorage.setItem('pf_theme', JSON.stringify({ palette: 'lima', mode: 'dark' })); document.documentElement.setAttribute('data-mode', 'dark'); document.documentElement.setAttribute('data-theme', 'lima'); });
  await page.click('[data-a="nav"][data-v="profile"] >> nth=0');
  await page.click('[data-a="logout"]');
  await page.click('[data-a="showCreate"]');
  await page.fill('#nu-nombre', 'Laura');
  await page.fill('#nu-pin', '5555'); await page.fill('#nu-pin2', '5555');
  await page.click('[data-a="createUser"]');
  await page.waitForSelector('text=Elige un plan');
  assert.ok(await page.locator('[data-a="viewPlan"]').count() >= 4);
  await shot('35-usuario-nuevo-planes');
  await page.click('[data-a="viewPlan"][data-id="full-body"]');
  await page.waitForSelector('.sheet >> text=Full body A');
  assert.match(await page.locator('.sheet .between:has-text("Plancha")').textContent(), /3 series/, 'la plancha (tiempo) no muestra reps');
  await shot('36-vista-plan');
  await page.click('[data-a="adoptPlan"]');
  await page.waitForSelector('text=3 rutinas agregadas');
  await page.waitForSelector('text=HOY TE TOCA');
  assert.match(await page.textContent('.today'), /Full body A/);
  assert.strictEqual(await page.evaluate(() => readRows_('routines').filter((r) => r.tipo === 'Full body A').length), 1);
  await page.click('[data-a="homeTab"][data-v="routines"]');
  await page.click('[data-a="openPlans"]');
  await page.click('[data-a="viewPlan"][data-id="casa"]');
  await page.waitForSelector('text=Sumar a mis rutinas');
  await page.click('[data-a="closeSheet"] >> nth=-1');
  await browser.close();

  if (errors.length) { console.error('Errores en la página:\n' + errors.join('\n')); process.exit(1); }
  console.log('UI OK — capturas en test/screenshots/');
})().catch((e) => { console.error(e); process.exit(1); });
