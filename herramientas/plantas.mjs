/* Las plantas de este repositorio y la huella de lo que se publica de cada una. Lo usan las demás herramientas y el flujo de publicación.
 *
 * Una planta es una carpeta de plantas/ (atc, cdu, tmz…): su nombre es su clave y dice en qué carpeta del sitio vive
 * (atc → controlaccesos, la primera; las demás → controlaccesos-<clave>). Agregar una planta es agregar su carpeta: no se toca nada más. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SITIO = process.env.SITIO || 'https://gestion.avba.com.mx';

/** Las claves de las plantas, ATC primero (la primera) y las demás por orden. */
export function plantas(raiz = RAIZ) {
  const l = existsSync(join(raiz, 'plantas')) ? readdirSync(join(raiz, 'plantas'), { withFileTypes: true }) : [];
  return l.filter((d) => d.isDirectory() && /^[a-z0-9]{1,20}$/.test(d.name) && existsSync(join(raiz, 'plantas', d.name, 'api', 'index.php')))
    .map((d) => d.name).sort((a, b) => (b === 'atc') - (a === 'atc') || a.localeCompare(b));
}

/** La carpeta de la planta en el sitio (public_html/<carpeta>). */
export const carpetaDe = (clave) => (clave === 'atc' ? 'controlaccesos' : 'controlaccesos-' + clave);

/** ¿Ese archivo (con su ruta dentro de la planta) se publica? Lo demás es material de trabajo: pruebas, documentos y el esquema de la base. */
export function sePublica(ruta) {
  if (/^(tests|docs|sql)\//.test(ruta)) return false;
  if (/^(CLAUDE\.md|README\.md|\.gitignore)$/.test(ruta)) return false;
  if (ruta.startsWith('config/')) return ruta === 'config/.htaccess';      // config.php vive sólo en el servidor
  return true;
}

/** Los archivos que se publican de una planta tal como está en la carpeta de trabajo (los que conoce git y los nuevos sin ignorar). */
export function archivosDe(clave, raiz = RAIZ) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', `plantas/${clave}/`], { cwd: raiz, encoding: 'utf8', maxBuffer: 64 << 20 })
    .split('\0').filter(Boolean).map((f) => f.slice(`plantas/${clave}/`.length)).filter((f, i, l) => l.indexOf(f) === i && sePublica(f) && existsSync(join(raiz, 'plantas', clave, f)));
}

/** ¿El título de un commit nombra a esa planta? «ATC: el guardia ve todas las incidencias» sólo nombra a ATC: cuenta lo que va antes de los dos puntos, y
 *  «TODAS: …» sólo ahí. (Con esa regla se publica una planta —que-publicar.mjs— y su app —que-apps.mjs—.) */
export function nombra(titulo, p, raiz = RAIZ) {
  let nombre = p;
  try { nombre = JSON.parse(readFileSync(join(raiz, 'plantas', p, 'api', 'plantas', p + '.json'), 'utf8')).nombre || p; } catch { /* ATC no tiene */ }
  const re = new RegExp(`(^|[^a-z0-9áéíóúñ])(${[p, nombre].map((x) => String(x).toLowerCase().replace(/[^a-z0-9áéíóúñ ]/g, '')).join('|')})([^a-z0-9áéíóúñ]|$)`, 'i');
  return re.test(titulo.includes(':') ? titulo.slice(0, titulo.indexOf(':')) : titulo) || /^\s*((revert|reapply)\s+["«]\s*)*todas\s*:/i.test(titulo);
}

/** Los archivos de la conexión entre plantas (conexion/iguales.txt). */
export function deLaConexion(raiz = RAIZ) {
  const f = join(raiz, 'conexion', 'iguales.txt');
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean) : [];
}
/** La tabla PLANTAS de js/planta.js: lo único de la conexión que en cada proyecto es suyo. Lo que se compara va sin ella; al copiar, cada quien conserva la suya. */
const TABLA = /( {2}var PLANTAS = \[\n)([\s\S]*?)( {2}\];\s*\/\/ fin de la tabla)/;
export const sinTabla = (t) => t.replace(TABLA, '$1$3');
export const conSuTabla = (t, suyo) => { const m = TABLA.exec(suyo || ''); return m ? t.replace(TABLA, (_, a, x, z) => a + m[2] + z) : t; };

/** La huella de lo que se publica de una planta en una versión del repositorio ('' si la planta no existe ahí). composer.json y
 *  composer.lock no se suben, pero deciden qué librerías van en vendor/: también cuentan. */
export function huella(clave, version = 'HEAD', raiz = RAIZ) {
  let salida;
  try { salida = execFileSync('git', ['ls-tree', '-r', '-z', version, '--', `plantas/${clave}/`], { cwd: raiz, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { return ''; }
  const pre = `plantas/${clave}/`, h = createHash('sha1');
  let n = 0;
  for (const l of salida.split('\0')) {
    const m = /^(\d+) blob ([0-9a-f]+)\t(.*)$/s.exec(l);
    if (!m || !m[3].startsWith(pre) || !sePublica(m[3].slice(pre.length))) continue;
    h.update(`${m[1]} ${m[2]} ${m[3].slice(pre.length)}\n`); n++;
  }
  return n ? h.digest('hex') : '';
}
