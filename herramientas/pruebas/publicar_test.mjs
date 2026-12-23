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
ok(claves(r) === '' && /cdu .*NO SE SABE/.test(r.t) && /::warning/.test(r.t), 'Si el sitio no contesta por una planta que este push no cambió, no se publica a ciegas: lo avisa y se revisa en el siguiente');
r = await correr({ ANTES: dos }, '--candado', 'cdu');
ok(r.codigo === 1 && /no contestó/.test(r.t), '…y justo antes de subir, sin saber qué hay en el sitio tampoco se sube');
alDia();

r = await correr({ MENSAJE: 'Arreglo\n\n[publicar: cdu]' });
ok(claves(r) === 'cdu', '[publicar: cdu] en el mensaje la publica aunque esté igual');
r = await correr({ MENSAJE: '[publicar: tmz, atc]' });
ok(claves(r) === 'atc tmz', '[publicar: tmz, atc], las dos');
r = await correr({ MENSAJE: '[publicar: todas]' });
ok(claves(r) === 'atc cdu tmz', '[publicar: todas]');
r = await correr({ MENSAJE: 'TODAS: algo [publicar: tmz]\n\nCDU y ATC salen después, con [publicar: cdu] y [publicar: atc].' });
ok(claves(r) === 'tmz' && /sólo cuenta la primera/.test(r.t), 'Las marcas que el mensaje pone al explicar no son órdenes: sólo cuenta la primera');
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
ok(claves(r) === 'tmz' && /atc .*APARTADA.*sólo pide tmz/.test(r.t), '[publicar: tmz] lo autoriza y publica SÓLO TMZ: ATC queda apartada');
r = await correr({ ANTES: antesDe, MENSAJE: 'algo [publicar: tmz]' }, '--candado', 'tmz');
ok(r.codigo === 0, 'y la segunda revisión también lo acepta');
r = await correr({});
ok(claves(r) === 'atc', '(sin esa marca en ningún commit, ATC sale: es una publicación que faltaba)');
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

r = await correr({ ANTES: antesDe }, '--candado', 'cdu');
ok(r.codigo === 1, '(y tampoco se sube al revisarla otra vez)');

// «todas» es una palabra de todos los días: sólo autoriza como marca, «TODAS: …»
antesDe = publicadoYa();
pon('plantas/atc/index.html', 'a6'); pon('plantas/tmz/index.html', 't6'); git('add', '-A'); git('commit', '-qm', 'ATC: el guardia ve todas las incidencias, como en TMZ');
r = await correr({ ANTES: antesDe });
ok(claves(r) === 'atc' && /tmz .*DETENIDA/.test(r.t), 'Cuenta lo que va antes de los dos puntos: «ATC: … todas … TMZ» sólo nombra a ATC');
antesDe = publicadoYa();
pon('plantas/cdu/index.html', 'c7'); pon('plantas/tmz/index.html', 't7'); git('add', '-A'); git('commit', '-qm', 'CDU y TMZ: se quita algo'); git('revert', '--no-edit', 'HEAD'); pon('plantas/cdu/index.html', 'c8'); git('add', '-A'); git('commit', '-qm', 'CDU: otra vez');
r = await correr({ ANTES: antesDe });
ok(claves(r) === 'cdu' && !/DETENIDA/.test(r.t), '«CDU y TMZ: …» y regresarlo (Revert "CDU y TMZ: …") nombran a las dos');

// Un cambio delicado que sale planta por planta: lo que falta se queda APARTADO, aunque lleguen otros commits
antesDe = publicadoYa();
for (const p of ['atc', 'cdu', 'tmz']) pon(`plantas/${p}/index.html`, 'delicado'); git('add', '-A'); git('commit', '-qm', 'TODAS: el inicio de sesión [publicar: tmz]');
r = await correr({ ANTES: antesDe, MENSAJE: 'TODAS: el inicio de sesión [publicar: tmz]' });
ok(claves(r) === 'tmz' && (r.t.match(/APARTADA/g) || []).length >= 2, 'Sale TMZ; ATC y CDU quedan apartadas');
r = await correr({ MENSAJE: 'CDU: un arreglo que ya iba en camino' }, '--candado', 'cdu');
ok(r.codigo === 1 && /todavía no le toca/.test(r.t), '…y si CDU ya iba en camino con otro arreglo, no se lleva lo delicado');
sitio['controlaccesos-tmz'] = huella('tmz'); commitSitio['controlaccesos-tmz'] = git('rev-parse', 'HEAD');
let previo = git('rev-parse', 'HEAD');
pon('plantas/tmz/index.html', 'delicado, corregido'); git('add', '-A'); git('commit', '-qm', 'TMZ: arregla el inicio de sesión');
r = await correr({ ANTES: previo, MENSAJE: 'TMZ: arregla el inicio de sesión' });
ok(claves(r) === 'tmz' && /atc .*APARTADA.*TODAS: el inicio de sesión/.test(r.t) && /cdu .*APARTADA/.test(r.t) && /::warning/.test(r.t), 'Un arreglo «TMZ: …» a media salida publica TMZ y NO se lleva a ATC ni a CDU');
sitio['controlaccesos-tmz'] = huella('tmz'); commitSitio['controlaccesos-tmz'] = git('rev-parse', 'HEAD');
previo = git('rev-parse', 'HEAD');
pon('plantas/atc/index.html', 'delicado y otra cosa'); git('add', '-A'); git('commit', '-qm', 'ATC: otra cosa');
r = await correr({ ANTES: previo, MENSAJE: 'ATC: otra cosa' });
ok(claves(r) === '' && /atc .*APARTADA/.test(r.t), 'Un cambio de ATC tampoco sale solo mientras lleve encima lo delicado');
previo = git('rev-parse', 'HEAD');
pon('plantas/cdu/docs/y.md', 'nota'); git('add', '-A'); git('commit', '-qm', 'Sigue CDU [publicar: cdu]');
r = await correr({ ANTES: previo, MENSAJE: 'Sigue CDU [publicar: cdu]' });
ok(claves(r) === 'cdu', '[publicar: cdu]: le toca a CDU');
sitio['controlaccesos-cdu'] = huella('cdu'); commitSitio['controlaccesos-cdu'] = git('rev-parse', 'HEAD');
previo = git('rev-parse', 'HEAD');
pon('plantas/atc/docs/y.md', 'nota'); git('add', '-A'); git('commit', '-qm', 'Y ATC [publicar: todas]');
r = await correr({ ANTES: previo, MENSAJE: 'Y ATC [publicar: todas]' });
ok(claves(r) === 'atc cdu nuevo tmz', '[publicar: todas]: sale ATC');
for (const [k, c] of [['atc', 'controlaccesos'], ['cdu', 'controlaccesos-cdu'], ['tmz', 'controlaccesos-tmz'], ['nuevo', 'controlaccesos-nuevo']]) { sitio[c] = huella(k); commitSitio[c] = git('rev-parse', 'HEAD'); }
previo = git('rev-parse', 'HEAD');
pon('plantas/tmz/index.html', 'algo de TMZ'); git('add', '-A'); git('commit', '-qm', 'TMZ: algo [publicar: tmz]'); sitio['controlaccesos-tmz'] = huella('tmz'); commitSitio['controlaccesos-tmz'] = git('rev-parse', 'HEAD');
previo = git('rev-parse', 'HEAD');
pon('plantas/atc/index.html', 'un cambio normal'); git('add', '-A'); git('commit', '-qm', 'ATC: un cambio normal');
r = await correr({ ANTES: previo, MENSAJE: 'ATC: un cambio normal' });
ok(claves(r) === 'atc', 'Terminada la salida, un cambio de ATC vuelve a salir solo (una marca vieja que no le quitó nada no la aparta)');

// Regresar un cambio de todas y volver a ponerlo: git titula Revert "TODAS: …" y Reapply "TODAS: …"
for (const [k, c] of [['atc', 'controlaccesos'], ['cdu', 'controlaccesos-cdu'], ['tmz', 'controlaccesos-tmz'], ['nuevo', 'controlaccesos-nuevo']]) { sitio[c] = huella(k); commitSitio[c] = git('rev-parse', 'HEAD'); }
for (const p of ['atc', 'cdu', 'tmz']) pon(`plantas/${p}/index.html`, 'para todas'); git('add', '-A'); git('commit', '-qm', 'TODAS: algo');
git('revert', '--no-edit', 'HEAD'); for (const p of ['atc', 'cdu', 'tmz']) pon(`plantas/${p}/index.html`, 'otra vez para todas'); git('add', '-A'); git('commit', '-qm', 'Reapply "TODAS: algo"');
r = await correr({});
ok(claves(r) === 'atc cdu tmz' && !/DETENIDA/.test(r.t), 'Revert "TODAS: …" y Reapply "TODAS: …" también nombran a todas');

srv.close(); rmSync(D, { recursive: true, force: true });
console.log(mal ? `✘ ${mal} fallas` : 'TODO BIEN'); process.exit(mal ? 1 : 0);
