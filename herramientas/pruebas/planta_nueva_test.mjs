// Nace una planta (herramientas/planta-nueva.mjs), se revisa (revisar.mjs) y la conexión sigue siendo la misma en todas (conexion.mjs): en
// una copia de este repositorio, sin tocarlo. Uso: node herramientas/pruebas/planta_nueva_test.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), D = mkdtempSync(join(tmpdir(), 'ca-nueva-'));
let mal = 0;
const ok = (c, t) => { console.log((c ? '  ✔ ' : '  ✘ ') + t); if (!c) mal++; };
const lee = (f) => readFileSync(join(D, f), 'utf8'), pon = (f, t) => writeFileSync(join(D, f), t);
const nodo = (...a) => { const r = spawnSync('node', a, { cwd: D, encoding: 'utf8', maxBuffer: 64 << 20 }); return { codigo: r.status, t: r.stdout + r.stderr }; };
const git = (...a) => execFileSync('git', ['-c', 'user.name=prueba', '-c', 'user.email=prueba@example.com', ...a], { cwd: D, encoding: 'utf8', maxBuffer: 64 << 20 });
try {
  const lista = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\0')
    .filter((f) => f && existsSync(join(RAIZ, f)) && !/^plantas\/(?!atc\/|cdu\/|tmz\/)/.test(f));       // sólo las tres primeras: que QRO o MTY puedan existir de verdad
  execFileSync('rsync', ['-a', '--files-from=-', RAIZ + '/', D + '/'], { input: lista.join('\n') });
  git('init', '-q', '-b', 'rama'); git('add', '-A'); git('commit', '-qm', 'uno');
  const antes = readdirSync(join(D, 'plantas')).join();

  // Lo que no se puede
  for (const [a, t, re] of [
    [['atc'], 'una planta que ya existe', /Ya existe/], [['Planta1'], 'mayúsculas', /letras minúsculas/], [['nombrelargo'], 'más de 6 letras', /2 a 6/], [['1ab'], 'que empiece con número', /empieza con letra/],
    [['app'], 'una palabra que ya usa el sistema en el navegador (ca_app_…)', /ya es una palabra/], [['todas'], '«todas»', /ya es una palabra/],
    [['mty', 'MTY', '--carnet', 'AVBA'], 'las letras del carnet de otra planta', /ya las usa CDU/], [['mty', 'MTY', '--temporal', 'ATC'], 'las de las credenciales temporales de otra', /ya las usa ATC/],
    [['mty', 'MTY', '--carnet', 'MTY', '--temporal', 'MTY'], 'el carnet y las temporales con las mismas letras', /distintas/], [['mty', 'MTY', '--ids', '12345'], 'números a media decena de millar', /20001/],
    [['mty', 'MTY', '--de', 'xyz'], 'copiar de una que no existe', /No existe la planta/], [['mty', 'MTY', '--color', 'azul'], 'una opción que no existe', /No entiendo/],
  ]) { const r = nodo('herramientas/planta-nueva.mjs', ...a); ok(r.codigo === 1 && re.test(r.t), `no deja: ${t}`); }
  ok(readdirSync(join(D, 'plantas')).join() === antes && git('status', '--short') === '', 'y cuando no deja, no toca nada');

  // De TMZ (por omisión)
  let r = nodo('herramientas/planta-nueva.mjs', 'qro', 'QRO', '--largo', 'Quantum Querétaro');
  ok(r.codigo === 0 && /se puede publicar/.test(r.t), 'nace QRO y ya se puede publicar');
  const j = JSON.parse(lee('plantas/qro/api/plantas/qro.json'));
  ok(j.nombre === 'QRO' && j.tarjeta.qr.carnet.prefijo === 'QRO' && j.tarjeta.temporal.prefijos.join() === 'VQRO' && new RegExp(j.tarjeta.qr.patron).test('QRO-0001') && !new RegExp(j.tarjeta.qr.patron).test('TMZ-0001'),
     'con sus letras: lee «QRO-0001» y no «TMZ-0001»');
  ok(j.ids.desde === 20001 && !j.ids.propios, 'y números que ninguna otra usa (desde el 20001; TMZ ya no tiene un QR aparte para AVBA y ésta tampoco)');
  ok(readdirSync(join(D, 'plantas/qro/api/plantas')).join() === 'qro.json', 'sólo trae SUS reglas, no las de las demás');
  ok(!existsSync(join(D, 'plantas/qro/demo')) && !existsSync(join(D, 'plantas/qro/config/config.php')), 'sin la demostración ni ninguna configuración');
  ok(/clave: 'qro'.*carpeta: 'controlaccesos-qro'/.test(lee('plantas/qro/js/planta.js')) && !/clave: 'tmz'/.test(lee('plantas/qro/js/planta.js')), 'js/planta.js con su renglón');
  ok(/^# Planta QRO \(Quantum Querétaro\)/.test(lee('plantas/qro/CLAUDE.md')) && /docs\/cuidados\//.test(lee('plantas/qro/CLAUDE.md')) && /\*\*QRO\*\* \(Quantum Querétaro\).*plantas\/qro/.test(lee('CLAUDE.md')) && /\| QRO \(Quantum Querétaro\) \| .*controlaccesos-qro/.test(lee('README.md')), 'con su CLAUDE.md y en los índices de la raíz');
  ok(existsSync(join(D, 'plantas/qro/tests/referencia/pantalla/qro_planta_test.js')) && !/\bTMZ\b/.test(lee('plantas/qro/tests/referencia/pantalla/qro_planta_test.js')) && /CLAVE=qro/.test(lee('plantas/qro/tests/referencia/planta.env')), 'y sus pruebas, con sus letras y números');
  const suPrueba = (f) => lee('plantas/qro/tests/referencia/pantalla/' + f);
  ok(suPrueba('qro_planta_test.js').includes('/^200\\d\\d$/') && suPrueba('caseta_simple_pantalla_test.js').includes('/^2\\d{4}$/') && !/\^3\\d|\^300/.test(suPrueba('qro_planta_test.js') + suPrueba('caseta_simple_pantalla_test.js')), 'también los que van dentro de una expresión (/^200\\d\\d$/)');
  ok(j.plantaDelPersonal === 'QRO' && /planta === 'QRO'/.test(suPrueba('api_nomina_un_qr_test.mjs')) && !/=== 'EL CLÉRIGO'/.test(suPrueba('api_nomina_un_qr_test.mjs')), 'y la planta de la nómina es ella');
  ok(!/plantas\/(atc|cdu|tmz)\//.test(git('status', '--short', '-uall')), 'a las otras plantas no les cambió nada');
  git('add', '-A'); git('commit', '-qm', 'QRO: planta nueva');
  // La siguiente ya no toma lo de ésta
  r = nodo('herramientas/planta-nueva.mjs', 'mty', 'MTY', '--de', 'cdu');
  const m = JSON.parse(lee('plantas/mty/api/plantas/mty.json'));
  ok(r.codigo === 0 && m.ids.desde === 40001 && m.ids.propios.desde === 45001 && m.tarjeta.qr.carnet.prefijo === 'MTY', 'otra más, copiada de CDU: 40001 y 45001');
  r = nodo('herramientas/planta-nueva.mjs', 'gdl', 'GDL', '--de', 'atc');
  const g = JSON.parse(lee('plantas/gdl/api/plantas/gdl.json'));
  ok(r.codigo === 0 && g.lector === 'ocr' && g.tarjeta.temporal.prefijos.join() === 'VGDL' && !g.ids && !existsSync(join(D, 'plantas/gdl/demo')), 'y una de credencial impresa, copiada de ATC (el ID lo pone el cliente)');
  const suya = (f) => readFileSync(join(D, 'plantas/gdl', f), 'utf8');
  ok(!existsSync(join(D, 'plantas/gdl/plantas.php')) && !existsSync(join(D, 'plantas/gdl/docs/archivos/plantas.php.md')) && /^DirectoryIndex index\.html$/m.test(suya('.htaccess')) && !/plantas\.php/.test(suya('.htaccess') + suya('CLAUDE.md')) && g.nombreCompleto,
    'el menú de las plantas se queda en ATC: la nueva abre su entrada y lleva su nombreCompleto');

  // Los números: los de otra planta, sólo a propósito y avisando; cuando se acaben, lo dice
  r = nodo('herramientas/planta-nueva.mjs', 'mva', 'MVA', '--ids', '30001');
  ok(r.codigo === 0 && /30001: esos números ya los usa TMZ/.test(r.t), 'con --ids se pueden repetir los de otra planta, y lo advierte');
  git('add', '-A'); git('commit', '-qm', 'MTY, GDL y MVA: plantas nuevas');
  for (const [p, a, b] of [['qro', 20001, 50001], ['mty', 40001, 60001], ['mva', 70001, 80001]]) { const x = `plantas/${p}/api/plantas/${p}.json`, o = JSON.parse(lee(x)); o.ids.desde = a; o.ids.propios = { ...o.ids.propios, desde: b }; pon(x, JSON.stringify(o)); }
  r = nodo('herramientas/planta-nueva.mjs', 'slp', 'SLP');
  ok(r.codigo === 1 && /Ya no hay 10 000 números/.test(r.t) && !existsSync(join(D, 'plantas/slp')), 'cuando ya no quedan números libres lo dice (y cómo seguir), sin crear nada');
  git('checkout', '-q', '--', 'plantas');

  // Lo que une a las plantas es igual en todas
  ok(nodo('herramientas/conexion.mjs').codigo === 0 && nodo('herramientas/revisar.mjs', 'todas').codigo === 0, 'las siete plantas pasan la revisión y su conexión es la misma');
  pon('plantas/cdu/api/CuentasPlantas.php', lee('plantas/cdu/api/CuentasPlantas.php') + '\n// un cambio sólo aquí\n');
  pon('plantas/cdu/js/planta.js', lee('plantas/cdu/js/planta.js').replace("'use strict';", "'use strict'; var X = 1;"));
  r = nodo('herramientas/revisar.mjs', 'cdu');
  ok(r.codigo === 1 && /CuentasPlantas\.php: no es igual/.test(r.t) && /js\/planta\.js: no es igual/.test(r.t), 'si alguien los cambia en una sola planta, esa planta no se publica');
  r = nodo('herramientas/conexion.mjs', 'cdu');
  ok(r.codigo === 0 && nodo('herramientas/conexion.mjs').codigo === 0 && /un cambio sólo aquí/.test(lee('plantas/tmz/api/CuentasPlantas.php')), 'conexion.mjs los copia a todas');
  ok(/clave: 'tmz'/.test(lee('plantas/tmz/js/planta.js')) && /var X = 1/.test(lee('plantas/tmz/js/planta.js')) && !/clave: 'tmz'/.test(lee('plantas/cdu/js/planta.js')), '…y en js/planta.js cada planta conserva su renglón');
  ok(nodo('herramientas/revisar.mjs', 'todas').codigo === 0, 'y otra vez se pueden publicar');
  // Sin sus reglas, no
  rmSync(join(D, 'plantas/qro/api/plantas/qro.json'));
  ok(nodo('herramientas/revisar.mjs', 'qro').codigo === 1, 'una planta sin su archivo de reglas no se publica');
} catch (e) { mal++; console.log('  ✘ ' + (e.stack || e)); } finally { rmSync(D, { recursive: true, force: true }); }
console.log(mal ? `${mal} FALLA(S)` : 'TODO BIEN');
process.exit(mal ? 1 : 0);
