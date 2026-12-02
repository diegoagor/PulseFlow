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
        return (...args) => setTimeout(() => {
          let r;
          try { r = window[name](...args); } catch (e) { return fail(e); }
          ok(JSON.parse(JSON.stringify(r === undefined ? null : r)));
        }, 20);
      } });
      return p;
    } } };`;
  const head = '<script>' + fs.readFileSync(path.join(__dirname, 'gas-mocks.js'), 'utf8') + '</script>' +
    '<script>' + gs + '\nsetup(); __props.ANTHROPIC_API_KEY = "test";' + runMock + '</script>';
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
  await page.waitForSelector('text=¿Qué entrenas hoy?');
  await shot('02-home');

  // 2. Empezar sesión de gym: se abre el selector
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
  await page.waitForSelector('text=¿Qué entrenas hoy?');

  // 9. Nueva sesión: el ejercicio se precarga con la serie 1 de la vez anterior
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
  await browser.close();

  if (errors.length) { console.error('Errores en la página:\n' + errors.join('\n')); process.exit(1); }
  console.log('UI OK — capturas en test/screenshots/');
})().catch((e) => { console.error(e); process.exit(1); });
