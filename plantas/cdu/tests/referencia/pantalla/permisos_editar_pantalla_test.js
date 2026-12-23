// Quitar un permiso y cambiar su vigencia (regla permisosEditables de api/accesos-tarjeta.json; cuidado 8). Pedido del usuario: «En Cdu
// también se debe poder modificar el permiso de dispositivos, en cualquier perfil de los que gestionan eso». El guardia y el
// administrador de la planta, en la caseta (accesos.html): «Buscar persona» trae «📅 Cambiar vigencia» y «Quitar permiso» en cada
// permiso, lo haya dado quien lo haya dado, y «Última credencial leída» (ahí sólo los iconos grandes) lleva a «Buscar persona»;
// Administración, en Personal y permisos (personal.html). Se revisa: la fecha nueva, «Sin fecha», una fecha que ya pasó (el permiso sale
// VENCIDO al leer su credencial) y «Cancelar»; quién la cambió y la de antes; quitarlo (pregunta antes, se deja de ver al momento y otra
// tableta baja la copia sin él); y que la tableta sola («Siempre ENTRADA») no trae los botones. Contra la planta CDU
// (tests/referencia/plantas.sh); la cámara de la tableta se simula. Personas y equipos inventados; las fechas se arman a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' ? 'D' : '', modo: '', llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10), dmy = f => f.split('-').reverse().join('/');
const EN190 = dia(190), EN160 = dia(160), EN70 = dia(70), EN40 = dia(40), HACE20 = dia(-20);
const vigencia = id => sql('ca_prueba_cdu', `SELECT IFNULL(vigencia,'-') FROM personal_permisos WHERE id=${id}`);
const cambios = id => +sql('ca_prueba_cdu', `SELECT COUNT(*) FROM personal_permisos_cambios WHERE permiso_id=${id}`);

const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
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
  p.__vigencias = 0;                                 // cuántas veces pidió cambiar una vigencia
  p.on('request', q => { if (q.method() === 'POST' && /PERMISO_VIGENCIA/.test(q.postData() || '')) p.__vigencias++; });
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogo = d.message(); d.accept(); });
  await p.goto(CDU + ruta);
  return p;
}
async function caseta(b, s, conCamara, modo) {
  const p = await pagina(b, s, 'accesos.html', conCamara, modo);
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 1 && x.permisos && x.permisos['287']; } catch (e) { return false; } }, null, { timeout: 15000 });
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
/** Alguien sale de la cámara de la tableta sola: mantiene «Mantén para salir» */
async function salirDeLaCamara(p) {
  await p.waitForSelector('#lqr:not([hidden])', { timeout: 12000 });
  for (let i = 0; i < 3 && await p.isVisible('#lqr'); i++) {                       // (si la máquina va lenta y no alcanzó, otra vez)
    const c = await p.locator('#lqr [data-a=salir]').boundingBox();
    await p.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
    await p.mouse.down(); await espera(3400); await p.mouse.up();
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 2000 }).catch(() => {});
  }
}

(async () => {
  const b = await chromium.launch();
  try {
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
    const idc = (await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'Samsung A15 negro', vigencia: EN190 })).id;
    ok(!!idc, 'CDU: una persona con un permiso de celular (lo dio Administración)');
    const idc2 = (await post(CDU, 'PERMISO_AGREGAR', 'tok-planta', { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'Laptop HP ProBook', vigencia: EN70 })).id;
    const tarjeta = id => '#per-permisos .pmc:has([data-pm="' + id + '"])';         // ese permiso en «Buscar persona»

    // ══ El guardia, en «Buscar persona»: cambiar la vigencia ══
    const c = await caseta(b, ses('punto1', 'ACCESOS'), true);
    await buscar(c, '00287');
    ok(await c.isVisible('#per-permisos [data-pm-vig="' + idc + '"]') && await c.isVisible('#per-permisos [data-pm-quitar="' + idc2 + '"]'),
       'CDU, el guardia en «Buscar persona»: «📅 Cambiar vigencia» y «Quitar permiso» en cada permiso (los dieron Administración y la planta)');
    ok(/Consultado en la base de datos/.test(await txt(c, '#per-sub')), 'CDU: …con lo que dijo el servidor (consulta en línea)');
    // «Cancelar» no cambia nada
    await c.click('#per-permisos [data-pm-vig="' + idc + '"]');
    ok(await c.inputValue('#per-permisos .pm-acc input[type=date]') === EN190, 'CDU: «📅 Cambiar vigencia» abre con la fecha de ahora, para cambiarla');
    await c.fill('#per-permisos .pm-acc input[type=date]', EN40);
    await c.click('#per-permisos [data-pm-vig-no="' + idc + '"]');
    ok(await c.isVisible('#per-permisos [data-pm-vig="' + idc + '"]') && await c.isVisible('#per-permisos [data-pm-quitar="' + idc + '"]') && !(await c.$('#per-permisos .pm-acc input')),
       'CDU: «Cancelar» (con otra fecha ya escrita) regresa los botones');
    await espera(600);
    ok(c.__vigencias === 0 && vigencia(idc) === EN190 && cambios(idc) === 0, 'CDU: …y no cambia nada: ni se le pidió al servidor');
    // Otra fecha
    await c.click('#per-permisos [data-pm-vig="' + idc + '"]');
    await c.fill('#per-permisos .pm-acc input[type=date]', EN40);
    await c.click('#per-permisos [data-pm-vig-ok]');
    ok(await hasta(async () => { const t = await txt(c, '#per-permisos'); return t.includes('Vigente hasta el ' + dmy(EN40)) && t.includes('antes: hasta el ' + dmy(EN190)); }),
       'CDU: el guardia cambia la vigencia del celular y se ve al momento, con quién (antes: ' + dmy(EN190) + ')');
    const quien = ((await txt(c, tarjeta(idc))).match(/Vigencia cambiada[^)]*\)/) || [''])[0];
    ok(/^Vigencia cambiada (hoy|ayer) a las \d\d:\d\d · CASETA PUNTO 1 \(antes: hasta el \d\d\/\d\d\/\d{4}\)$/.test(quien), 'CDU: …quién la cambió y a qué hora: «' + quien + '»');
    ok(vigencia(idc) === EN40, 'CDU: …en el servidor');
    ok(await c.isVisible('#per-permisos [data-pm-vig="' + idc + '"]') && await c.isVisible('#per-permisos [data-pm-quitar="' + idc + '"]'), 'CDU: …y los botones regresan');
    const anchoC = await c.evaluate(() => document.documentElement.scrollWidth);
    ok(anchoC <= 390, 'CDU: en el teléfono (390 px) nada se sale de lado (' + anchoC + ' px)');
    await c.screenshot({ path: D + 'permisos_editar_cdu.png' });
    // «Sin fecha»: el permiso ya no vence
    await c.click('#per-permisos [data-pm-vig="' + idc2 + '"]');
    await c.click('#per-permisos [data-pm-vig-sin="' + idc2 + '"]');
    ok(await hasta(async () => { const t = await txt(c, tarjeta(idc2)).catch(() => ''); return !/Vigente hasta/.test(t) && t.includes('antes: hasta el ' + dmy(EN70)); }),
       'CDU: «Sin fecha» desde la caseta: la computadora ya no vence');
    ok(vigencia(idc2) === '-' && vigencia(idc) === EN40, 'CDU: …en el servidor (el celular sigue con su fecha)');
    // Una fecha que ya pasó: vencido, en rojo
    await c.click('#per-permisos [data-pm-vig="' + idc2 + '"]');
    ok(await c.inputValue('#per-permisos .pm-acc input[type=date]') === '' && /si pones una fecha que ya pasó, el permiso queda vencido/.test(await txt(c, '#per-permisos .pm-acc')),
       'CDU: el que no tiene fecha abre vacío y dice qué pasa con una fecha que ya pasó');
    await c.fill('#per-permisos .pm-acc input[type=date]', HACE20);
    await c.screenshot({ path: D + 'permisos_editar_cdu_vigencia.png' });
    await c.click('#per-permisos [data-pm-vig-ok]');
    ok(await hasta(async () => { const t = await txt(c, tarjeta(idc2)).catch(() => ''); return t.includes('VENCIÓ el ' + dmy(HACE20)) && /antes: sin fecha/.test(t) && !!(await c.$('#per-permisos .pmc.venc')); }),
       'CDU: una fecha que ya pasó: la computadora queda vencida, en rojo («VENCIÓ el ' + dmy(HACE20) + '»)');
    ok(vigencia(idc2) === HACE20, 'CDU: …en el servidor');
    await c.click('#per-cerrar');
    // ══ «Última credencial leída»: los iconos grandes y el botón que lleva a «Buscar persona» ══
    await c.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await c.click('.cap.ent'); await c.waitForSelector('#lqr:not([hidden])');
    await c.evaluate(u => window.__qr(u), svgQR('AVBA-0287'));
    await c.waitForSelector('#hecho:not([hidden])', { timeout: 10000 });
    const iconos = await c.evaluate(() => [].map.call(document.querySelectorAll('#hecho .pmv'), x => x.dataset.permiso + (x.classList.contains('venc') ? ' ' + x.querySelector('em').textContent : '')).join(', '));
    ok(iconos === 'CELULAR, COMPUTADORA VENCIDO', 'CDU: al leer su credencial ya sale con lo que se cambió: ' + iconos);
    await c.evaluate(() => window.__qr(null));
    await c.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await c.waitForSelector('#hecho', { state: 'hidden', timeout: 8000 }).catch(() => {});
    ok(await c.isVisible('#tarjeta-ultima .pmv') && await c.isVisible('#tarjeta-ultima .pmv-editar') && !(await c.$('#tarjeta-ultima [data-pm-quitar]')),
       'CDU, «Última credencial leída»: los iconos grandes y «📅 Cambiar vigencia o quitar ›»');
    await (await c.$('#tarjeta-ultima')).screenshot({ path: D + 'permisos_editar_cdu_ultima.png' });
    await c.click('#tarjeta-ultima .pmv-editar');
    await c.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
    await c.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(await c.isVisible('#per-permisos [data-pm-quitar="' + idc2 + '"]'), '…que abre «Buscar persona» con los botones');
    c.__dialogo = '';
    await c.click('#per-permisos [data-pm-quitar="' + idc2 + '"]');
    ok(/¿Quitar el permiso de computadora o tablet \(«Laptop HP ProBook»\) de RAMIRO ESTEBAN VILLARREAL DUARTE\?/.test(c.__dialogo || ''), 'CDU: pregunta antes: «' + (c.__dialogo || '').split('\n')[0] + '»');
    ok(await hasta(() => sql('ca_prueba_cdu', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${idc2}`) === '0|CASETA PUNTO 1'), 'CDU: el guardia quita la computadora (la dio la planta)');
    ok(await hasta(async () => !(await c.$('#per-permisos [data-pm-quitar="' + idc2 + '"]')) && !!(await c.$('#per-permisos [data-pm-quitar="' + idc + '"]'))), '…y deja de verse al momento (el celular sigue)');
    await c.click('#per-cerrar');
    ok(await hasta(async () => (await c.$$('#tarjeta-ultima .pmv')).length === 1 && !!(await c.$('#tarjeta-ultima [data-permiso=CELULAR]'))), 'CDU: …también en «Última credencial leída»: queda el celular');
    await buscar(c, '00287');
    ok((await c.$$('#per-permisos .pmc')).length === 1 && await c.isVisible('#per-permisos [data-pm-quitar="' + idc + '"]'), 'CDU: …y al volver a buscarla (lo del servidor), sólo el celular');
    await c.close();
    // Otra tableta (otro guardia): su copia, sin ese permiso y con la vigencia nueva del otro
    const o = await caseta(b, ses('punto3', 'ACCESOS'), false);
    ok(await hasta(() => o.evaluate(([v, id]) => { try { const l = JSON.parse(localStorage.getItem('ca_padron') || 'null').permisos['287']; return l.length === 1 && l[0].id === id && l[0].vigencia === v; } catch (e) { return false; } }, [EN40, idc])),
       'CDU: otra tableta baja la copia sin la computadora y con la vigencia nueva del celular');
    await o.close();
    // La tableta sola (el guardia la dejó en «Siempre ENTRADA»): «Buscar persona» enseña el permiso, sin los botones
    const f = await caseta(b, ses('punto2', 'ACCESOS'), true, 'E');
    await salirDeLaCamara(f);
    ok(/Siempre ENTRADA/.test(await txt(f, '#fijo-modo')), 'CDU: una tableta en «Siempre ENTRADA» (al salir de la cámara): «' + await txt(f, '#fijo-modo') + '»');
    await buscar(f, '00287');
    ok((await f.$$('#per-permisos .pmc')).length === 1 && !(await f.$('[data-pm-vig]')) && !(await f.$('[data-pm-quitar]')) && await f.isHidden('#per-permiso'),
       'CDU: …en «Buscar persona» enseña el permiso, sin «📅 Cambiar vigencia», «Quitar permiso» ni «+ Agregar permiso» (cualquiera que pase podría tocarla)');
    await f.close();
    // ══ El administrador de la planta, en la caseta: también ══
    const pl = await caseta(b, ses('planta', 'PLANTA'), false);
    await buscar(pl, '00287');
    ok(await pl.isVisible('#per-permisos [data-pm-vig="' + idc + '"]') && await pl.isVisible('#per-permisos [data-pm-quitar="' + idc + '"]'), 'CDU, el administrador de la planta: los mismos botones en «Buscar persona»');
    await pl.close();
    // ══ Personal y permisos (Administración) ══
    const ac = await pagina(b, ses('admin', 'ADMIN'), 'personal.html?id=287', false);
    await ac.waitForSelector('#sec-permisos:not([hidden]) .permiso', { timeout: 10000 });
    ok(await ac.isVisible('[data-vig="' + idc + '"]') && await ac.isVisible('[data-quitar="' + idc + '"]'), 'CDU, Personal y permisos: «📅 Cambiar vigencia» y «Quitar»');
    ok(/Vigente hasta el/.test(await txt(ac, '#permisos')) && (await txt(ac, '#permisos')).includes('por CASETA PUNTO 1 (antes: hasta el ' + dmy(EN190) + ')') && await ac.isVisible('#d-quitados'),
       'CDU: …dice que la cambió el guardia y tiene los permisos quitados aparte: «' + ((await txt(ac, '#permisos')).match(/Vigencia cambiada[^)]*\)/) || [''])[0] + '» · ' + await txt(ac, '#s-quitados'));
    await ac.click('[data-vig="' + idc + '"]');
    ok(await ac.inputValue('[data-vig-de="' + idc + '"] input') === EN40, 'CDU: «📅 Cambiar vigencia» abre con la fecha de ahora');
    await ac.click('[data-vig-no="' + idc + '"]');
    ok(await ac.isHidden('[data-vig-de="' + idc + '"]') && ac.__vigencias === 0, 'CDU: «Cancelar» la cierra sin cambiar nada');
    await ac.click('[data-vig="' + idc + '"]');
    await ac.fill('[data-vig-de="' + idc + '"] input', EN160);
    await ac.click('[data-vig-ok="' + idc + '"]');
    ok(await hasta(async () => { const t = await txt(ac, '#permisos'); return t.includes('Vigente hasta el ' + dmy(EN160)) && t.includes('por ADMINISTRACION (antes: hasta el ' + dmy(EN40) + ')'); }),
       'CDU: Administración cambia la fecha y dice quién la cambió: «' + ((await txt(ac, '#permisos')).match(/Vigencia cambiada[^)]*\)/) || [''])[0] + '»');
    ok(vigencia(idc) === EN160, 'CDU: …en el servidor');
    await ac.screenshot({ path: D + 'permisos_editar_cdu_personal.png', fullPage: true });
    await ac.click('[data-vig="' + idc + '"]');
    await ac.click('[data-vig-sin="' + idc + '"]');
    ok(await hasta(async () => (await txt(ac, '#sec-permisos')).includes('antes: hasta el ' + dmy(EN160))) && vigencia(idc) === '-',
       'CDU: Administración le quita la fecha («Sin fecha»)');
    await ac.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
