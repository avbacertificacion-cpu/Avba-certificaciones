#!/usr/bin/env node
/* ¿En qué se distinguen las plantas?
 *   node herramientas/comparar.mjs                      todas: qué archivos no son iguales, cuáles no están en todas y qué reglas cambian
 *   node herramientas/comparar.mjs cdu tmz              esas dos: cuánto cambia cada archivo
 *   node herramientas/comparar.mjs cdu tmz medico.html  el detalle de un archivo (o de una carpeta: api/)
 * Sólo mira lo que se publica (sin pruebas ni documentos), tal como está en la carpeta de trabajo. */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { archivosDe, plantas, RAIZ } from './plantas.mjs';

const todas = plantas(), args = process.argv.slice(2);
const mal = args.slice(0, 2).filter((p) => !todas.includes(p));
if (args.length && (args.length < 2 || mal.length)) { console.error(`Uso: node herramientas/comparar.mjs [<${todas.join('|')}> <${todas.join('|')}> [archivo]]`); process.exit(1); }

if (args.length) {
  const [a, b, f = ''] = args, ruta = (p) => join('plantas', p, f);
  // Los archivos con git (sin índice): los que se publican de cada una
  if (f) { process.exit(spawnSync('git', ['--no-pager', 'diff', '--no-index', '--color=auto', '--', ruta(a), ruta(b)], { cwd: RAIZ, stdio: 'inherit' }).status > 1 ? 1 : 0); }
  const fa = new Set(archivosDe(a)), fb = new Set(archivosDe(b));
  let n = 0;
  for (const x of [...new Set([...fa, ...fb])].sort()) {
    if (!fb.has(x)) { console.log(`  sólo en ${a}    ${x}`); n++; continue; }
    if (!fa.has(x)) { console.log(`  sólo en ${b}    ${x}`); n++; continue; }
    const A = readFileSync(join(RAIZ, 'plantas', a, x)), B = readFileSync(join(RAIZ, 'plantas', b, x));
    if (A.equals(B)) continue;
    const r = spawnSync('git', ['diff', '--no-index', '--numstat', '--', join('plantas', a, x), join('plantas', b, x)], { cwd: RAIZ, encoding: 'utf8' }).stdout.split('\t');
    console.log(`  +${r[0]} −${r[1]}`.padEnd(16) + x); n++;
  }
  console.log(n ? `${n} archivos distintos entre ${a} y ${b} (+ lo que ${b} tiene de más, − lo que le falta). El detalle: node herramientas/comparar.mjs ${a} ${b} <archivo>` : `${a} y ${b} son iguales`);
  process.exit(0);
}

const version = new Map();                                   // archivo → { planta: huella corta }
for (const p of todas) for (const f of archivosDe(p)) {
  if (!version.has(f)) version.set(f, {});
  version.get(f)[p] = createHash('sha1').update(readFileSync(join(RAIZ, 'plantas', p, f))).digest('hex');
}
const distintos = [], parciales = new Map();
let iguales = 0;
for (const [f, v] of [...version].sort()) {
  const en = todas.filter((p) => v[p]);
  if (/^api\/plantas\//.test(f)) continue;                   // las reglas de cada una: abajo
  if (en.length < todas.length) { const k = en.join(' y '); parciales.set(k, [...(parciales.get(k) || []), f]); }
  const grupos = Object.values(en.reduce((g, p) => { (g[v[p]] ||= []).push(p); return g; }, {}));
  if (grupos.length > 1) distintos.push([f, grupos]); else if (en.length === todas.length) iguales++;
}
console.log(`Plantas: ${todas.join(', ')} · ${iguales} archivos iguales en todas, ${distintos.length} distintos\n`);
if (distintos.length) console.log('Distintos (las que lo tienen igual van juntas):\n' + distintos.map(([f, g]) => '  ' + f.padEnd(34) + g.map((x) => x.join(' = ')).join('  |  ')).join('\n') + '\n');
for (const [k, l] of parciales) console.log(`Sólo en ${k}: ${l.length > 12 ? l.slice(0, 12).join(', ') + ` … (${l.length})` : l.join(', ')}`);

// Las reglas: accesos-tarjeta.json con lo de la planta encima
const plano = (o, pre = '', r = {}) => { for (const [k, v] of Object.entries(o || {})) { if (k.startsWith('_') || k === 'prueba') continue; if (v && typeof v === 'object' && !Array.isArray(v)) plano(v, pre + k + '.', r); else r[pre + k] = JSON.stringify(v); } return r; };
const lee = (p, f) => { const x = join(RAIZ, 'plantas', p, f); return existsSync(x) ? JSON.parse(readFileSync(x, 'utf8')) : {}; };
const reglas = Object.fromEntries(todas.map((p) => { const { tarjeta = {}, ...suyo } = lee(p, `api/plantas/${p}.json`); return [p, { ...plano(lee(p, 'api/accesos-tarjeta.json')), ...plano(tarjeta), ...plano(suyo) }]; }));
const claves = [...new Set(todas.flatMap((p) => Object.keys(reglas[p])))].sort().filter((k) => new Set(todas.map((p) => reglas[p][k])).size > 1);
const corto = (x) => (x === undefined ? '—' : x.length > 34 ? x.slice(0, 33) + '…' : x);
if (claves.length) console.log(`\nReglas que cambian de una a otra (${claves.length}):\n  ` + 'regla'.padEnd(34) + todas.map((p) => p.toUpperCase().padEnd(36)).join('') + '\n' + claves.map((k) => '  ' + k.padEnd(34) + todas.map((p) => corto(reglas[p][k]).padEnd(36)).join('')).join('\n'));
