#!/usr/bin/env node
/* ¿Qué plantas hay que publicar? Lo usa .github/workflows/deploy-control-accesos.yml y sirve a mano: node herramientas/que-publicar.mjs
 *
 * Una planta se publica si:
 *   1. este push cambió algo de lo que se publica de ella (un cambio sólo en sus pruebas o sus documentos no cuenta); o
 *   2. lo que está en el sitio no es lo de aquí: cada publicación deja <carpeta>/publicado.json con su huella. Así una planta cuya
 *      publicación falló (Hostinger a veces no contesta) se publica sola en el siguiente push, aunque ese push sea de otra planta.
 * Las que ya están iguales NO se tocan: un cambio en ATC nunca vuelve a subir CDU ni TMZ.
 *
 * [publicar: tmz], [publicar: atc tmz] o [publicar: todas] en el mensaje del commit: SÓLO ésas, aunque estén iguales (para sacar un cambio
 * delicado planta por planta, p. ej. primero TMZ). Las demás que hagan falta se quedan pendientes y salen en el siguiente push sin esa marca.
 *
 * EL CANDADO (pedido del dueño: «te pedí que el cambio solo aplicara para ATC»): un commit que cambia una planta tiene que decirlo en su
 * título —«ATC: …», «CDU: …», «TMZ: …» o «TODAS: …»—. Si un commit tocó una planta sin nombrarla, casi siempre es un descuido (un buscar y
 * reemplazar desde la raíz, un cambio llevado a la carpeta equivocada): esa planta NO se publica y el flujo lo dice en rojo. Si sí era a
 * propósito, [publicar: <planta>] en el mensaje del siguiente commit lo autoriza. Se revisa dos veces: al decidir y justo antes de subir
 * (--candado <planta>), porque entre una y otra pudo llegar otro commit. */
import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { carpetaDe, huella, plantas, RAIZ, sePublica, SITIO } from './plantas.mjs';

const ANTES = process.env.ANTES || '', MENSAJE = process.env.MENSAJE || '', ELEGIDAS = process.env.ELEGIDAS || '';
const todas = plantas();
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });

function pedidas() {
  const t = (ELEGIDAS ? ELEGIDAS + ' ' : '') + [...MENSAJE.matchAll(/\[publicar:\s*([^\]]+)\]/gi)].map((m) => m[1]).join(' ');
  const l = t.toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (l.includes('todas')) return todas;
  const no = l.filter((c) => !todas.includes(c));
  if (no.length) console.log(`⚠ [publicar: …] pide plantas que no existen: ${no.join(', ')}`);
  return l.filter((c) => todas.includes(c));
}
async function enElSitio(clave) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(`${SITIO}/${carpetaDe(clave)}/publicado.json?t=${Date.now()}`, { signal: AbortSignal.timeout(15000), headers: { 'Cache-Control': 'no-cache' } });
      if (r.status === 404) return { huella: '', commit: '', nota: 'todavía no tiene publicado.json' };
      if (r.ok) { const j = JSON.parse(await r.text()); return { huella: String(j.huella || ''), commit: String(j.commit || ''), nota: String(j.commit || '').slice(0, 7) }; }
    } catch { /* se vuelve a intentar */ }
    await new Promise((ok) => setTimeout(ok, Number(process.env.PAUSA_SITIO ?? 2000) * (i + 1)));
  }
  return { huella: null, commit: '', nota: 'el sitio no contestó' };
}
function tengo(version) {
  if (!/^[0-9a-f]{7,40}$/.test(version) || /^0+$/.test(version)) return false;
  try { git('cat-file', '-e', version + '^{commit}'); return true; } catch { return false; }
}
/** Los commits que cambiaron lo que se publica de una planta desde lo que está en el sitio y no la nombran en su título. */
function sinNombrarla(p, desde) {
  let nombre = p;
  try { nombre = JSON.parse(readFileSync(join(RAIZ, 'plantas', p, 'api', 'plantas', p + '.json'), 'utf8')).nombre || p; } catch { /* ATC no tiene */ }
  const re = new RegExp(`(^|[^a-z0-9áéíóúñ])(${[p, nombre, 'todas'].map((x) => String(x).toLowerCase().replace(/[^a-z0-9áéíóúñ ]/g, '')).join('|')})([^a-z0-9áéíóúñ]|$)`, 'i');
  const r = [];
  for (const b of git('log', '--no-merges', '--name-only', '--format=%x01%h%x09%s', `${desde}..HEAD`, '--', `plantas/${p}/`).split('\x01').slice(1)) {
    const [cab, ...fs] = b.split('\n'), [h, titulo] = cab.split('\t');
    if (fs.some((f) => f.startsWith(`plantas/${p}/`) && sePublica(f.slice(`plantas/${p}/`.length))) && !re.test(titulo)) r.push(`${h} ${titulo}`);
  }
  return r;
}

const quiere = pedidas();

// Justo antes de subir una planta: ¿la cambia algún commit que no la nombra? (sale con error y no se sube)
const candado = process.argv.indexOf('--candado');
if (candado > 0) {
  const p = process.argv[candado + 1], sitio = todas.includes(p) ? await enElSitio(p) : { huella: null, commit: '' };
  const l = !quiere.includes(p) && tengo(sitio.commit) && huella(p) !== sitio.huella ? sinNombrarla(p, sitio.commit) : [];
  if (l.length) { console.log(`::error title=No se publica ${p.toUpperCase()}::la cambian commits que no la nombran en su título: ${l.join(' · ')}. Si es a propósito: [publicar: ${p}]`); process.exit(1); }
  console.log(`✔ ${p}: cada commit que la cambia la nombra`); process.exit(0);
}

const hayAntes = tengo(ANTES), salida = [], renglones = [], detenidas = [];
for (const p of todas) {
  const mia = huella(p), sitio = await enElSitio(p);
  const cambio = hayAntes && huella(p, ANTES) !== mia;
  const porque = quiere.includes(p) ? 'lo pide el mensaje'
    : cambio ? 'este push la cambió'
      : sitio.huella === null ? 'no se pudo saber qué hay en el sitio (volver a subir lo mismo no cambia nada)'
        : sitio.huella !== mia ? 'en el sitio hay otra versión' + (sitio.nota ? ` (${sitio.nota})` : '') : '';
  if (porque && quiere.length && !quiere.includes(p)) {
    renglones.push([p, carpetaDe(p), sitio.huella === mia ? 'igual que en el sitio: no se toca' : 'PENDIENTE', sitio.huella === mia ? '' : `el mensaje sólo pide ${quiere.join(' y ')}: sale en el siguiente push`]);
    continue;
  }
  const callados = porque && sitio.huella !== mia && !quiere.includes(p) && tengo(sitio.commit) ? sinNombrarla(p, sitio.commit) : [];
  if (callados.length) {
    detenidas.push(p);
    renglones.push([p, carpetaDe(p), 'DETENIDA', `la cambian commits que no la nombran en su título: ${callados.join(' · ')}. Si es a propósito: [publicar: ${p}]`]);
    continue;
  }
  if (porque) salida.push({ planta: p, carpeta: carpetaDe(p) });
  renglones.push([p, carpetaDe(p), porque ? 'SE PUBLICA' : 'igual que en el sitio: no se toca', porque]);
}
for (const r of renglones) console.log(`${r[0].padEnd(8)} ${r[1].padEnd(24)} ${r[2]}${r[3] ? ' · ' + r[3] : ''}`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `plantas=${JSON.stringify(salida)}\ndetenidas=${detenidas.join(' ')}\n`);
  for (const r of renglones) if (r[2] === 'DETENIDA') console.log(`::error title=No se publica ${r[0].toUpperCase()}::${r[3]}`);
} else console.log(JSON.stringify(salida));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, '| Planta | Carpeta | | Por qué |\n|---|---|---|---|\n' + renglones.map((r) => `| ${r.join(' | ')} |`).join('\n') + '\n');
}
