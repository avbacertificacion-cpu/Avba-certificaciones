#!/usr/bin/env node
/* ¿Esta planta se puede publicar? node herramientas/revisar.mjs cdu   (o todas). Lo corre el flujo antes de subir: si algo falla, no se sube.
 *
 *   · marcas de un choque que se quedaron en un archivo (<<<<<<< / >>>>>>>);
 *   · cada .php con php -l, cada .js y cada <script> de las páginas, cada .json;
 *   · que esté cada archivo de la planta que otro pide (require de PHP, <script src>, <link href>): el que falta tira la página o toda la API;
 *   · la identidad: que el servidor (api/plantas/<clave>.json) y la página (js/planta.js) digan la misma planta y el mismo lector. Sin su
 *     archivo de reglas una planta trabajaría con las de ATC sin avisar (sin sus vetos, sin su IMSS…);
 *   · que los archivos de la conexión entre plantas sean los mismos en todas (conexion/iguales.txt): no se publica la que se salió;
 *   · que no se haya colado un config.php, una llave o una contraseña. */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import vm from 'node:vm';
import { carpetaDe, deLaConexion, plantas, RAIZ, sinTabla } from './plantas.mjs';

export function revisar(clave, raiz = RAIZ, avisos = []) {
  const D = join(raiz, 'plantas', clave), fallas = [];
  const mal = (f, t) => fallas.push(`${f}: ${t}`);
  const archivos = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', `plantas/${clave}/`], { cwd: raiz, encoding: 'utf8', maxBuffer: 64 << 20 })
    .split('\0').filter(Boolean).map((f) => f.slice(`plantas/${clave}/`.length)).filter((f) => existsSync(join(D, f)));
  const texto = /\.(php|js|mjs|html|css|json|sql|sh|md|txt|htaccess|yml)$/, leer = (f) => readFileSync(join(D, f), 'utf8');
  if (!/^[a-z0-9]{1,20}$/.test(clave)) mal('plantas/' + clave, 'la clave de una planta son sólo letras minúsculas y números');
  for (const f of ['index.html', 'login.html', 'api/index.php', 'js/planta.js', '.htaccess', 'config/.htaccess', 'uploads/.htaccess', 'uploads/accesos/.htaccess', 'api/.htaccess', 'composer.json']) {
    if (!archivos.includes(f)) mal(f, 'falta');
  }
  const php = [];
  for (const f of archivos) {
    if (/(^|\/)config\.php$/.test(f) || /\.(jks|keystore|pem|p12)$/.test(f)) mal(f, 'no debe estar en el repositorio');
    if (!texto.test(f) || /(^|\/)(tesseract|zxing|chart|jsQR|qrcode)/i.test(f)) continue;
    const t = leer(f);
    if (/^(<{7} |>{7} |={7}$)/m.test(t) && !/\.md$/.test(f)) mal(f, 'trae marcas de un choque sin resolver (<<<<<<<)');
    const pide = (x, que) => { const r = posix.normalize(posix.join(posix.dirname(f), x.replace(/[?#].*$/, ''))); if (!r.startsWith('..') && !existsSync(join(D, r)) && !/^(vendor\/|config\/config\.php$)/.test(r)) mal(f, `pide ${que} ${r} y no está`); };
    if (f.endsWith('.php')) for (const m of t.matchAll(/\brequire(?:_once)?\s*\(?\s*__DIR__\s*\.\s*'([^'$]+)'/g)) pide('./' + m[1], 'el archivo');
    if (f.endsWith('.html') && !f.startsWith('tests/')) for (const m of t.matchAll(/<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)\s*=\s*["']([^"'{}$+]+)["']/gi)) if (!/^([a-z]+:|\/|#)/i.test(m[1])) pide(m[1], 'el archivo');
    if (f.endsWith('.php')) php.push(f);
    else if (f.endsWith('.json')) { try { JSON.parse(t); } catch (e) { mal(f, 'el JSON no se entiende: ' + e.message); } }
    else if (f.endsWith('.js')) { try { new vm.Script(t, { filename: f }); } catch (e) { mal(f, e.message); } }
    else if (f.endsWith('.html')) {
      let n = 0;
      for (const m of t.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        n++;
        if (/\bsrc\s*=|type\s*=\s*["']?(module|application|text\/(?!javascript))/i.test(m[1]) || !m[2].trim()) continue;
        try { new vm.Script(m[2], { filename: `${f} <script ${n}>` }); } catch (e) { mal(f, `<script ${n}>: ${e.message}`); }
      }
    }
  }
  // PHP: en tandas, varios archivos a la vez
  if (spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0) {
    const r = spawnSync('xargs', ['-0', '-P4', '-n1', 'php', '-l'], { cwd: D, input: php.join('\0'), encoding: 'utf8', maxBuffer: 64 << 20 });
    for (const l of (r.stdout + '\n' + r.stderr).split('\n')) if (/^(PHP )?(Parse|Fatal) error/.test(l)) mal('php', l.replace(/^PHP /, ''));
  } else mal('php', 'en este equipo no está PHP: no se pudo revisar ningún .php');
  // La identidad: el servidor y la página
  let reglas = {};
  if (clave !== 'atc') {
    const f = `api/plantas/${clave}.json`;
    if (!archivos.includes(f)) mal(f, 'falta: sin sus reglas, la planta trabajaría con las de ATC');
    else { try { reglas = JSON.parse(leer(f)); } catch { /* ya se dijo */ } }
    if (!String(reglas.nombre || '').trim()) mal(f, 'falta el nombre de la planta');
  }
  try {
    const base = { getItem() { return null; }, setItem() {}, removeItem() {} };
    const doc = { readyState: 'loading', addEventListener() {}, querySelectorAll: () => [], title: '' };
    const w = { location: { pathname: `/${carpetaDe(clave)}/index.html`, search: '', href: '' }, navigator: { userAgent: '' }, document: doc, localStorage: base, sessionStorage: base };
    w.window = w; vm.runInNewContext(leer('js/planta.js'), w);
    const P = w.CA_PLANTA || {}, lector = reglas.lector === 'qr' ? 'qr' : 'ocr', nombre = String(reglas.nombre || 'ATC');
    if ((P.clave || 'atc') !== clave) mal('js/planta.js', `en su carpeta la página se cree «${P.clave || 'atc'}»`);
    if (P.lector !== lector) mal('js/planta.js', `la página lee con «${P.lector}» y las reglas dicen «${lector}»: la caseta abriría otro lector`);
    if (P.nombre !== nombre) mal('js/planta.js', `la página se llama «${P.nombre}» y las reglas dicen «${nombre}»`);
  } catch (e) { mal('js/planta.js', e.message); }
  // Lo que une a las plantas es el MISMO archivo en todas (js/planta.js, menos su tabla)
  for (const f of deLaConexion(raiz)) {
    if (!existsSync(join(D, f))) { mal(f, 'falta (es de la conexión entre plantas: conexion/iguales.txt)'); continue; }
    const comun = (p) => sinTabla(readFileSync(join(raiz, 'plantas', p, f), 'utf8')), mio = comun(clave);
    const las = plantas(raiz).filter((p) => p !== clave && existsSync(join(raiz, 'plantas', p, f))), otras = las.filter((p) => comun(p) !== mio);
    if (!otras.length) continue;
    // La que se salió es la que no se publica: si la mayoría lo tiene como ésta, el descuido es de la otra y no detiene a las demás
    if (las.length - otras.length + 1 > otras.length) avisos.push(`${f}: en ${otras.join(' y ')} es otro (es de la conexión entre plantas)`);
    else mal(f, `no es igual que en ${otras.join(' y ')} (es de la conexión entre plantas: cámbialo en todas con herramientas/conexion.mjs)`);
  }
  return fallas;
}

if (process.argv[1] && process.argv[1].endsWith('revisar.mjs')) {
  const pide = process.argv.slice(2), todas = plantas();
  if (!pide.length || (pide[0] !== 'todas' && pide.some((p) => !todas.includes(p)))) { console.error(`Uso: node herramientas/revisar.mjs <${todas.join('|')}|todas>`); process.exit(1); }
  let n = 0;
  for (const p of pide[0] === 'todas' ? todas : pide) {
    const avisos = [], f = revisar(p, RAIZ, avisos); n += f.length;
    for (const a of avisos) console.log(`${process.env.GITHUB_ACTIONS ? '::warning::' : '⚠ '}${p}: ${a}`);
    console.log(f.length ? `✘ ${p}: no se puede publicar\n${f.map((x) => '   · ' + x).join('\n')}` : `✔ ${p}: bien`);
  }
  process.exit(n ? 1 : 0);
}
