#!/usr/bin/env node
/* Un cambio hecho en una planta, llevarlo a otra (cada planta tiene su copia del código: nada pasa solo de una a otra).
 *
 *   node herramientas/llevar.mjs atc cdu               lo que hay sin guardar en git en plantas/atc → plantas/cdu
 *   node herramientas/llevar.mjs atc cdu,tmz 1a2b3c4   lo que ese commit cambió en plantas/atc → las otras dos (o un rango: a1b2..c3d4)
 *   node herramientas/llevar.mjs --revisar 1a2b3c4     un ERROR arreglado en una planta, ¿las demás todavía lo tienen? (no cambia nada)
 *
 * No publica ni hace commit: deja el cambio en la carpeta de la otra planta para revisarlo con git diff, correr sus pruebas y hacer su commit
 * nombrándola en el título. Donde la otra planta ya es distinta, git deja las dos versiones marcadas (<<<<<<<) para decidir a mano.
 * No lleva las reglas (api/plantas/<clave>.json) ni los archivos que la otra planta no tiene: lo dice. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { plantas, RAIZ } from './plantas.mjs';

const todas = plantas(), uso = () => { console.error(`Uso: node herramientas/llevar.mjs <${todas.join('|')}> <a cuáles, con comas> [commit o rango]\n     node herramientas/llevar.mjs --revisar <commit>`); process.exit(1); };
const git = (args, entra) => { const r = spawnSync('git', args, { cwd: RAIZ, input: entra, encoding: 'buffer', maxBuffer: 256 << 20 }); return { bien: r.status === 0, sale: r.stdout, err: String(r.stderr) }; };
const rango = (v) => (v.includes('..') ? [v] : [v + '^!']);
/** Los archivos que cambia, y si se crean ahí. */
const cambiados = (de, v) => String(git(['diff', '--name-status', '--no-renames', '-z', '--relative=plantas/' + de + '/', ...(v ? rango(v) : ['HEAD']), '--', `plantas/${de}/`]).sale).split('\0').reduce((l, x, i, t) => (i % 2 ? [...l, { f: x, nuevo: t[i - 1] === 'A' }] : l), []);
const parche = (de, v, fs) => (fs.length ? git(['diff', '--binary', '--full-index', '--no-renames', '--relative=plantas/' + de + '/', ...(v ? rango(v) : ['HEAD']), '--', ...fs.map((f) => `plantas/${de}/${f}`)]).sale : Buffer.alloc(0));
const sePuede = (a, c) => (/^api\/plantas\//.test(c.f) ? 'son reglas de su planta' : !c.nuevo && !existsSync(join(RAIZ, 'plantas', a, c.f)) ? `${a} no lo tiene` : '');

if (process.argv[2] === '--revisar') {
  const v = process.argv[3]; if (!v || !git(['cat-file', '-e', v.split('..').pop() + '^{commit}']).bien) uso();
  const de = todas.filter((p) => cambiados(p, v).length);
  if (!de.length) { console.log('Ese commit no cambió ninguna planta.'); process.exit(0); }
  let falta = 0;
  for (const p of todas) {
    if (de.includes(p)) { console.log(`  ${p.padEnd(8)} lo cambió ese commit`); continue; }
    const cs = cambiados(de[0], v).filter((c) => !/^(tests|docs|CLAUDE\.md)/.test(c.f)), l = [];
    for (const c of cs) {
      const no = sePuede(p, c); if (no) { l.push(`· ${c.f}: ${no}`); continue; }
      const x = parche(de[0], v, [c.f]), en = ['--directory=plantas/' + p];
      if (git(['apply', '--check', '-R', ...en], x).bien) l.push(`✔ ${c.f}: ya lo tiene`);
      else if (git(['apply', '--check', ...en], x).bien) { l.push(`✘ ${c.f}: LE FALTA`); falta++; }
      else { l.push(`? ${c.f}: ahí ya es distinto, revísalo a mano`); falta++; }
    }
    console.log(`  ${p.padEnd(8)} ${l.join('\n' + ' '.repeat(11))}`);
  }
  console.log(falta ? `\nPara llevarlo: node herramientas/llevar.mjs ${de[0]} <planta> ${v}` : '\nNinguna lo tiene pendiente.');
  process.exit(0);
}

const [de, aCuales = '', v = ''] = process.argv.slice(2), a = aCuales.split(',').filter(Boolean);
if (!todas.includes(de) || !a.length || a.some((x) => !todas.includes(x) || x === de)) uso();
if (v && !git(['cat-file', '-e', v.split('..').pop() + '^{commit}']).bien) { console.error(`No existe el commit ${v}`); process.exit(1); }
if (!v) {                                                      // también los archivos nuevos: sin esto git no los ve y a la otra planta le faltarían
  const nuevos = String(git(['ls-files', '-o', '--exclude-standard', '-z', '--', `plantas/${de}/`]).sale).split('\0').filter(Boolean);
  if (nuevos.length) git(['add', '--', ...nuevos]);
}
const cs = cambiados(de, v);
if (!cs.length) { console.log(`No hay cambios de ${de} que llevar${v ? ' en ' + v : ' (sin guardar en git)'}.`); process.exit(1); }
let choques = 0;
for (const p of a) {
  const van = [];
  for (const c of cs) { const no = sePuede(p, c); if (no) console.log(`  ${p}: no se lleva ${c.f} (${no})`); else van.push(c.f); }
  if (!van.length) continue;
  const r = git(['apply', '--3way', '--whitespace=nowarn', '--directory=plantas/' + p], parche(de, v, van));
  const ch = [...r.err.matchAll(/^U (.*)$/gm)].map((m) => m[1]);
  if (!r.bien && !ch.length) { console.log(`  ${p}: NO se pudo llevar\n${r.err}`); choques++; continue; }
  git(['reset', '-q', '--', `plantas/${p}/`]);                // que quede sin preparar: se revisa y se guarda aparte
  console.log(`  ${p}: ${van.length} archivos${ch.length ? `; ${ch.length} con las dos versiones marcadas (<<<<<<<), decide a mano:\n     ` + ch.join('\n     ') : ', sin choques'}`);
  choques += ch.length;
}
console.log(`\nRevisa con git diff y corre sus pruebas: bash herramientas/probar.sh ${a[0]}`);
process.exit(choques ? 2 : 0);
