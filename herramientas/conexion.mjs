#!/usr/bin/env node
/* Los archivos que unen a las plantas (conexion/iguales.txt) son el MISMO en todas: se cambian en una y se copian a las demás.
 *   node herramientas/conexion.mjs           ¿son iguales en todas?
 *   node herramientas/conexion.mjs atc       copia los de ATC a las demás
 * Cambiarlos cambia TODAS las plantas: el commit va con «TODAS: …» y se corren las pruebas de todas y las de la conexión. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { conSuTabla, deLaConexion, plantas, RAIZ, sinTabla } from './plantas.mjs';
const todas = plantas(), de = process.argv[2];
if (de && !todas.includes(de)) { console.error(`Uso: node herramientas/conexion.mjs [${todas.join('|')}]`); process.exit(1); }
const lista = deLaConexion(), en = (p, f) => join(RAIZ, 'plantas', p, f), lee = (p, f) => (existsSync(en(p, f)) ? readFileSync(en(p, f), 'utf8') : null);
const comun = (t) => (t === null ? null : sinTabla(t));
let n = 0;
for (const f of lista) for (const p of todas.filter((x) => x !== (de || todas[0]))) {
  const bueno = lee(de || todas[0], f), suyo = lee(p, f);
  if (comun(suyo) === comun(bueno)) continue;
  n++;
  if (!de) { console.log(`  ${f}: en ${p} no es igual que en ${todas[0]}`); continue; }
  // js/planta.js: cada quien conserva su tabla de plantas
  mkdirSync(dirname(en(p, f)), { recursive: true }); writeFileSync(en(p, f), conSuTabla(bueno, suyo)); console.log(`  ${f} → ${p}`);
}
console.log(n ? (de ? `${n} copiados. Corre las pruebas de todas: bash herramientas/probar.sh conexion y las de cada planta.` : 'Cópialos desde la planta donde está bien: node herramientas/conexion.mjs <planta>') : `Los ${lista.length} archivos de la conexión son iguales en ${todas.join(', ')}.`);
process.exit(n && !de ? 1 : 0);
