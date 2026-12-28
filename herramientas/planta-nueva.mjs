#!/usr/bin/env node
/* Una planta nueva: copia el proyecto de la que más se le parezca y le pone su nombre, sus letras y sus números.
 *
 *   node herramientas/planta-nueva.mjs <clave> ["Nombre corto"] [opciones]
 *   node herramientas/planta-nueva.mjs qro QRO --largo "Quantum Querétaro"
 *
 *   clave            de 2 a 6 letras minúsculas o números, empezando con letra: su carpeta (plantas/qro), su dirección (controlaccesos-qro)
 *   Nombre corto     como sale en las pantallas («Planta QRO»); si no se dice, la clave en mayúsculas
 *   --largo "…"      el nombre completo, para los documentos
 *   --de tmz         de qué planta se copia: tmz (lee QR e INE, control documental: trae todo; por omisión), cdu (QR) o atc (la credencial
 *                    impresa del cliente, con la app)
 *   --carnet QRO     las letras de su carnet («QRO-0001»); --temporal VQRO, las de sus credenciales temporales («VQRO-0100»)
 *   --ids 20001      desde qué número pone sus IDs el sistema; --propios 25001, el QR propio del personal de AVBA
 *
 * Las letras y los números no se repiten entre plantas: así una credencial de otra nunca se toma por la de una persona de ésta. Si no se
 * dicen, se escogen solos: a cada planta, 10 000 números que ninguna otra usa (la mitad para sus IDs y la mitad para el QR de AVBA). No crea
 * la base de datos ni publica: al final dice los pasos que siguen (docs/planta-nueva.md). */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { carpetaDe, conSuTabla, plantas, RAIZ, sinTabla } from './plantas.mjs';
import { revisar } from './revisar.mjs';

const args = process.argv.slice(2), op = {}, libres = [];
for (let i = 0; i < args.length; i++) args[i].startsWith('--') ? (op[args[i].slice(2)] = args[++i]) : libres.push(args[i]);
const alto = (t) => { console.error('✘ ' + t); process.exit(1); };
const lee = (f) => readFileSync(join(RAIZ, f), 'utf8');
const pon = (f, t) => { mkdirSync(dirname(join(RAIZ, f)), { recursive: true }); writeFileSync(join(RAIZ, f), t); };
const json = (f) => (existsSync(join(RAIZ, f)) ? JSON.parse(lee(f)) : null);

const todas = plantas(), clave = String(libres[0] || ''), nombre = String(libres[1] || clave.toUpperCase()).trim(), de = op.de || (todas.includes('tmz') ? 'tmz' : todas.at(-1));
if (!clave) alto('Falta la clave. Uso: node herramientas/planta-nueva.mjs qro QRO --largo "Quantum Querétaro" [--de tmz]');
for (const k of Object.keys(op)) if (!['largo', 'de', 'carnet', 'temporal', 'ids', 'propios'].includes(k) || op[k] === undefined) alto(`No entiendo --${k}`);
if (!todas.includes(de)) alto(`No existe la planta «${de}»: ${todas.join(', ')}`);
if (!/^[a-z][a-z0-9]{1,5}$/.test(clave)) alto('La clave lleva de 2 a 6 letras minúsculas o números, y empieza con letra (es su dirección: controlaccesos-<clave>).');
if (existsSync(join(RAIZ, 'plantas', clave))) alto(`Ya existe plantas/${clave}`);
if (!nombre || nombre.length > 40 || /["<>\\]/.test(nombre)) alto('El nombre corto va sin comillas y de 40 letras o menos.');

// La clave no puede ser una palabra que ya use lo guardado en el navegador: cada planta guarda con «ca_<clave>_» y ATC con «ca_app_…», «ca_base_…»
const archivos = (p) => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', `plantas/${p}/`], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 << 20 })
  .split('\0').filter((f) => f && existsSync(join(RAIZ, f)));
const palabras = new Set(['atc', 'todas']);
for (const p of todas) for (const f of archivos(p)) if (/^plantas\/[a-z0-9]+\/([^/]+\.html|js\/[^/]+\.js)$/.test(f)) for (const m of lee(f).matchAll(/\bca_([a-z0-9]+)/g)) if (!todas.includes(m[1])) palabras.add(m[1]);
if (palabras.has(clave)) alto(`«${clave}» ya es una palabra del sistema (ca_${clave}…): escoge otra clave.`);

// Lo que ya usan las demás: letras de carnet y de credenciales temporales, y los bloques de 10 000 números (10001, 30001…)
const reglasDe = Object.fromEntries(todas.map((p) => [p, json(`plantas/${p}/api/plantas/${p}.json`) || {}]));
const temporalAtc = json('plantas/atc/api/accesos-tarjeta.json')?.temporal?.prefijos || ['ATC'];
const letras = new Map(), bloques = new Map();
for (const p of todas) {
  const r = reglasDe[p], q = r.tarjeta?.qr?.carnet?.prefijo;
  if (q) letras.set(q, p);
  for (const x of p === 'atc' ? temporalAtc : r.tarjeta?.temporal?.prefijos || []) letras.set(x, p);
  for (const n of [r.ids?.desde, r.ids?.propios?.desde]) if (n) bloques.set(Math.floor(n / 10000), p);
}
const soloLetras = (t) => String(t || '').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase();
const carnet = soloLetras(op.carnet || nombre).slice(0, 8) || soloLetras(clave);
const temporal = soloLetras(op.temporal || 'V' + soloLetras(clave)).slice(0, 6);
if (carnet === temporal) alto('Las letras del carnet y las de las credenciales temporales tienen que ser distintas.');
for (const [x, que] of [[carnet, 'carnet'], [temporal, 'credencial temporal']]) if (letras.has(x)) alto(`Las letras «${x}» ya las usa ${letras.get(x).toUpperCase()}: escoge otras (--${que === 'carnet' ? 'carnet' : 'temporal'}).`);
// Cada planta, su decena de millar: los IDs que pone el sistema desde N0001 y el QR propio de AVBA desde N5001 (Personal.php nunca pasa
// de uno a otro). CDU y TMZ, de antes de esta regla, usan dos cada una
const libre = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((b) => !bloques.has(b)), avisos = [];
const numero = (o, sugerido, de1) => {
  const n = op[o] ? +op[o] : sugerido;
  if (!op[o] && !libre) alto('Ya no hay 10 000 números que ninguna planta use. Di cuáles con --ids 20001 --propios 25001: pueden ser los de una planta cuya gente (ni su personal de AVBA) nunca venga a ésta.');
  if (!Number.isInteger(n) || n < 10001 || n > 95001 || n % de1 !== 1) alto(`--${o} es ${de1 === 5000 ? '15001, 20001, 25001…' : '10001, 20001…'} (así no se confunde con los de otra planta).`);
  const b = Math.floor(n / 10000);
  if (bloques.has(b)) avisos.push(`${n}: esos números ya los usa ${bloques.get(b).toUpperCase()}. Si alguien de allá trae su credencial aquí, se puede tomar por otra persona: sólo si su gente nunca viene.`);
  return n;
};
const origen = reglasDe[de], conIds = !!origen.ids;
const ids = conIds ? numero('ids', libre * 10000 + 1, 10000) : 0, propios = conIds && origen.ids.propios ? numero('propios', (op.ids ? Math.floor(ids / 10000) : libre) * 10000 + 5001, 5000) : 0;
if (conIds && propios && propios <= ids) alto('--propios tiene que ser mayor que --ids.');

// ── La copia ──
const largo = String(op.largo || nombre).trim(), hoy = new Date().toLocaleDateString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric' });
const hecho = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: RAIZ, encoding: 'utf8' }).trim();
const mio = `plantas/${clave}`, DE = String(origen.nombre || 'ATC');
// En sus pruebas, lo que es de la planta de origen se cambia por lo de ésta (con ATC no: su clave es '' y sus pruebas se ajustan a mano)
const diez = (n) => String(n).slice(0, -1);                                                              // «3000» de 30001: también 30002…
const enPruebas = (t) => {
  if (de === 'atc') return t;
  const antes = [origen.tarjeta?.temporal?.prefijos?.[0], origen.tarjeta?.qr?.carnet?.prefijo].filter(Boolean);
  // (no \\b: también «QR_TMZ-0001» y el que va después de un \\n escrito en el código)
  const cambia = [[new RegExp(`(?<![A-Z])${antes[0]}(?=[-\\s]?\\d|['"\`»])`, 'g'), temporal]];
  if (antes[1] !== 'AVBA') cambia.push([new RegExp(`(?<![A-Z])${antes[1]}(?=-\\d)`, 'g'), carnet]);    // «AVBA» también es la empresa: ésas, a mano
  if (ids) cambia.push([new RegExp(`\\b${diez(origen.ids.desde)}(\\d)\\b`, 'g'), `${diez(ids)}$1`]);
  if (ids) for (const n of [3, 1]) cambia.push([new RegExp(`(?<=\\^)${String(origen.ids.desde).slice(0, n)}(?=\\\\d)`, 'g'), String(ids).slice(0, n)]);    // y en una expresión: /^300\d\d$/, /^3\d{4}$/
  if (propios) cambia.push([new RegExp(`\\b${diez(origen.ids.propios.desde)}(\\d)\\b`, 'g'), `${diez(propios)}$1`]);
  if (origen.plantaDelPersonal && origen.plantaDelPersonal !== DE) cambia.push([new RegExp(origen.plantaDelPersonal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), nombre]);   // la planta de la nómina: «EL CLÉRIGO» (abajo, r.plantaDelPersonal)
  const Mayus = (x) => x[0].toUpperCase() + x.slice(1);                                               // appMinimaTmz
  cambia.push([new RegExp(`(?<![A-Z])${DE}(?![A-Za-z])`, 'g'), nombre], [new RegExp(`(?<=[a-z])${Mayus(de)}\\b`, 'g'), Mayus(clave)], [new RegExp(`(^|[^a-z0-9])${de}(?![a-z0-9])`, 'gm'), `$1${clave}`]);
  return cambia.reduce((x, [a, b]) => x.replace(a, b), t);
};
let n = 0;
for (const f of archivos(de)) {
  const rel = f.slice(`plantas/${de}/`.length);
  if (/^(demo\/|CLAUDE\.md$|api\/plantas\/|plantas(-escenas)?\.php$|js\/plantas-mapa\.js$|css\/plantas\.css$|docs\/archivos\/plantas\.php\.md$)/.test(rel)) continue;   // la demostración y el menú de plantas viven en ATC; sus documentos y reglas, abajo
  const prueba = rel.startsWith('tests/'), a = `${mio}/${prueba && de !== 'atc' ? rel.replace(new RegExp(`(^|/)${de}_`), `$1${clave}_`) : rel}`;
  if (prueba && /\.(m?js|php|sh|env|sql|py|md)$/.test(rel)) pon(a, enPruebas(lee(f)));
  mkdirSync(dirname(join(RAIZ, a)), { recursive: true });
  if (!prueba || !/\.(m?js|php|sh|env|sql|py|md)$/.test(rel)) cpSync(join(RAIZ, f), join(RAIZ, a), { preserveTimestamps: true });
  n++;
}
const ht = `${mio}/.htaccess`;                                                      // la dirección de la nueva abre su entrada, no el menú de plantas
if (existsSync(join(RAIZ, ht))) pon(ht, lee(ht).replace(/^# La dirección corta .*\n(DirectoryIndex) plantas\.php index\.html$/m, '$1 index.html'));

// ── Sus reglas ──
const r = structuredClone(origen);
r._nota = `Reglas propias de la planta ${nombre}${largo !== nombre ? ` (${largo})` : ''}: van encima de api/accesos-tarjeta.json. Nació el ${hoy} copiada de ${DE} (${hecho}), con sus propias letras y números; las notas que mencionan a ${DE} o a CDU explican por qué existe cada regla. Lo que se cambie aquí sólo cambia esta planta.`;
r.nombre = nombre; r.nombreCompleto = largo; r.lector = r.lector || 'ocr';       // nombreCompleto: el del menú de plantas (plantas/atc/plantas.php)
if (r.plantaDelPersonal) r.plantaDelPersonal = nombre;
r.tarjeta = r.tarjeta || {};
if (r.tarjeta.qr?.carnet) {
  r.tarjeta.qr.patron = String(r.tarjeta.qr.patron).split(r.tarjeta.qr.carnet.prefijo).join(carnet);
  r.tarjeta.qr.carnet.prefijo = carnet;
}
r.tarjeta.temporal = { ...(r.tarjeta.temporal || { digitos: [3, 4] }), prefijos: [temporal] };
if (ids) { r.ids.desde = ids; r.ids._nota = `El ID es el número del carnet de ingreso («${carnet}-0001» es el ID 00001); a quien viene sin carnet el sistema le pone el siguiente desde el ${ids}; un ID nunca cambia de persona (fijos).${propios ? ` El QR propio del personal de AVBA, desde el ${propios}.` : ''} Números y letras que ninguna otra planta usa.`; }
if (propios) r.ids.propios.desde = propios;
pon(`${mio}/api/plantas/${clave}.json`, JSON.stringify({ _nota: r._nota, nombre: r.nombre, nombreCompleto: r.nombreCompleto, lector: r.lector, ...r }, null, 2) + '\n');

// ── js/planta.js: su renglón (y el de ATC). Sin app propia todavía: su tableta usa la de ATC o el navegador ──
const js = lee(`plantas/${de}/js/planta.js`), deAtc = js.split('\n').find((l) => /^ {4}\{ clave: '',/.test(l));
if (!deAtc || sinTabla(js) === js) alto('No encontré la tabla de plantas en js/planta.js');
pon(`${mio}/js/planta.js`, conSuTabla(js, `  var PLANTAS = [\n${deAtc.replace(/,?\s*$/, ',')}
    { clave: '${clave}', nombre: '${nombre.replace(/'/g, "\\'")}', carpeta: '${carpetaDe(clave)}', lector: '${r.lector}', apk: 'avba-control-accesos', appNombre: 'AVBA Control de Accesos' }
  ];   // fin de la tabla`));

// ── Su CLAUDE.md: quién es y cómo leer los documentos que trae copiados ──
const suyo = lee(`plantas/${de}/CLAUDE.md`), indice = suyo.slice(suyo.indexOf('- [Los perfiles: qué ve')).replace(/^- `plantas\.php`.*\n/m, '');
const entra = r.tarjeta.documentoOficial ? `INE, licencia o pasaporte; carnet «${carnet}-0001» de respaldo` : r.lector === 'qr' ? `carnet con QR «${carnet}-0001»` : 'la credencial del cliente (la app lee su ID)';
pon(`${mio}/CLAUDE.md`, `# Planta ${nombre}${largo !== nombre ? ` (${largo})` : ''} · Control de Accesos

Proyecto completo e independiente: **lo que se cambia en esta carpeta sólo cambia ${nombre}**. Las reglas de trabajo, la privacidad, cómo se publica
y lo único que une a las plantas (las cuentas de quien ve varias) están en [\`../../CLAUDE.md\`](../../CLAUDE.md).

- **Dirección:** https://gestion.avba.com.mx/${carpetaDe(clave)}/ (en el hosting, \`public_html/${carpetaDe(clave)}\`). Clave en el código: \`${clave}\`; en el
  navegador guarda con \`ca_${clave}_\`.
- **Sus reglas** están en \`api/plantas/${clave}.json\` (cada una explicada en su nota), encima de \`api/accesos-tarjeta.json\`.
- **App:** todavía no tiene la suya: se usa en el navegador de la tableta o con la app de ATC (la tableta queda de ${nombre} al entrar con una cuenta de
  aquí). Si se le hace una propia: \`../../docs/app-android.md\`.

## Qué la distingue

- Nació el ${hoy} copiada de **${DE}** (\`${de}\`, ${hecho}), con todo lo que ${DE} tenía ese día. Se entra con ${entra}.
- **Sus letras y números** (ninguna otra planta los usa: una credencial de otra planta aquí no se acepta): ${conIds ? `carnet «${carnet}-0001», IDs que pone el
  sistema desde el **${ids}**${propios ? `, QR propio de AVBA desde el **${propios}**` : ''} y ` : ''}credenciales temporales «${temporal}-0100».
- (Anota aquí lo que se le vaya cambiando y por qué, con las palabras del usuario.)

## Cómo leer estos documentos

El detalle de cada tema está en \`docs/\`: léelo antes de cambiar algo. Llegaron copiados de ${DE}: **donde dicen ${DE} es aquí**, con las letras y los
números de ${nombre} (arriba), y \`ca_${de === 'atc' ? '' : de + '_'}\` es \`ca_${clave}_\`; lo demás vale como en ${DE}. Al cambiar algo, actualiza aquí su documento.

${indice}`);

// ── El índice de la raíz ──
const conApellido = nombre + (largo !== nombre ? ` (${largo})` : '');
for (const [f, de1, renglon] of [
  ['CLAUDE.md', /^\| \*\*.*\]\(plantas\/[a-z0-9]+\/CLAUDE\.md\)/, `| ${conApellido.replace(nombre, `**${nombre}**`)} | [\`plantas/${clave}\`](plantas/${clave}/CLAUDE.md) | gestion.avba.com.mx/${carpetaDe(clave)}/ | ${entra} |`],
  ['README.md', /^\| .*\]\(plantas\/[a-z0-9]+\) \|/, `| ${conApellido} | [\`plantas/${clave}\`](plantas/${clave}) | https://gestion.avba.com.mx/${carpetaDe(clave)}/ |`],
]) {
  const l = lee(f).split('\n'), ultimo = l.findLastIndex((x) => de1.test(x));
  if (ultimo > 0) { l.splice(ultimo + 1, 0, renglon); pon(f, l.join('\n')); }
}

const fallas = revisar(clave);
console.log(`✔ plantas/${clave}: ${n} archivos copiados de ${DE} (${hecho})
  Nombre: ${nombre}${largo !== nombre ? ` · ${largo}` : ''} · dirección: gestion.avba.com.mx/${carpetaDe(clave)}/
  ${conIds ? `Carnet: ${carnet}-0001 · IDs del sistema desde ${ids}${propios ? ` · QR de AVBA desde ${propios}` : ''} · ` : ''}Credenciales temporales: ${temporal}-0100
${avisos.map((a) => '⚠ ' + a + '\n').join('')}${fallas.length ? '✘ revisar.mjs encontró:\n' + fallas.map((f) => '   · ' + f).join('\n') : '✔ revisar.mjs: se puede publicar'}

Lo que sigue (docs/planta-nueva.md):
  1. Sus pruebas: bash herramientas/probar.sh ${clave}${de === 'atc' || reglasDe[de].tarjeta?.qr?.carnet?.prefijo === 'AVBA' ? `   (traen las letras y números de ${DE}: ajústalas a los suyos)` : ''}
  2. Lo suyo: los perfiles y las reglas de api/plantas/${clave}.json, los logos y los puestos que pida el cliente.
  3. En hPanel, una base de datos MySQL nueva y vacía con su usuario.
  4. Commit «${nombre}: planta nueva…» y push: se publica sola en ${carpetaDe(clave)}.
  5. Abrir gestion.avba.com.mx/${carpetaDe(clave)}/instalar.php, escribir los datos de esa base y la clave de instalación.
  6. Entrar con la cuenta de Administración AVBA de ATC que ve todas las plantas y dar de alta a su personal en «Cuentas».`);
process.exit(fallas.length ? 1 : 0);
