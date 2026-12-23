// Un ID que NO está en la base del personal, en las pantallas de CDU (los IDs los pone AVBA: el número del carnet o el que da el sistema).
//  1) La caseta (accesos.html): el guardia le da un permiso a ese ID sin agregarlo a la base: «Buscar persona» → su carnet → «+ Agregar
//     permiso», sin leer la credencial (pedido del usuario: «El perfil de guardia deberá también poder agregar permisos»). La ventana dice
//     que no está en la base; el permiso se guarda con el ID, sus fotos y quién lo dio, sale en «Última credencial leída» y en la tableta
//     sola al leer esa credencial, y en «Buscar persona» se le cambia la vigencia o se quita. Administración tiene el mismo botón. La
//     ventana de «Buscar persona» cabe completa aunque el navegador enseñe sus barras.
//  2) Personal y permisos (personal.html): sólo la gente de la base. Buscar un ID que no está no ofrece darle permisos ni hay tarjeta de
//     permisos de IDs sueltos (PADRON_LISTAR responde sin fuera_base), y personal.html?id=… de un ID que no está abre «Agregar persona».
//     «Leídos en la caseta y no están en la base» → «Agregar a la base»: ya con su nombre, el permiso que le dio el guardia se queda con él.
// Contra la planta CDU (tests/referencia/plantas.sh); la cámara de la tableta se simula. Personas, IDs y equipos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const { mkdirSync, writeFileSync } = require('fs');
const crypto = require('crypto');
const os = require('os');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const TMP = os.tmpdir() + '/ca-cdu-permisos-fuera-base/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const get = async (raiz, accion, tok, q = {}) => (await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: { Authorization: 'Bearer ' + tok } })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' ? 'D' : '', modo: '', llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const EN40 = new Date(Date.UTC(Y, M - 1, DD + 40)).toISOString().slice(0, 10), EN40_TX = EN40.split('-').reverse().join('/');      // una vigencia de dentro de 40 días
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');

// Las fotos del pase y del equipo (con GD): dos de un color
mkdirSync(TMP, { recursive: true });
const foto = (r, g, a) => execSync(`php -r '$i = imagecreatetruecolor(800, 600); imagefill($i, 0, 0, imagecolorallocate($i, ${r}, ${g}, ${a})); imagejpeg($i, null, 85);'`);
writeFileSync(TMP + 'pase.jpg', foto(230, 200, 60));
writeFileSync(TMP + 'equipo.jpg', foto(200, 40, 40));

// La cámara de la tableta (el lector de QR de la página): un lienzo con una cara y, abajo, el QR que se le ponga
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 720; lienzo.height = 1280;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 720, 1280);
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(360, 420, 125, 160, 0, 0, Math.PI * 2); g.fill();
    const i = window.__cam.img;
    if (i) { const s = 280, cy = 930; g.fillStyle = '#fff'; g.fillRect(360 - s / 2 - 22, cy - s / 2 - 22, s + 44, s + 44); g.drawImage(i, 360 - s / 2, cy - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => { if (!url) { window.__cam.img = null; ok(); return; } const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url; });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function pagina(b, s, ruta, conCamara, modo) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (modo) await ctx.addInitScript(m => { localStorage.setItem('ca_cdu_accesos_modo_equipo', JSON.stringify(m)); }, modo);   // (lo recuerda la tableta)
  if (conCamara) await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogo = d.message(); d.accept(); });
  await p.goto(CDU + ruta);
  return p;
}
async function caseta(b, s, conCamara, modo) {
  const p = await pagina(b, s, 'accesos.html', conCamara, modo);
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 1; } catch (e) { return false; } }, null, { timeout: 10000 });
  await espera(500);
  return p;
}
async function buscar(p, q) {
  await p.fill('#buscar-q', q);
  await p.press('#buscar-q', 'Enter');
  await p.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
  await p.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
  await espera(300);
}

(async () => {
  const b = await chromium.launch();
  try {
    let r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
    ok(r.status === 'success', 'CDU: una persona en la base');

    // ══ 1) La caseta: el guardia, desde «Buscar persona» ══
    const cg = await caseta(b, ses('punto2', 'ACCESOS'), true);
    await buscar(cg, '00287');
    ok(await cg.isVisible('#per-permiso') && (await txt(cg, '#per-permiso')).trim() === '+ Agregar permiso', 'CDU: el guardia tiene «+ Agregar permiso» en «Buscar persona» (ya da todos los permisos)');
    await cg.click('#per-cerrar');
    await buscar(cg, 'AVBA-0777');
    ok(await txt(cg, '#per-nombre') === 'No está en la base' && /Este ID no está en la base del personal/.test(await txt(cg, '#per-permisos')),
       'CDU: «Buscar persona» con un carnet que no está en la base (AVBA-0777): «No está en la base»');
    ok(await visible(cg, '#per-permiso') && await txt(cg, '#per-permiso') === '+ Agregar permiso', 'CDU: …y el guardia también tiene «+ Agregar permiso»');
    await cg.screenshot({ path: D + 'fuera_base_cdu_buscar.png' });
    // La ventana nunca se esconde detrás de las barras del navegador (pasó en un teléfono: con 94vh quedaba más alta que lo que se
    // ve, cortada arriba y abajo). Se simulan las barras: el fondo de la ventana pierde 60 px arriba y 90 abajo, como cuando el
    // navegador enseña su barra de la dirección y su barra de abajo— con una persona de mucha información (su foto, requisitos,
    // cursos: aquí, un relleno de 1500 px); la ventana debe quedar completa a la vista y deslizarse por dentro hasta «Cerrar»
    const cabe = await cg.evaluate(() => {
      const f = document.getElementById('v-persona'), ve = f.querySelector('.ventana');
      const relleno = document.createElement('div'); relleno.style.height = '1500px';
      ve.insertBefore(relleno, ve.firstChild.nextSibling);
      f.style.top = '60px'; f.style.bottom = '90px';
      const v = ve.getBoundingClientRect();
      ve.scrollTop = ve.scrollHeight;
      const bt = document.getElementById('per-cerrar').getBoundingClientRect();
      const r = { arriba: Math.round(v.top), abajo: Math.round(v.bottom), alto: innerHeight,
                  ok: v.top >= 60 && v.bottom <= innerHeight - 90 && bt.top >= v.top && bt.bottom <= v.bottom + 1 };
      relleno.remove(); ve.scrollTop = 0; f.style.top = ''; f.style.bottom = '';
      return r;
    });
    ok(cabe.ok, 'CDU: con las barras del navegador a la vista, la ventana de «Buscar persona» queda completa y «Cerrar» se alcanza deslizando (de ' + cabe.arriba + ' a ' + cabe.abajo + ' px; la pantalla mide ' + cabe.alto + ')');
    // «+ Agregar permiso»: con ese ID, sin tipo marcado
    await cg.click('#per-permiso');
    await cg.waitForSelector('#v-perm:not([hidden])');
    const idPerm = await cg.inputValue('#perm-id');
    ok(/^0*777$/.test(idPerm) && await cg.$$eval('#perm-tipos [aria-pressed=true]', l => l.length) === 0, 'CDU: la ventana del permiso abre con ese ID (' + idPerm + ') y sin tipo marcado');
    ok(/no está en la base del personal\. El permiso se guarda con este ID: la caseta lo ve al leer su credencial/.test(await txt(cg, '#perm-quien')),
       'CDU: …y dice que no está en la base y que la caseta lo verá: «' + await txt(cg, '#perm-quien') + '»');
    const tipos = await cg.$$eval('#perm-tipos button', l => l.filter(x => x.getClientRects().length > 0).map(x => x.dataset.v).join());
    ok(tipos === 'HERRAMIENTA,CELULAR,COMPUTADORA,RADIO,MOCHILA,OTRO' && await cg.isHidden('#perm-nota-adm'), 'CDU: el guardia ve todos los tipos (dispositivos, herramientas y mochila): ' + tipos);
    await cg.setInputFiles('#perm-archivo', TMP + 'pase.jpg'); await espera(500);
    await cg.click('#perm-tipos [data-v=HERRAMIENTA]');
    await cg.setInputFiles('#perm-archivo-equipo', TMP + 'equipo.jpg'); await espera(500);
    await cg.fill('#perm-detalle', 'Esmeriladora angular');
    await cg.screenshot({ path: D + 'fuera_base_cdu_permiso.png' });
    await cg.click('#perm-guardar');
    const fila = () => sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', tipos, detalle, origen, usuario, usuario_nombre, activo, foto <> '') FROM personal_permisos WHERE clave='777'");
    ok(await hasta(() => fila() === 'HERRAMIENTA|Esmeriladora angular|caseta|punto2|CASETA PUNTO 2|1|1'), 'CDU: el permiso llega al servidor con el ID 00777, a nombre del guardia y con la foto del pase');
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_permisos_fotos f JOIN personal_permisos p ON p.id = f.permiso_id WHERE p.clave='777' AND f.clase='E'") === '1', 'CDU: …con la foto del equipo');
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE clave='777'") === '0', 'CDU: …sin agregarlo a la base');
    // Al leer esa credencial, con los botones
    await cg.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await cg.click('.cap.ent'); await cg.waitForSelector('#lqr:not([hidden])');
    await cg.evaluate(u => window.__qr(u), svgQR('AVBA-0777'));
    await cg.waitForSelector('#hecho:not([hidden])', { timeout: 10000 });
    const hecho = await txt(cg, '#hecho');
    ok(/ENTRADA REGISTRADA/.test(hecho) && /Este ID no está en la base del personal/.test(hecho), 'CDU: al leer su credencial, la confirmación avisa que no está en la base (su entrada se registra)');
    await cg.screenshot({ path: D + 'fuera_base_cdu_entrada.png' });
    await cg.evaluate(() => window.__qr(null));
    await cg.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await cg.waitForSelector('#hecho', { state: 'hidden', timeout: 8000 }).catch(() => {});
    const ult = await txt(cg, '#tarjeta-ultima');
    ok(await visible(cg, '#tarjeta-ultima [data-permiso=HERRAMIENTA]') && /ESMERILADORA ANGULAR/.test(ult) && /Este ID no está en la base del personal/.test(ult),
       'CDU: «Última credencial leída» enseña su permiso en grande (HERRAMIENTA · ESMERILADORA ANGULAR) y que no está en la base');
    await (await cg.$('#tarjeta-ultima')).screenshot({ path: D + 'fuera_base_cdu_ultima.png' });
    // «Cambiar vigencia o quitar ›»: en «Buscar persona», como el de cualquiera
    await cg.click('#tarjeta-ultima .pmv-editar');
    await cg.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
    await cg.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(/ESMERILADORA ANGULAR/.test(await txt(cg, '#per-permisos')) && (await cg.$$('#per-permisos .pmc .fotos img')).length === 2, 'CDU: …de ahí a «Buscar persona»: el permiso con sus dos fotos (el pase y el equipo)');
    await cg.click('#per-permisos [data-pm-vig]');
    await cg.fill('#per-permisos .pm-acc input[type=date]', EN40);
    await cg.click('#per-permisos [data-pm-vig-ok]');
    ok(await hasta(async () => (await txt(cg, '#per-permisos')).includes('Vigente hasta el ' + EN40_TX)) && sql('ca_prueba_cdu', "SELECT vigencia FROM personal_permisos WHERE clave='777'") === EN40,
       'CDU: …el guardia le pone fecha: vigente hasta el ' + EN40_TX);
    await cg.click('#per-cerrar');
    // …y le quita uno que le dio Administración
    const extra = (await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: 'AVBA-0777', tipos: 'CELULAR', detalle: 'Motorola gris', vigencia: '' })).id;
    await buscar(cg, 'AVBA-0777');
    cg.__dialogo = '';
    await cg.click('#per-permisos [data-pm-quitar="' + extra + '"]');
    ok(/^¿Quitar el permiso de celular \(«Motorola gris»\) del ID 00777\?/.test(cg.__dialogo) && await hasta(() => sql('ca_prueba_cdu', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${extra}`) === '0|CASETA PUNTO 2'),
       'CDU: …y quita el de celular que le dio Administración (pregunta antes): «' + cg.__dialogo.split('\n')[0] + '»');
    ok(await hasta(async () => (await cg.$$('#per-permisos .pmc')).length === 1), 'CDU: …queda sólo el de la herramienta');
    // «N con permisos» de Personal y permisos: los de la base, que son los que se ven ahí (este carnet no está)
    const lista = await (await fetch(CDU + 'api/index.php?action=PADRON_LISTAR', { headers: { Authorization: 'Bearer tok-admin' } })).json();
    ok(lista.con_permisos === +sql('ca_prueba_cdu', 'SELECT COUNT(DISTINCT clave) FROM personal_permisos WHERE activo = 1 AND clave IN (SELECT clave FROM personal)')
       && +sql('ca_prueba_cdu', 'SELECT COUNT(DISTINCT clave) FROM personal_permisos WHERE activo = 1') === lista.con_permisos + 1, 'CDU: Personal y permisos no lo cuenta en «con permisos»: ' + lista.con_permisos);
    await cg.close();
    // La tableta sola («Siempre ENTRADA»), al leer esa credencial
    const ts = await caseta(b, ses('punto4', 'ACCESOS'), true, 'E');
    await ts.waitForSelector('#lqr:not([hidden])', { timeout: 12000 });
    await ts.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await ts.evaluate(u => window.__qr(u), svgQR('AVBA-0777'));
    await ts.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /REGISTRADA/.test(x.textContent); }, null, { timeout: 12000 });
    const panel = await ts.evaluate(() => { const x = document.querySelector('#lqr .lqr-panel'), pm = x.querySelector('.lqr-p-pm'); return { color: x.className, txt: x.textContent, pm: pm ? pm.textContent : '' }; });
    await ts.screenshot({ path: D + 'fuera_base_cdu_tableta.png' });
    ok(/HERRAMIENTA/.test(panel.pm) && /ESMERILADORA ANGULAR/.test(panel.pm) && /amarillo/.test(panel.color) && /No está en la base del personal: pasa con el guardia/.test(panel.txt),
       'CDU: la tableta sola, al leerla, en amarillo: su permiso en grande y «No está en la base del personal: pasa con el guardia»');
    await ts.close();
    // Administración: el mismo botón en la caseta, también para quien sí está en la base
    const ac = await caseta(b, ses('admin', 'ADMIN'), false);
    await buscar(ac, '00287');
    ok(await visible(ac, '#per-permiso') && await txt(ac, '#per-permiso') === '+ Agregar permiso', 'CDU: Administración también tiene «+ Agregar permiso» (y a quien sí está en la base)');
    await ac.click('#per-permiso');
    await ac.waitForSelector('#v-perm:not([hidden])');
    ok(await ac.inputValue('#perm-id') === '00287' && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(ac, '#perm-quien')), 'CDU: …con su nombre de la base');
    await ac.close();

    // ══ 2) Personal y permisos (Administración), con un permiso de un ID que no está en la base ══
    r = await get(CDU, 'PADRON_LISTAR', 'tok-admin');
    ok(r.status === 'success' && !('fuera_base' in r), 'CDU: PADRON_LISTAR no cambia (sin fuera_base)');
    const c = await pagina(b, ses('admin', 'ADMIN'), 'personal.html');
    await c.waitForSelector('#lista .per', { timeout: 8000 });
    await c.fill('#q', '77777'); await espera(900);
    ok(/Nadie coincide/.test(await txt(c, '#lista')) && !(await c.$('[data-perm-id]')) && await c.isHidden('#c-fuera'), 'CDU: buscar un ID que no está queda como siempre');
    await c.close();
    const c2 = await pagina(b, ses('admin', 'ADMIN'), 'personal.html?id=88888');
    await c2.waitForSelector('#v-per:not([hidden])', { timeout: 8000 });
    await espera(400);
    ok(await c2.isVisible('#f-per') && await c2.isHidden('#per-fuera') && await c2.isHidden('#sec-permisos'), 'CDU: ?id= de un ID que no está abre «Agregar persona» como siempre');
    await c2.close();
    // «Leídos en la caseta y no están en la base» → «Agregar a la base»: el permiso se queda con la persona
    const c3 = await pagina(b, ses('planta', 'PLANTA'), 'personal.html');
    await c3.waitForSelector('#c-faltan:not([hidden])', { timeout: 8000 });
    ok(/00777/.test(await txt(c3, '#faltan')) && await visible(c3, '#faltan [data-falta]') && !(await c3.$('[data-falta-perm]')),
       'CDU: «Leídos en la caseta y no están en la base»: el 00777, con «Agregar a la base» (sin el botón «Permisos»)');
    await c3.click('#faltan [data-falta]');
    await c3.waitForSelector('#v-per:not([hidden])');
    ok(await c3.isVisible('#f-per') && await c3.inputValue('#p-codigo') === '00777' && await c3.isHidden('#per-fuera'), 'CDU: «Agregar a la base» abre sus datos con el ID puesto');
    await c3.fill('#p-nombre', 'JULIAN ANDRES MORALES TREVIÑO');
    await c3.fill('#p-empresa', 'MONTAJES DEL GOLFO');
    await c3.click('#p-guardar');
    ok(await hasta(async () => (await txt(c3, '#per-tit')) === 'JULIAN ANDRES MORALES TREVIÑO' && /Esmeriladora angular/.test(await txt(c3, '#permisos')) && /\(en la caseta\)/.test(await txt(c3, '#permisos'))),
       'CDU: ya en la base, el permiso que le dio el guardia se queda con él');
    await c3.screenshot({ path: D + 'fuera_base_cdu_agregado.png' });
    await c3.click('#v-per [data-cerrar]');
    ok(await hasta(async () => await c3.isHidden('#c-faltan')), 'CDU: …y sale de «Leídos en la caseta y no están en la base»');
    await c3.close();
    r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto2', { id: '00777' });
    ok(r.persona && r.persona[1] === 'JULIAN ANDRES MORALES TREVIÑO' && (r.permisos || []).length === 1 && r.permisos[0].detalle === 'Esmeriladora angular' && r.permisos[0].vigencia === EN40,
       'CDU: la caseta ya lo ve con su nombre y su permiso, vigente hasta el ' + EN40_TX);
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
