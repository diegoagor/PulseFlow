/*
 * Genera dist/ con la app en DOS archivos, para pegarla a mano en el editor
 * de Apps Script sin usar clasp:
 *   dist/Codigo.gs   → todo el backend
 *   dist/Index.html  → toda la interfaz (estilos y JS incluidos)
 * Uso: node scripts/build-single.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(root, 'src', f), 'utf8');
const order = ['Config.gs', 'Db.gs', 'Seed.gs', 'Tags.gs', 'Setup.gs', 'Auth.gs', 'Api.gs', 'Routines.gs', 'Goals.gs', 'Plans.gs', 'SeedNutrition.gs', 'Diet.gs', 'Body.gs', 'Claude.gs', 'Insights.gs', 'Code.gs'];
const all = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.gs'));
const missing = all.filter((f) => !order.includes(f));
if (missing.length) throw new Error('Añade a la lista de build-single.js: ' + missing.join(', '));

const banner = '// PulseFlow — archivo generado por scripts/build-single.js. No lo edites a mano:\n' +
  '// edita src/ en el repo y vuelve a generarlo.\n\n';
// CODE_VERSION = huella del código: cada versión nueva invalida la caché del servidor de la anterior.
const hash = require('crypto').createHash('sha1').update(all.sort().map(src).join('') + src('App.html')).digest('hex').slice(0, 10);
const gs = banner + order.map((f) => '// ===== ' + f + ' =====\n' + src(f)).join('\n\n')
  .replace(/var CODE_VERSION = '[^']*';/, "var CODE_VERSION = '" + hash + "';");
const html = src('Index.html')
  .replace("<?!= include('Styles'); ?>", () => src('Styles.html'))
  .replace("<?!= include('App'); ?>", () => src('App.html'));
if (html.includes('<?')) throw new Error('Quedó un scriptlet sin resolver en Index.html');

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'Codigo.gs'), gs);
fs.writeFileSync(path.join(root, 'dist', 'Index.html'), html);
console.log('dist/Codigo.gs (' + gs.length + ' car.) y dist/Index.html (' + html.length + ' car.) generados');
