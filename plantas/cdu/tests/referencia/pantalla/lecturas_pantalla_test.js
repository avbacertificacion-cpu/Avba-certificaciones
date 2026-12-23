// Lo que se lee y el nombre que se ve, en CDU (cuidados 13 y 18): el QR del carnet sólo trae su número; el nombre SIEMPRE sale de la base.
//  1) Con la base vacía se avisa en grande: en el menú, en el control de accesos y en la caseta; lo que se lea se guarda con su ID, sin nombre.
//  2) Con la base: la entrada y la salida con el nombre de la base y sin avisos; un carnet que no está en la base se registra sin nombre y se
//     dice; con el lector también se escribe el número; la lista del turno del guardia y la de Administración.
//  3) Personal y permisos: los carnets leídos que no están en la base, para agregarlos.
// (Que el nombre leído por la cámara corrija el ID es de ATC, que lee el texto impreso: su prueba, en plantas/atc. El lector de QR mismo:
// cdu_qr_pantalla_test.js.) La cámara se simula; contra la API de CDU en local. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const { camara, leer } = require('./camara_qr.js');
const B = 'http://localhost:8794/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };
const post = async (accion, payload) => (await fetch(B + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
  body: JSON.stringify({ action: accion, payload }) })).json();
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), turno: u === 'admin' ? '' : 'D' });
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const ANA = 'ANA SOFIA RUIZ PAEZ', RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE';
/** El último registro de un ID: tipo, nombre guardado, qué se decidió de la lectura y el nombre leído */
const registro = cod => sql(`SELECT CONCAT_WS('|', a.tipo, a.nombre, COALESCE(l.resultado, ''), COALESCE(l.nombre_leido, '')) FROM accesos_registros a
  LEFT JOIN accesos_lecturas l ON l.clase = 'R' AND l.uid = a.uid WHERE a.codigo = '${cod}' ORDER BY a.id DESC LIMIT 1`);
const cuantos = cod => +sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo = '${cod}'`);

let b;
async function equipo(u, pagina = 'accesos.html') {
  const movil = u !== 'admin';
  const ctx = await b.newContext(movil ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' }
                                       : { viewport: { width: 1280, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(camara);
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses(u));
  const p = await ctx.newPage(); p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + pagina); await p.waitForLoadState('load');
  return p;
}
const cerrar = async p => { ok(!p.errores.length, 'sin errores de JavaScript (' + p.url().split('/').pop() + ')' + (p.errores.length ? ': ' + p.errores.join(' | ') : '')); await p.context().close(); };

(async () => {
  b = await chromium.launch();

  // ── 1) Con la base vacía ──
  let p = await equipo('admin', 'index.html');
  ok(await hasta(async () => await p.isVisible('#aviso-base') && /La base del personal está vacía/.test(await txt(p, '#aviso-base'))), 'menú de Administración: avisa que la base del personal está vacía');
  await cerrar(p);
  p = await equipo('admin');
  ok(await hasta(async () => await p.isVisible('#banda-base') && /La base del personal está vacía/.test(await txt(p, '#banda-base'))) && !!(await p.$('#banda-base a[href="personal.html"]')),
     'control de accesos (Administración): el mismo aviso, con el enlace a Personal y permisos');
  await cerrar(p);
  let g = await equipo('punto1');
  ok(await hasta(async () => await g.isVisible('#banda-base') && /no tiene la base del personal/.test(await txt(g, '#banda-base'))), 'caseta: avisa que el equipo no tiene la base (se guarda el ID, sin nombre)');
  let t = await leer(g, '00412');
  ok(/ENTRADA REGISTRADA/.test(t) && /ID 00412/.test(t) && /Nombre no leído/.test(t), 'sin base se registra con su ID y se dice que no hay nombre: «' + t.slice(0, 160) + '»');
  ok(await hasta(() => registro('00412') === 'entrada||FUERA|'), '…y en el servidor queda sin nombre (' + registro('00412') + ')');
  await cerrar(g);

  // ── 2) Con la base ──
  for (const [codigo, nombre, empresa] of [['00412', ANA, 'Servicios Industriales'], ['00287', RAMIRO, 'Montajes del Golfo']]) await post('PADRON_GUARDAR', { codigo, nombre, empresa });
  p = await equipo('admin', 'index.html');
  ok(await hasta(async () => /2 personas en la base/.test(await txt(p, '#m-personal'))) && await p.isHidden('#aviso-base'), 'con la base cargada el aviso se quita y el menú dice cuántas personas tiene');
  await cerrar(p);
  g = await equipo('punto1');
  ok(await hasta(async () => (await g.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_padron') || 'null') || {}).total)) === 2) && await g.isHidden('#banda-base'), 'caseta: con la base, sin aviso');
  t = await leer(g, '00287');
  ok(/ENTRADA REGISTRADA/.test(t) && t.includes(RAMIRO) && /ID 00287/.test(t) && !/leído por la cámara|La cámara leyó|no está en la base/.test(t), 'el QR del carnet AVBA-0287: su nombre, de la base: «' + t.slice(0, 160) + '»');
  ok(await hasta(() => registro('00287') === 'entrada|' + RAMIRO + '|SOLO_ID|'), '…y así queda guardado (' + registro('00287') + ')');
  t = await leer(g, '00412', 'sal');
  ok(/SALIDA REGISTRADA/.test(t) && t.includes(ANA) && /Entró/.test(t), 'su salida, con la hora de su entrada: «' + t.slice(0, 160) + '»');
  ok(await hasta(() => registro('00412').startsWith('salida|' + ANA)), '…guardada con su nombre');
  // un carnet que no está en la base
  t = await leer(g, '07002');
  ok(/ENTRADA REGISTRADA/.test(t) && /ID 07002/.test(t) && /no está en la base/.test(t), 'un carnet que no está en la base: se registra con su ID y se avisa: «' + t.slice(0, 200) + '»');
  ok(await hasta(() => registro('07002') === 'entrada||FUERA|'), '…sin nombre (' + registro('07002') + ')');
  // el QR sólo trae el número: aunque venga escrito de otra forma es la misma persona
  const antes = cuantos('00287');
  t = await leer(g, 'AVBA-287', 'sal');
  ok(t.includes(RAMIRO) && await hasta(() => cuantos('00287') === antes + 1), '«AVBA-287», sin su cero, es el mismo carnet: «' + t.slice(0, 120) + '»');
  await g.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  const lista = await g.$$eval('#lista li.reg', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(lista.some(x => x.includes(RAMIRO + ' · 00287')) && lista.some(x => /No está en la base · 07002/.test(x)), 'la lista del guardia: los nombres de la base, o «No está en la base»: ' + lista.slice(0, 5).join(' ¦ ').slice(0, 260));
  await cerrar(g);
  p = await equipo('admin');
  ok(await hasta(async () => { const x = await txt(p, '#lista'); return x.includes(RAMIRO) && x.includes(ANA) && /No está en la base · 07002/.test(x); }) && await p.isHidden('#banda-base'), 'la lista del turno de Administración dice lo mismo');
  await cerrar(p);

  // ── 3) Los que faltan en la base ──
  p = await equipo('admin', 'personal.html');
  ok(await hasta(async () => /07002/.test(await txt(p, '#faltan'))) && !/00287|00412/.test(await txt(p, '#faltan')), 'Personal y permisos: «Leídos en la caseta y no están en la base»: ' + (await txt(p, '#faltan')).slice(0, 160));
  await p.click('#faltan [data-falta="0"]');
  ok(await hasta(async () => (await p.inputValue('#p-codigo')) === '07002') && (await p.inputValue('#p-nombre')) === '', 'agregarlo trae su ID; el nombre se escribe (el QR no lo trae)');
  await cerrar(p);

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
