// Los permisos del guardia y quién registra en la caseta de ATC (accesos.html y api; cuidado 8): el guardia da TODOS los permisos (celular,
// computadora o tablet, radio, herramienta o cualquier otro dispositivo) y las entradas y salidas las registran el guardia, Administración
// AVBA y el administrador de la planta. En ATC ninguna regla reserva los permisos de dispositivos a la administración
// (permisosAdministracion) ni las entradas y salidas a la cuenta del guardia (registraSoloGuardia), y no hay permiso de mochila.
//  1) El servidor: las reglas; el guardia da once permisos de todos los tipos, cada uno a su nombre y con la foto del pase; Administración y
//     la planta también los dan. Los tres registran entradas y salidas; la planta, además, credenciales temporales y «Dar salida» (el guardia
//     no la tiene). La cuenta del cliente ni registra ni da permisos.
//  2) La caseta del guardia, con la app: registra una entrada; «+ Agregar permiso» enseña todos los tipos, sin avisos, también en el segundo
//     equipo; y desde «Buscar persona» da un celular y una cámara fotográfica con sus fotos, sin registrar nada.
//  3) La caseta del administrador de la planta, con la app: todos los botones; «📷 Leer credencial» → «+ Agregar permiso», sin tipo marcado y
//     sin registrar nada; y con SALIDA y ENTRADA registra a la persona.
//  4) Sin la app (el navegador): el guardia ve los mismos tipos, la planta tiene ENTRADA y «+ Agregar permiso», y Administración registra una
//     entrada con la foto de la credencial y su ID.
// Lo demás de los permisos: varios equipos a la vez, permisos_equipos_pantalla_test.js; un ID que no está en la base,
// permisos_fuera_base_pantalla_test.js; quitarlos y cambiar su vigencia, permisos_editar_pantalla_test.js.
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh), y la app simulada. Hora fija: hoy a las 12:00, en la pantalla y en
// el servidor. Personas, equipos e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const ATC = 'http://localhost:8796/controlaccesos/';
const D = os.tmpdir() + '/ca-atc-permisos-guardia/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const HOY = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${HOY} 12:00:00`;
const cabeceras = tok => ({ 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok });
const post = async (accion, tok, payload = {}) => (await fetch(ATC + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...cabeceras(tok) }, body: JSON.stringify({ action: accion, payload }) })).json();
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' ? 'D' : '', modo: '', llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);
const uid = p => p + '-' + crypto.randomBytes(6).toString('hex');
const RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE', GRISELDA = 'GRISELDA PAOLA RENTERIA ACUÑA';
/** Todo lo que cuenta como un paso por la caseta: entradas, salidas y credenciales temporales */
const pasos = () => sql('SELECT (SELECT COUNT(*) FROM accesos_registros) + (SELECT COUNT(*) FROM accesos_temporales)');
/** Un permiso con la foto del pase (al guardia se le pide), como lo manda la página */
async function permisoConFoto(tok, codigo, tipos, detalle) {
  const fd = new FormData(); fd.append('action', 'PERMISO_AGREGAR'); fd.append('uid', uid('pm')); fd.append('codigo', codigo); fd.append('tipos', tipos);
  if (detalle) fd.append('detalle', detalle);
  fd.append('foto', new Blob([fs.readFileSync(D + 'pase.jpg')], { type: 'image/jpeg' }), 'pase.jpg');
  return (await fetch(ATC + 'api/index.php', { method: 'POST', headers: cabeceras(tok), body: fd })).json();
}

// La app de ATC simulada: leer() entrega lo que haya en __lecturas y anota con qué título abrió la cámara
function app() {
  window.__lecturas = []; window.__camara = []; window.__ev = {};
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, continuo: true, observaciones: true, pitido: true, version: 999 }),
    leer: o => { window.__camara.push(o.titulo); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
    continuo: () => Promise.resolve({ iniciado: true }), mostrar: () => Promise.resolve({ mostrado: true }), detener: () => Promise.resolve(),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); } } } };
}
/** La caseta en una tableta con la app o, sin ella, en el navegador */
async function caseta(b, s, conApp = true) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (conApp) await ctx.addInitScript(app);
  await ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': AHORA });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(`${HOY}T12:00:00-06:00`));
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  await p.goto(ATC + 'accesos.html');
  await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 2; } catch (e) { return false; } }, null, { timeout: 15000 });
  // …y, con la app, las reglas de la planta: con ellas se decide qué botones y qué permisos ve cada quien
  if (conApp) await p.waitForFunction(() => !!localStorage.getItem('ca_tarjeta_reglas'), null, { timeout: 15000 });
  await espera(400);
  return p;
}
/** Lee una credencial con un botón de la pantalla */
async function leer(p, boton, codigo, nombre) {
  await p.evaluate(([codigo, nombre]) => window.__lecturas.push({ codigo, nombre, ms: 500 }), [codigo, nombre]);
  await p.click(boton);
}
/** ENTRADA o SALIDA con la app: regresa lo que dice la confirmación */
async function registrar(p, boton, codigo, nombre) {
  await leer(p, boton, codigo, nombre);
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  const t = await txt(p, '#hecho');
  await p.evaluate(() => document.getElementById('hecho').click());
  return t;
}
const llego = (codigo, tipo, usuario) => hasta(() => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo='${codigo}' AND tipo='${tipo}' AND usuario='${usuario}' AND capturado='${AHORA}'`) === '1');
async function buscar(p, q) {
  await p.fill('#buscar-q', q);
  await p.press('#buscar-q', 'Enter');
  await p.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
}
/** Los tipos de permiso que se ven en un equipo de «+ Agregar permiso» */
const TODOS = 'HERRAMIENTA,CELULAR,COMPUTADORA,RADIO,OTRO';
const tipos = (p, equipo = 0) => p.evaluate(k => [...document.querySelectorAll('#perm-eqs .perm-eq')[k].querySelectorAll('.eq-tipos [data-v]')]
  .filter(x => !x.hidden && x.getClientRects().length).map(x => x.dataset.v).join(), equipo);
const marcados = p => p.$$eval('#perm-tipos [aria-pressed=true]', l => l.length);
const BOTONES = ['.cap.ent', '.cap.sal', '.cap.tmpe', '.cap.tmps', '.cap.inc', '.cap.obs'];
const conTodos = async p => { for (const s of BOTONES) if (!(await visible(p, s))) return false; return p.isHidden('#nota-solo-guardia'); };

(async () => {
  fs.mkdirSync(D, { recursive: true });
  for (const [n, c] of [['pase', '230,200,60'], ['celular', '40,90,200'], ['camara', '30,30,30'], ['credencial', '200,200,200']])
    execSync(`php -r '$i=imagecreatetruecolor(320,240); imagefill($i,0,0,imagecolorallocate($i,${c})); imagejpeg($i,"${D}${n}.jpg",80);'`);
  const b = await chromium.launch();
  try {
    let r;
    for (const [codigo, nombre] of [['00287', RAMIRO], ['00412', GRISELDA]]) {
      r = await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'CONSTRUCTORA DEL NORTE', cargo: 'SOLDADOR' });
      ok(r.status === 'success', 'ATC: ' + nombre + ' en la base');
    }

    // ── 1) El servidor ──
    const reglas = (await (await fetch(ATC + 'api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: cabeceras('tok-punto1') })).json()).reglas;
    ok(reglas && !('registraSoloGuardia' in reglas) && !('permisosAdministracion' in reglas), 'ATC no tiene las reglas que reservan los registros al guardia ni los permisos a la administración');
    const once = [['CELULAR', 'Samsung Galaxy A56, serie RZ0000TEST'], ['COMPUTADORA', 'Laptop Dell'], ['RADIO', ''], ['OTRO', 'Bocina bluetooth'], ['OTRO', 'Tablet Samsung'], ['HERRAMIENTA', 'Celular Samsung'],
                  ['OTRO', 'Cámara fotográfica'], ['HERRAMIENTA', 'Manguera hidráulica'], ['HERRAMIENTA', 'Taladro y multímetro'], ['OTRO', 'Pantalla facial'], ['HERRAMIENTA', '']];
    for (const [t, detalle] of once) {
      r = await permisoConFoto('tok-punto1', '00287', t, detalle);
      ok(r.status === 'success', 'ATC: el guardia da el permiso de ' + t.toLowerCase() + (detalle ? ' «' + detalle + '»' : '') + (r.status === 'success' ? '' : ' («' + r.message + '»)'));
    }
    ok(sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='287' AND usuario='punto1' AND origen='caseta' AND foto<>'' AND activo=1") === '11', '…los 11 quedan a su nombre, dados en la caseta y con la foto del pase');
    r = await permisoConFoto('tok-punto1', '00287', 'MOCHILA');
    ok(r.status === 'error' && /Marca qué permiso es: herramienta o material, celular, computadora, radio u otro/.test(r.message), 'en ATC no hay permiso de mochila: «' + r.message + '»');
    r = await post('PERMISO_AGREGAR', 'tok-planta', { uid: uid('pm'), codigo: '00287', tipos: 'CELULAR', detalle: 'Celular Samsung negro' });
    ok(r.status === 'success', 'ATC: el administrador de la planta también da un permiso de celular');
    r = await post('PERMISO_AGREGAR', 'tok-admin', { uid: uid('pm'), codigo: '00287', tipos: 'CELULAR', detalle: 'Celular Motorola azul' });
    ok(r.status === 'success', 'ATC: Administración AVBA también');

    const pasa = (tok, tipo, hora) => post('ACCESO_REGISTRAR', tok, { uid: uid('rg'), tipo, codigo: '00287', capturado: `${HOY} ${hora}:00`, lugar: 'ACCESO', origen: 'manual' });
    for (const [tok, quien, sale, entra] of [['tok-punto1', 'el guardia', '10:20', '10:00'], ['tok-planta', 'el administrador de la planta', '11:00', '10:40']]) {
      const e = await pasa(tok, 'entrada', entra), s = await pasa(tok, 'salida', sale);
      ok(e.status === 'success' && s.status === 'success', 'ATC: ' + quien + ' registra una entrada (' + entra + ') y una salida (' + sale + ')');
    }
    r = await pasa('tok-admin', 'entrada', '11:20');
    ok(r.status === 'success', 'ATC: Administración AVBA también registra una entrada (11:20)');
    r = await post('ACCESOS_DAR_SALIDA', 'tok-punto1', { id: '00287' });
    ok(r.status === 'error', '«Dar salida» (la corrección desde En planta) no es del guardia: «' + r.message + '»');
    r = await post('ACCESOS_DAR_SALIDA', 'tok-planta', { id: '00287' });
    ok(r.status === 'success' && /RAMIRO ESTEBAN VILLARREAL DUARTE ya no aparece en planta/.test(r.message), '…sí del administrador de la planta: «' + r.message + '»');
    ok(sql("SELECT GROUP_CONCAT(CONCAT(usuario,' ',tipo,' ',DATE_FORMAT(capturado,'%H:%i')) ORDER BY capturado SEPARATOR ', ') FROM accesos_registros WHERE codigo='00287'") ===
       'punto1 entrada 10:00, punto1 salida 10:20, planta entrada 10:40, planta salida 11:00, admin entrada 11:20, planta salida 12:00', '…y en la base quedan las seis, cada una a nombre de quien la registró');
    const temporal = (tipo, hora) => post('ACCESO_TEMPORAL', 'tok-planta', { uid: uid('tm'), tipo, credencial: 'ATC-0100', capturado: `${HOY} ${hora}:00`, lugar: 'ACCESO', identificacion: 'foto' });
    const te = await temporal('entrada', '11:30'), ts = await temporal('salida', '11:45');
    ok(te.status === 'success' && ts.status === 'success' && ts.ingreso === `${HOY} 11:30:00`, 'ATC: la planta registra el ingreso y la salida de una credencial temporal: «' + te.message + '», «' + ts.message + '»');
    const [cr, cp] = [await pasa('tok-cliente', 'entrada', '11:50'), await post('PERMISO_AGREGAR', 'tok-cliente', { uid: uid('pm'), codigo: '00287', tipos: 'CELULAR', detalle: 'Celular' })];
    ok(cr.status === 'error' && cp.status === 'error' && /sólo consulta el tablero/.test(cr.message) && /sólo consulta el tablero/.test(cp.message) && pasos() === '8',
       'la cuenta del cliente ni registra ni da permisos: «' + cr.message + '»');

    // ── 2) La caseta del guardia, con la app ──
    const g = await caseta(b, ses('punto2', 'ACCESOS'));
    ok(await conTodos(g), 'el guardia tiene ENTRADA, SALIDA, los temporales, INCIDENCIA y OBSERVACIÓN, sin ningún aviso');
    let t = await registrar(g, '.cap.ent', '00412', GRISELDA);
    ok(/ENTRADA REGISTRADA/.test(t) && t.includes(GRISELDA) && await llego('00412', 'entrada', 'punto2'), 'el guardia registra la entrada de ' + GRISELDA);
    await g.click('#btn-permiso');
    await g.waitForSelector('#v-perm:not([hidden])');
    ok(await g.inputValue('#perm-id') === '00412' && (await txt(g, '#perm-quien')).includes(GRISELDA), '«+ Agregar permiso» de «Última credencial leída» se abre con su ID y su nombre');
    ok(await tipos(g) === TODOS && await g.isHidden('#perm-nota-adm'), 'ATC: el guardia ve todos los tipos (herramienta, celular, computadora, radio y otro), sin mochila ni aviso');
    await g.click('#perm-mas');
    ok(await tipos(g, 1) === TODOS, '…también en el segundo equipo');
    await g.click('#perm-cancelar');
    ok(await g.isHidden('#v-perm') && sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='412'") === '0', '«Cancelar» no guarda nada');
    // «Buscar persona» → «+ Agregar permiso»: dos dispositivos electrónicos, cada uno con su foto
    const antes = pasos();
    await buscar(g, '00412');
    ok(await visible(g, '#per-permiso') && await txt(g, '#per-permiso') === '+ Agregar permiso', 'el guardia también tiene «+ Agregar permiso» en «Buscar persona»');
    await g.click('#per-permiso');
    await g.waitForSelector('#v-perm:not([hidden])');
    ok(await g.inputValue('#perm-id') === '00412' && await marcados(g) === 0, '…se abre con su ID y sin tipo marcado');
    await g.click('#perm-tipos [data-v=CELULAR]');
    await g.click('#perm-guardar');
    ok(/Toma la foto del permiso/.test(await txt(g, '#perm-err')), 'al guardia se le pide la foto del permiso: «' + await txt(g, '#perm-err') + '»');
    await g.setInputFiles('#perm-archivo', D + 'pase.jpg');
    await g.waitForSelector('#perm-img:not([hidden])');
    await g.click('#perm-guardar');
    ok(/Toma la foto del equipo/.test(await txt(g, '#perm-err')), '…y la del equipo: «' + await txt(g, '#perm-err') + '»');
    await g.setInputFiles('#perm-archivo-equipo', D + 'celular.jpg');
    await g.waitForSelector('#perm-img-equipo:not([hidden])');
    await g.fill('#perm-detalle', 'Celular Samsung Galaxy A56 negro, serie RZ0000PRUEBA');
    await g.click('#perm-mas');
    const eq2 = '#perm-eqs .perm-eq:nth-child(2)';
    await g.click(eq2 + ' .eq-tipos [data-v=OTRO]');
    const [foto2] = await Promise.all([g.waitForEvent('filechooser'), g.click(eq2 + ' .eq-foto-btn')]);
    await foto2.setFiles(D + 'camara.jpg');
    await g.waitForSelector(eq2 + ' .eq-img:not([hidden])');
    await g.fill(eq2 + ' .eq-detalle', 'Cámara fotográfica Canon');
    await g.screenshot({ path: D + 'guardia.png' });
    await g.click('#perm-guardar');
    const suyos = "SELECT GROUP_CONCAT(CONCAT_WS('|', tipos, detalle, usuario, origen, foto<>'', (SELECT COUNT(*) FROM personal_permisos_fotos f WHERE f.permiso_id=p.id AND f.clase='E')) ORDER BY tipos SEPARATOR ' + ') FROM personal_permisos p WHERE clave='412'";
    ok(await hasta(() => sql(suyos) === 'CELULAR|Celular Samsung Galaxy A56 negro, serie RZ0000PRUEBA|punto2|caseta|1|1 + OTRO|Cámara fotográfica Canon|punto2|caseta|1|1'),
       'el celular y la cámara fotográfica llegan a nombre del guardia, cada uno con la foto del pase y la suya');
    await espera(800);
    ok(pasos() === antes, '…y dar un permiso no registró ninguna entrada ni salida');
    await g.context().close();

    // ── 3) La caseta del administrador de la planta, con la app ──
    const a = await caseta(b, ses('planta', 'PLANTA'));
    ok(await conTodos(a), 'ATC: el administrador de la planta ve ENTRADA, SALIDA, los temporales, INCIDENCIA y OBSERVACIÓN, sin ningún aviso');
    await a.screenshot({ path: D + 'planta.png' });
    ok(await visible(a, '#buscar-leer') && /Leer credencial/.test(await txt(a, '#buscar-leer')), '«Buscar persona» también lee la credencial («📷 Leer credencial»)');
    await leer(a, '#buscar-leer', '00412', GRISELDA);
    await a.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
    ok(await txt(a, '#per-nombre') === GRISELDA && (await a.evaluate(() => window.__camara.join())) === 'BUSCAR PERSONA', '…y abre a la persona (la cámara dice «BUSCAR PERSONA»)');
    ok(await visible(a, '#per-permiso') && await txt(a, '#per-permiso') === '+ Agregar permiso', '…con «+ Agregar permiso»');
    await a.click('#per-permiso');
    await a.waitForSelector('#v-perm:not([hidden])');
    ok(await a.inputValue('#perm-id') === '00412' && await marcados(a) === 0 && await tipos(a) === TODOS && await a.isHidden('#perm-nota-adm'), '…que se abre con su ID, con todos los tipos y ninguno marcado');
    await a.click('#perm-tipos [data-v=CELULAR]');
    await a.fill('#perm-detalle', 'Celular Xiaomi gris, serie 4K2J');
    await a.click('#perm-guardar');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='412' AND tipos='CELULAR' AND usuario='planta' AND origen='admin' AND detalle='Celular Xiaomi gris, serie 4K2J'") === '1'),
       'el permiso de celular llega a nombre del administrador de la planta (sin fotos: a él no se le piden)');
    await espera(800);
    ok(pasos() === antes, 'leer la credencial para dar un permiso no registró ninguna entrada ni salida');
    t = await registrar(a, '.cap.sal', '00412', GRISELDA);
    ok(/SALIDA REGISTRADA/.test(t) && t.includes(GRISELDA) && await llego('00412', 'salida', 'planta'), 'con SALIDA, el administrador de la planta registra su salida');
    t = await registrar(a, '.cap.ent', '00412', GRISELDA);
    ok(/ENTRADA REGISTRADA/.test(t) && t.includes(GRISELDA) && await llego('00412', 'entrada', 'planta'), '…y con ENTRADA, su entrada');
    await a.context().close();

    // ── 4) Sin la app: la caseta en el navegador ──
    const ga = await caseta(b, ses('punto3', 'ACCESOS'), false);
    await ga.evaluate(() => document.getElementById('btn-permiso').click());   // (está en «Última credencial leída», que sale al leer una)
    await ga.waitForSelector('#v-perm:not([hidden])');
    ok(await tipos(ga) === TODOS && await ga.isHidden('#perm-nota-adm'), 'sin la app, el guardia ve todos los tipos (celular, computadora, radio…), sin aviso');
    await ga.context().close();
    const aa = await caseta(b, ses('planta', 'PLANTA'), false);
    ok(await visible(aa, '.cap.ent') && await aa.isHidden('#nota-solo-guardia'), 'sin la app, el administrador de la planta también tiene ENTRADA');
    await buscar(aa, '00287');
    ok(await visible(aa, '#per-permiso') && await txt(aa, '#per-permiso') === '+ Agregar permiso' && await aa.isVisible('#per-cerrar'), '…y en «Buscar persona», «+ Agregar permiso»');
    await aa.click('#per-permiso');
    await aa.waitForSelector('#v-perm:not([hidden])');
    ok(await marcados(aa) === 0, '…sin «Celular» ya marcado');
    await aa.context().close();
    const ad = await caseta(b, ses('admin', 'ADMIN'), false);
    ok(await conTodos(ad), 'Administración AVBA tiene los mismos botones');
    const [foto] = await Promise.all([ad.waitForEvent('filechooser'), ad.click('.cap.ent')]);
    await foto.setFiles(D + 'credencial.jpg');
    await ad.waitForSelector('#v-prev:not([hidden])');
    await ad.fill('#prev-id', '00287');
    await ad.click('#prev-guardar');
    ok(await llego('00287', 'entrada', 'admin') && sql("SELECT foto FROM accesos_registros WHERE codigo='00287' AND usuario='admin' ORDER BY id DESC LIMIT 1") === '',
       '…y registra una entrada con la foto de la credencial y su ID (la foto se queda en el equipo)');
    await ad.context().close();
  } catch (e) {
    fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
