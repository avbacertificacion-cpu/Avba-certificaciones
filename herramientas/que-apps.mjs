#!/usr/bin/env node
/* ¿Qué apps de Android se compilan y publican? Lo usa .github/workflows/app-caseta.yml y sirve a mano: node herramientas/que-apps.mjs
 *
 * Hay una app por planta con el mismo código (mobile/caseta). Pedido del dueño: «una actualización para CDU no tiene por qué afectar a ATC»: sale
 * sólo la que se diga. En este orden: la que se eligió a mano (Run workflow); la marca del mensaje, [app: cdu] o [app: todas]; las plantas que
 * nombra el título del commit («CDU: …», «TODAS: …»: la misma regla con la que se publican); y si no nombra ninguna, por lo que cambió (lo de
 * una sola app, src/<planta>, sólo ésa; lo demás es de todas). */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nombra, plantas, RAIZ } from './plantas.mjs';

/** Las plantas con app propia: ATC (el código común) y las que tienen su carpeta de recursos (src/cdu: su nombre y su icono). */
export const conApp = (raiz = RAIZ) => plantas(raiz).filter((p) => p === 'atc' || existsSync(join(raiz, 'mobile/caseta/android/app/src', p)));

/** Las apps que tocan: `cambios`, los archivos que cambiaron (null: no se sabe). */
export function apps({ elegida = '', mensaje = '', cambios = null, todas = conApp() }) {
  const de = (l) => (l.includes('todas') || l.includes('ambas') ? todas : todas.filter((p) => l.includes(p)));
  if (elegida) return de([elegida]);
  const marcas = [...mensaje.matchAll(/\[app:\s*([^\]]+)\]/gi)].map((m) => m[1]).join(' ').toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (marcas.length) return de(marcas);
  if (cambios && cambios.every((f) => f.endsWith('.md'))) return [];                  // sólo documentos (o nada): no hay app nueva
  const titulo = mensaje.split('\n')[0], nombradas = plantas().filter((p) => nombra(titulo, p));
  if (nombradas.length) return todas.filter((p) => nombradas.includes(p));
  if (!cambios) return todas;
  const r = new Set();
  for (const f of cambios) {
    const suya = /^mobile\/caseta\/android\/app\/src\/([a-z0-9]+)\//.exec(f)?.[1];
    if (todas.includes(suya)) r.add(suya);
    else if (f === 'mobile/caseta/scripts/app-cdu.mjs') todas.filter((p) => p !== 'atc').forEach((p) => r.add(p));
    else if (!f.endsWith('.md')) return todas;                                       // el código común
  }
  return todas.filter((p) => r.has(p));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ELEGIDA = '', MENSAJE = '', ANTES = '', GITHUB_OUTPUT } = process.env;
  let cambios = null;
  if (/^[0-9a-f]{7,40}$/.test(ANTES) && !/^0+$/.test(ANTES)) {
    try { cambios = execFileSync('git', ['diff', '--name-only', ANTES, 'HEAD', '--', 'mobile/caseta'], { cwd: RAIZ, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); } catch { /* no se sabe */ }
  }
  const l = apps({ elegida: ELEGIDA, mensaje: MENSAJE, cambios });
  console.log(l.length ? 'Se compilan y publican: ' + l.join(' ') : 'Ninguna app que compilar.');
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `apps=${l.join(' ')}\n`);
}
