// ¿Qué plantas se publican? (herramientas/que-publicar.mjs): en un repositorio de mentiras con tres plantas y un sitio de mentiras.
// Uso: node herramientas/pruebas/publicar_test.mjs
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = join(dirname(fileURLToPath(import.meta.url)), '..');
const D = mkdtempSync(join(tmpdir(), 'ca-publicar-'));
const git = (...a) => execFileSync('git', ['-c', 'user.name=prueba', '-c', 'user.email=prueba@example.com', ...a], { cwd: D, encoding: 'utf8' }).trim();
const pon = (f, t) => { mkdirSync(dirname(join(D, f)), { recursive: true }); writeFileSync(join(D, f), t); };
let mal = 0;
const ok = (c, t) => { console.log((c ? '  ✔ ' : '  ✘ ') + t); if (!c) mal++; };

git('init', '-q', '-b', 'rama');
cpSync(AQUI, join(D, 'herramientas'), { recursive: true });
for (const p of ['atc', 'cdu', 'tmz']) {
  pon(`plantas/${p}/api/index.php`, '<?php // ' + p); pon(`plantas/${p}/index.html`, 'hola'); pon(`plantas/${p}/tests/x.txt`, 'prueba');
  pon(`plantas/${p}/docs/y.md`, 'doc'); pon(`plantas/${p}/config/.htaccess`, 'cerrada'); pon(`plantas/${p}/config/config.example.php`, '<?php');
  pon(`plantas/${p}/composer.json`, '{}'); pon(`plantas/${p}/CLAUDE.md`, 'x');
}
pon('plantas/no-es-planta/hola.txt', 'x'); pon('mobile/z.txt', 'app');
git('add', '-A'); git('commit', '-qm', 'uno');
const uno = git('rev-parse', 'HEAD');

// El sitio de mentiras: lo que cada carpeta contesta en publicado.json (null: 404; 'no': error 500)
const sitio = {};
const srv = createServer((q, r) => {
  const m = /^\/([^/]+)\/publicado\.json/.exec(q.url), v = m ? sitio[m[1]] : null;
  if (v === 'no') { r.writeHead(500); r.end('error'); return; }
  if (!v) { r.writeHead(404); r.end('no hay'); return; }
  r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ huella: v, commit: 'abcdef0123' }));
});
await new Promise((o) => srv.listen(0, '127.0.0.1', o));
const base = `http://127.0.0.1:${srv.address().port}`;
const huella = (p, v = 'HEAD') => execFileSync('node', ['herramientas/huella.mjs', p, v], { cwd: D, encoding: 'utf8' }).trim();
const correr = (env = {}, ...args) => new Promise((listo) => {
  const sal = join(D, 'salida.txt'); writeFileSync(sal, '');
  const h = spawn('node', ['herramientas/que-publicar.mjs', ...args], { cwd: D, env: { ...process.env, SITIO: base, PAUSA_SITIO: '0', GITHUB_OUTPUT: sal, GITHUB_STEP_SUMMARY: '', ANTES: '', MENSAJE: '', ELEGIDAS: '', ...env } });
  let t = ''; h.stdout.on('data', (d) => { t += d; }); h.stderr.on('data', (d) => { t += d; });
  h.on('close', (codigo) => { const m = /^plantas=(.*)$/m.exec(readFileSync(sal, 'utf8')); listo({ t, codigo, plantas: m ? JSON.parse(m[1]) : null }); });
});
const claves = (r) => (r.plantas || []).map((x) => x.planta).join(' ');

let r = await correr();
ok(claves(r) === 'atc cdu tmz', 'Sin publicado.json en el sitio (la primera vez) se publican todas, ATC primero');
ok(r.plantas.map((x) => x.carpeta).join(' ') === 'controlaccesos controlaccesos-cdu controlaccesos-tmz', 'Cada una a su carpeta (ATC, la primera, sin apellido)');
const alDia = () => { sitio.controlaccesos = huella('atc'); sitio['controlaccesos-cdu'] = huella('cdu'); sitio['controlaccesos-tmz'] = huella('tmz'); };
alDia();
r = await correr();
ok(claves(r) === '' && /igual que en el sitio/.test(r.t), 'Todo igual que en el sitio: no se publica ninguna');

pon('plantas/atc/index.html', 'cambio sólo en ATC'); git('add', '-A'); git('commit', '-qm', 'dos');
r = await correr({ ANTES: uno });
ok(claves(r) === 'atc', 'Un cambio en ATC publica sólo ATC');
alDia();

pon('plantas/cdu/tests/x.txt', 'otra prueba'); pon('plantas/cdu/docs/y.md', 'otro doc'); pon('plantas/cdu/CLAUDE.md', 'y'); pon('plantas/cdu/config/config.example.php', '<?php // z'); pon('mobile/z.txt', 'app 2');
git('add', '-A'); const dos = git('rev-parse', 'HEAD'); git('commit', '-qm', 'tres');
r = await correr({ ANTES: dos });
ok(claves(r) === '', 'Un cambio sólo en pruebas, documentos, la plantilla de config o la app no publica ninguna planta');

sitio['controlaccesos-tmz'] = 'la-de-antes';
r = await correr({ ANTES: dos });
ok(claves(r) === 'tmz' && /otra versión/.test(r.t), 'La planta cuya publicación falló antes se publica sola en el siguiente push');
alDia();

sitio['controlaccesos-cdu'] = 'no';
r = await correr({ ANTES: dos });
ok(claves(r) === 'cdu', 'Si no se puede saber qué hay en el sitio, esa planta se publica (volver a subir lo mismo no cambia nada)');
alDia();

r = await correr({ MENSAJE: 'Arreglo\n\n[publicar: cdu]' });
ok(claves(r) === 'cdu', '[publicar: cdu] en el mensaje la publica aunque esté igual');
r = await correr({ MENSAJE: '[publicar: tmz, atc]' });
ok(claves(r) === 'atc tmz', '[publicar: tmz, atc], las dos');
r = await correr({ MENSAJE: '[publicar: todas]' });
ok(claves(r) === 'atc cdu tmz', '[publicar: todas]');
r = await correr({ MENSAJE: '[publicar: xyz]' });
ok(claves(r) === '' && /no existen: xyz/.test(r.t), 'Una planta que no existe se avisa y no detiene nada');
r = await correr({ ELEGIDAS: 'cdu' });
ok(claves(r) === 'cdu', 'La que se elige en «Run workflow»');

pon('plantas/nuevo/api/index.php', '<?php'); pon('plantas/nuevo/composer.json', '{}'); git('add', '-A'); git('commit', '-qm', 'planta nueva');
r = await correr({ ANTES: dos });
ok(claves(r) === 'nuevo' && r.plantas[0].carpeta === 'controlaccesos-nuevo', 'Una planta nueva es una carpeta nueva: se publica sola, sin tocar las demás');

const antes = huella('atc');
pon('plantas/atc/composer.json', '{"require":{}}'); git('add', '-A'); git('commit', '-qm', 'librerías');
ok(huella('atc') !== antes, 'Cambiar las librerías (composer.json) también cuenta como un cambio de la planta');

// Se regresa un cambio mientras la publicación anterior va en camino: el sitio todavía tiene lo de antes, pero este push la tocó
const conCambio = git('rev-parse', 'HEAD'); sitio.controlaccesos = antes;
pon('plantas/atc/composer.json', '{}'); git('add', '-A'); git('commit', '-qm', 'regresar'); sitio['controlaccesos-nuevo'] = huella('nuevo');
r = await correr({ ANTES: conCambio });
ok(claves(r) === 'atc', 'Un push que regresa un cambio se publica aunque el sitio todavía no haya recibido el cambio');

// El candado: un commit que cambia una planta sin nombrarla en su título no la publica
const commitSitio = {};
srv.removeAllListeners('request');
srv.on('request', (q, r) => {
  const c = (/^\/([^/]+)\/publicado\.json/.exec(q.url) || [])[1];
  r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify({ huella: sitio[c] || '', commit: commitSitio[c] || '' }));
});
const publicadoYa = () => { alDia(); sitio['controlaccesos-nuevo'] = huella('nuevo'); const h = git('rev-parse', 'HEAD'); for (const c of ['controlaccesos', 'controlaccesos-cdu', 'controlaccesos-tmz', 'controlaccesos-nuevo']) commitSitio[c] = h; return h; };
let antesDe = publicadoYa();
pon('plantas/atc/index.html', 'a1'); pon('plantas/tmz/index.html', 't1'); git('add', '-A'); git('commit', '-qm', 'ATC: la lista dice la hora');
r = await correr({ ANTES: antesDe });
ok(claves(r) === 'atc' && /tmz .*DETENIDA.*ATC: la lista dice la hora/.test(r.t) && /::error/.test(r.t), 'Un commit «ATC: …» que también tocó TMZ publica ATC y detiene TMZ, y lo dice en rojo');
r = await correr({ ANTES: antesDe }, '--candado', 'tmz');
ok(r.codigo === 1 && /::error/.test(r.t), 'Justo antes de subir se vuelve a revisar: TMZ no se sube');
r = await correr({ ANTES: antesDe }, '--candado', 'atc');
ok(r.codigo === 0, 'y ATC, que sí está nombrada, sí');
r = await correr({ ANTES: antesDe, MENSAJE: 'algo [publicar: tmz]' });
ok(claves(r) === 'tmz' && /atc .*PENDIENTE.*sólo pide tmz/.test(r.t), '[publicar: tmz] lo autoriza y publica SÓLO TMZ: ATC queda pendiente para el siguiente push');
r = await correr({ ANTES: antesDe, MENSAJE: 'algo [publicar: tmz]' }, '--candado', 'tmz');
ok(r.codigo === 0, 'y la segunda revisión también lo acepta');
r = await correr({});
ok(claves(r) === 'atc', 'En el siguiente push, la pendiente (ATC) sale sola');
r = await correr({ MENSAJE: '[publicar: atc tmz]' });
ok(claves(r) === 'atc tmz', '[publicar: atc tmz], las dos');
antesDe = publicadoYa();
pon('plantas/atc/index.html', 'a2'); pon('plantas/cdu/index.html', 'c2'); pon('plantas/tmz/index.html', 't2'); git('add', '-A'); git('commit', '-qm', 'TODAS: el aviso de la app');
r = await correr({ ANTES: antesDe });
ok(claves(r) === 'atc cdu tmz', '«TODAS: …» publica todas las que tocó');
antesDe = publicadoYa();
pon('plantas/cdu/index.html', 'c3'); git('add', '-A'); git('commit', '-qm', 'Un arreglo de la caseta de CDU'); pon('plantas/cdu/tests/x.txt', 'zzz'); git('add', '-A'); git('commit', '-qm', 'Pruebas');
r = await correr({ ANTES: antesDe });
ok(claves(r) === 'cdu', 'Basta con que el título la nombre, y los commits que sólo tocan sus pruebas no cuentan');
antesDe = publicadoYa();
pon('plantas/cdu/index.html', 'c4'); git('add', '-A'); git('commit', '-qm', 'Catcdura'); pon('plantas/atc/index.html', 'a5'); git('add', '-A'); git('commit', '-qm', 'ATC: otra cosa');
r = await correr({ ANTES: antesDe });
ok(claves(r) === 'atc' && /cdu .*DETENIDA.*Catcdura/.test(r.t), 'La planta tiene que ir como palabra completa');

srv.close(); rmSync(D, { recursive: true, force: true });
console.log(mal ? `✘ ${mal} fallas` : 'TODO BIEN'); process.exit(mal ? 1 : 0);
