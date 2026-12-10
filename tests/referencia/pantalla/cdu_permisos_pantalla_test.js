// CDU: los permisos de dispositivos electrónicos sólo los da el administrador de la planta y las entradas y salidas sólo las
// registra el guardia. Pedido del usuario: «En CDU, el ingreso o los guardias no podrán asignar permisos de celular. Eso lo podrá
// asignar solo el administrador de planta. El administrador de planta podrá ingresar el ID manualmente o escanearlo y desde ahí dar
// el permiso para teléfonos. Hay que tomar en cuenta que ese escaneo no debe registrar ni un ingreso ni una salida desde el perfil del
// administrador. Solo las entradas y salidas las registra el perfil del guardia»; y después: «Es de celular y de computadora o de
// dispositivos electrónicos. Herramientas sí». «No tenemos que hacer modificaciones en ATC».
// Reglas de la planta (api/plantas/cdu.json → tarjeta: registraSoloGuardia y permisosAdministracion); ATC no las tiene.
//  1) El servidor: el guardia no da permisos de celular, computadora, radio ni otro electrónico (tampoco escrito como «Otro» o como
//     herramienta); herramientas (también eléctricas) y otras cosas sí; el administrador de la planta y Administración sí; el
//     administrador no registra entradas, salidas ni credenciales temporales (el guardia sí); «Dar salida» sigue; en ATC, todo igual.
//  2) La caseta del administrador de la planta: sin ENTRADA, SALIDA ni temporales (con el aviso de cómo dar un permiso); «Buscar
//     persona» → «📷 Leer credencial» (QR) → «📱 Dar permiso» con «Celular» ya marcado: el permiso llega y no se registra nada.
//  3) La caseta del guardia: ENTRADA como siempre y en «Agregar permiso» ya no están «Celular», «Computadora» ni «Radio» (lo
//     dice) y una bocina escrita como «Otro» no se guarda.
//  4) ATC sin estas reglas: el guardia ve todos los tipos y en «Buscar persona» hay «+ Agregar permiso» (para todos, también a un ID
//     que no está en la base: permisos_fuera_base_pantalla_test.js), no el «📱 Dar permiso» de CDU.
// Contra las dos plantas (tests/referencia/plantas.sh); la cámara se simula. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, extra) => Object.assign({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' ? 'D' : '', modo: '', llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const ahora = execSync("php -r 'date_default_timezone_set(\"America/Mexico_City\"); echo date(\"Y-m-d H:i:s\");'").toString().trim();
const uid = p => p + '-' + crypto.randomBytes(6).toString('hex');
// Un permiso con la foto del pase (la caseta la pide), como lo manda la página
async function permisoConFoto(raiz, tok, codigo, tipos, detalle) {
  const jpg = execSync(`php -r '$i=imagecreatetruecolor(120,90); imagefill($i,0,0,imagecolorallocate($i,200,200,200)); ob_start(); imagejpeg($i,null,80); echo base64_encode(ob_get_clean());'`).toString();
  const fd = new FormData(); fd.append('action', 'PERMISO_AGREGAR'); fd.append('uid', uid('pm')); fd.append('codigo', codigo); fd.append('tipos', tipos);
  if (detalle) fd.append('detalle', detalle);
  fd.append('foto', new Blob([Buffer.from(jpg, 'base64')], { type: 'image/jpeg' }), 'pase.jpg');
  return (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
}

/* La cámara del equipo, simulada: un lienzo con el QR que se le ponga (window.__qr(url)) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 720, 1280);
    const i = window.__cam.img;
    if (i) { const s = 280; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, 930 - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, 930 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function caseta(b, raiz, s) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  await p.goto(raiz + 'accesos.html');
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 1; } catch (e) { return false; } }, null, { timeout: 10000 });
  // (las reglas del lector las baja la página que tiene lector: en CDU siempre —el de QR de la página—; en ATC sólo con la app)
  if (raiz === CDU) await p.waitForFunction(() => { try { return !!JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null'); } catch (e) { return false; } }, null, { timeout: 10000 });
  await espera(400);
  return p;
}
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);

(async () => {
  const b = await chromium.launch();
  try {
    for (const raiz of [CDU, ATC]) {
      const r = await post(raiz, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE', cargo: 'SOLDADOR' });
      ok(r.status === 'success', (raiz === CDU ? 'CDU' : 'ATC') + ': una persona en la base');
    }
    const reglas = await (await fetch(CDU + 'api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json();
    ok(reglas.reglas && reglas.reglas.registraSoloGuardia === true && JSON.stringify(reglas.reglas.permisosAdministracion) === '["CELULAR","COMPUTADORA","RADIO","ELECTRONICO"]',
       'CDU tiene sus reglas: registraSoloGuardia y permisosAdministracion (los dispositivos electrónicos)');
    const atcReglas = await (await fetch(ATC + 'api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json();
    ok(atcReglas.reglas && !('registraSoloGuardia' in atcReglas.reglas) && !('permisosAdministracion' in atcReglas.reglas), 'ATC no tiene esas reglas');

    // ── 1) El servidor ──
    let r = await permisoConFoto(CDU, 'tok-punto1', '00287', 'CELULAR');
    ok(r.status === 'error' && r.codigo === 'SOLO_ADMINISTRACION' && /el permiso de celular sólo lo autoriza el administrador de la planta/.test(r.message),
       'CDU: el guardia NO da un permiso de celular («' + r.message + '»)');
    for (const [tipos, detalle, que] of [['COMPUTADORA', 'Laptop Dell', 'el permiso de computadora o tablet'], ['RADIO', '', 'el permiso de radio'],
                                         ['OTRO', 'Bocina bluetooth JBL', 'un dispositivo electrónico'], ['OTRO', 'Tablet Samsung', 'el permiso de computadora o tablet'],
                                         ['HERRAMIENTA', 'Celular Samsung', 'el permiso de celular'], ['OTRO', 'Cámara fotográfica', 'un dispositivo electrónico']]) {
      r = await permisoConFoto(CDU, 'tok-punto1', '00287', tipos, detalle);
      ok(r.status === 'error' && r.codigo === 'SOLO_ADMINISTRACION' && r.message.indexOf(que + ' sólo lo autoriza el administrador de la planta') >= 0,
         'CDU: el guardia NO da ' + tipos + (detalle ? ' «' + detalle + '»' : '') + ' («' + r.message + '»)');
    }
    for (const [tipos, detalle] of [['HERRAMIENTA', 'Manguera hidráulica'], ['HERRAMIENTA', 'Taladro y multímetro'], ['OTRO', 'Pantalla facial'], ['HERRAMIENTA', '']]) {
      r = await permisoConFoto(CDU, 'tok-punto1', '00287', tipos, detalle);
      ok(r.status === 'success', 'CDU: el guardia sí da ' + tipos + (detalle ? ' «' + detalle + '»' : '') + ' (herramientas, también eléctricas, y lo que no es electrónico)');
    }
    r = await post(CDU, 'PERMISO_AGREGAR', 'tok-planta', { uid: uid('pm'), codigo: '00287', tipos: 'CELULAR', detalle: 'Celular Samsung negro' });
    ok(r.status === 'success', 'CDU: el administrador de la planta sí da el permiso de celular');
    r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { uid: uid('pm'), codigo: '00287', tipos: 'CELULAR', detalle: 'Celular Motorola azul' });
    ok(r.status === 'success', 'CDU: Administración AVBA también');
    for (const t of ['CELULAR', 'COMPUTADORA', 'RADIO']) {
      r = await permisoConFoto(ATC, 'tok-punto1', '00287', t);
      ok(r.status === 'success', 'ATC no cambia: el guardia da el permiso de ' + t.toLowerCase() + ' como siempre');
    }
    r = await permisoConFoto(ATC, 'tok-punto1', '00287', 'OTRO', 'Bocina bluetooth');
    ok(r.status === 'success', 'ATC no cambia: …y una bocina como «Otro»');
    const ent = tok => post(CDU, 'ACCESO_REGISTRAR', tok, { uid: uid('rg'), tipo: 'entrada', codigo: '00287', capturado: ahora, lugar: 'ACCESO', origen: 'manual' });
    r = await ent('tok-planta');
    ok(r.status === 'error' && r.codigo === 'SOLO_GUARDIA' && /sólo las registra la cuenta del guardia/.test(r.message), 'CDU: el administrador de la planta NO registra entradas («' + r.message + '»)');
    r = await ent('tok-admin');
    ok(r.status === 'error' && r.codigo === 'SOLO_GUARDIA', 'CDU: Administración AVBA tampoco');
    r = await post(CDU, 'ACCESO_TEMPORAL', 'tok-planta', { uid: uid('tm'), tipo: 'entrada', credencial: 'CDU-0100', capturado: ahora, lugar: 'ACCESO', identificacion: 'foto' });
    ok(r.status === 'error' && r.codigo === 'SOLO_GUARDIA', '…ni ingresos con credencial temporal');
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros") === '0', '…y no queda nada registrado');
    r = await ent('tok-punto1');
    ok(r.status === 'success', 'CDU: el guardia registra la entrada como siempre');
    r = await post(CDU, 'ACCESOS_DAR_SALIDA', 'tok-planta', { id: '00287' });
    ok(r.status === 'success', 'CDU: «Dar salida» del administrador (una corrección desde En planta) sigue: ' + (r.message || ''));
    r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-admin', { uid: uid('rg'), tipo: 'entrada', codigo: '00287', capturado: ahora, lugar: 'ACCESO', origen: 'manual' });
    ok(r.status === 'success', 'ATC no cambia: Administración registra como siempre');

    // ── 2) La caseta del administrador de la planta (CDU) ──
    const a = await caseta(b, CDU, ses('planta', 'PLANTA'));
    await a.waitForFunction(() => !document.getElementById('nota-solo-guardia').hidden, null, { timeout: 8000 });
    ok(!(await visible(a, '.cap.ent')) && !(await visible(a, '.cap.sal')) && !(await visible(a, '.cap.tmpe')) && !(await visible(a, '.cap.tmps')),
       'el administrador de la planta no ve ENTRADA, SALIDA ni los temporales');
    ok(await visible(a, '.cap.inc') && await visible(a, '.cap.obs'), '…sí INCIDENCIA y OBSERVACIÓN');
    ok(/las entradas y salidas las registra la cuenta del guardia/.test(await a.textContent('#nota-solo-guardia')) && /Dar permiso/.test(await a.textContent('#nota-solo-guardia')),
       '…y el aviso le dice cómo dar un permiso («Buscar persona» → «📱 Dar permiso»)');
    await a.screenshot({ path: 'tests/referencia/pantalla/cdu_permisos_admin.png' });
    const antes = sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros");
    await a.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await a.click('#buscar-leer');
    await a.waitForSelector('#lqr:not([hidden])');
    await a.evaluate(u => window.__qr(u), svgQR('AVBA-0287'));
    await a.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
    // Con internet, «Buscar persona» le pregunta primero al servidor (la consulta en línea, cuidado 25): «Consultando la base de datos…»
    await a.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await a.textContent('#per-nombre')), '«📷 Leer credencial» lee el QR y abre a la persona');
    ok(await visible(a, '#per-permiso') && (await a.textContent('#per-permiso')).trim() === '📱 Dar permiso', '…con «📱 Dar permiso»');
    await a.click('#per-permiso');
    await a.waitForSelector('#v-perm:not([hidden])');
    ok(await a.inputValue('#perm-id') === '00287' && await a.getAttribute('#perm-tipos [data-v=CELULAR]', 'aria-pressed') === 'true' && await a.isHidden('#perm-nota-adm'),
       'el permiso se abre con su ID y «Celular» ya marcado');
    await a.fill('#perm-detalle', 'Celular Xiaomi gris, serie 4K2J');
    await a.click('#perm-guardar');
    ok(await hasta(() => sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_permisos WHERE clave='287' AND tipos='CELULAR' AND origen='admin' AND detalle LIKE '%Xiaomi%'") === '1'),
       'el permiso de celular llega (a nombre del administrador de la planta)');
    await espera(800);
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros") === antes, 'leer la credencial para el permiso NO registró ninguna entrada ni salida');
    await a.close();

    // ── 3) La caseta del guardia (CDU): «Celular» ya no está en sus permisos ──
    const g = await caseta(b, CDU, ses('punto2', 'ACCESOS'));
    ok(await visible(g, '.cap.ent') && await visible(g, '.cap.sal') && await g.isHidden('#nota-solo-guardia'), 'el guardia ve ENTRADA y SALIDA como siempre');
    await g.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await g.click('.cap.ent');
    await g.waitForSelector('#lqr:not([hidden])');
    await g.evaluate(u => window.__qr(u), svgQR('AVBA-0287'));
    await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    await g.evaluate(() => document.getElementById('hecho').click());
    await g.click('#btn-permiso');
    await g.waitForSelector('#v-perm:not([hidden])');
    ok(await g.isHidden('#perm-tipos [data-v=CELULAR]') && await g.isHidden('#perm-tipos [data-v=COMPUTADORA]') && await g.isHidden('#perm-tipos [data-v=RADIO]') &&
       await g.isVisible('#perm-tipos [data-v=HERRAMIENTA]') && await g.isVisible('#perm-tipos [data-v=OTRO]'),
       'en «Agregar permiso» del guardia ya no están «Celular», «Computadora o tablet» ni «Radio» (sí «Herramienta o material» y «Otro»)');
    const notaG = await g.textContent('#perm-nota-adm');
    ok(/los permisos de celular, computadora o tablet, radio y otros dispositivos electrónicos .* los autoriza el administrador de la planta/.test(notaG) && /Tú puedes dar los de herramienta o material/.test(notaG),
       '…y lo dice: «' + notaG + '»');
    await g.click('#perm-tipos [data-v=OTRO]');
    await g.fill('#perm-detalle', 'Bocina bluetooth');
    await g.click('#perm-guardar');
    ok(/un dispositivo electrónico sólo lo autoriza el administrador de la planta/.test(await g.textContent('#perm-err')) && await g.isVisible('#v-perm'),
       'una bocina escrita como «Otro» no se guarda: «' + (await g.textContent('#perm-err')) + '»');
    await g.click('#perm-mas');
    ok(await g.evaluate(() => { const bs = document.querySelectorAll('#perm-eqs .perm-eq'); const b = bs[bs.length - 1]; return ['CELULAR', 'COMPUTADORA', 'RADIO'].every(v => b.querySelector('[data-v=' + v + ']').hidden) && !b.querySelector('[data-v=HERRAMIENTA]').hidden; }),
       '…tampoco en el segundo equipo');
    await g.screenshot({ path: 'tests/referencia/pantalla/cdu_permisos_guardia.png' });
    await g.close();

    // ── ATC no cambia: el guardia ve «Celular» y el administrador de la planta registra ──
    const ga = await caseta(b, ATC, ses('punto3', 'ACCESOS'));
    await ga.evaluate(() => document.getElementById('btn-permiso').click());   // (está en «Última credencial leída», que sale al leer una)
    await ga.waitForSelector('#v-perm:not([hidden])');
    ok(await ga.isVisible('#perm-tipos [data-v=CELULAR]') && await ga.isVisible('#perm-tipos [data-v=COMPUTADORA]') && await ga.isVisible('#perm-tipos [data-v=RADIO]') && await ga.isHidden('#perm-nota-adm'),
       'ATC: el guardia sigue viendo todos los tipos (celular, computadora, radio…), sin aviso');
    await ga.close();
    const aa = await caseta(b, ATC, ses('planta', 'PLANTA'));
    ok(await visible(aa, '.cap.ent') && await aa.isHidden('#nota-solo-guardia'), 'ATC: el administrador de la planta sigue viendo ENTRADA');
    await aa.fill('#buscar-q', '00287');
    await aa.press('#buscar-q', 'Enter');
    await aa.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
    // (ATC: «+ Agregar permiso» en «Buscar persona», también a un ID que no está en la base, sin «Celular» marcado:
    //  permisos_fuera_base_pantalla_test.js; aquí, que no es el «📱 Dar permiso» de CDU)
    ok(await visible(aa, '#per-permiso') && (await aa.textContent('#per-permiso')).trim() === '+ Agregar permiso' && await aa.isVisible('#per-cerrar'),
       'ATC: «Buscar persona» tiene «+ Agregar permiso» (no el «📱 Dar permiso» de CDU)');
    await aa.click('#per-permiso');
    await aa.waitForSelector('#v-perm:not([hidden])');
    ok(await aa.$$eval('#perm-tipos [aria-pressed=true]', l => l.length) === 0, 'ATC: …sin «Celular» ya marcado');
    await aa.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
