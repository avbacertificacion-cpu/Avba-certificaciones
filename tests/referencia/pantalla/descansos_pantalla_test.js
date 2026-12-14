// ATC: los descansos programados, en las pantallas (api/Descansos.php). Pedido del usuario: «Para ATC, en el perfil de cliente,
// necesito poder activar un check desde administrador… que ese check permita que ese cliente registre IDs para descanso… cuando el
// usuario pase su ID en el ingreso, mande la leyenda en rojo que diga persona no puede ingresar porque tiene descanso programado. Y
// ese descanso programado dura 24 horas, desde la hora 0 hasta el final del día».
//  1) Cuentas (Administración): la casilla «Puede programar descansos», sólo para el cliente (en CDU no existe).
//  2) El cliente: su menú y su tablero ofrecen «Descansos programados»; descansos.html programa (uno o varios IDs, uno o varios días)
//     y quita; sin la casilla, la página lo dice.
//  3) La caseta (la app de ATC simulada): la ENTRADA de quien descansa hoy, en rojo «PERSONA NO PUEDE INGRESAR PORQUE TIENE DESCANSO
//     PROGRAMADO», sin registrarla (el intento queda en las incidencias), también sin señal; su SALIDA sí; la de otro día, normal;
//     «Última credencial leída» y «Buscar persona» lo dicen; el equipo fijo (lectura continua) pinta el panel de la app en rojo.
// Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const get = async (raiz, accion, tok, q = {}) => (await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: { Authorization: 'Bearer ' + tok } })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, modo = '') => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' && !modo ? 'D' : '', modo, llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// El día de la planta (America/Mexico_City), como el equipo y el servidor
const dia = (mas = 0) => { const d = new Date(Date.now() + mas * 86400e3); return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(d); };
const HOY = dia(0), MANANA = dia(1), PASADO = dia(2);
const TEXTO = 'PERSONA NO PUEDE INGRESAR PORQUE TIENE DESCANSO PROGRAMADO';

// La app de ATC simulada: los botones (leer: de __lecturas) y la lectura continua (eventos; lo que la página le pide mostrar)
function app() {
  window.__lecturas = []; window.__ev = {}; window.__mostrados = []; window.__continuo = [];
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, continuo: true, observaciones: true, pitido: true, version: 999 }),
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    continuo: o => { window.__continuo.push(o); return Promise.resolve({ iniciado: true }); },
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve({ mostrado: true }); },
    detener: () => Promise.resolve(),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); } } } };
}
async function pagina(b, raiz, s, ruta, conApp) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  if (conApp) await ctx.addInitScript(app);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  await p.goto(raiz + ruta);
  return p;
}
const descansosEnEquipo = (p, clave) => p.waitForFunction(k => { try { const x = JSON.parse(localStorage.getItem('ca_accesos_descansos') || 'null'); return x && x.l.some(d => d[0] === k); } catch (e) { return false; } }, clave, { timeout: 15000 }).then(() => true, () => false);
const cuenta = (cod, tipo) => sql('ca_prueba', `SELECT COUNT(*) FROM accesos_registros WHERE TRIM(LEADING '0' FROM codigo) = '${cod}' AND tipo = '${tipo}'`);

(async () => {
  const b = await chromium.launch();
  try {
    for (const [codigo, nombre] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA']]) {
      const r = await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
      ok(r.status === 'success', 'ATC: ' + nombre + ' en la base');
    }

    // ── 1) Cuentas: la casilla, sólo para el cliente ──
    let p = await pagina(b, ATC, ses('admin', 'ADMIN'), 'cuentas.html');
    await p.waitForSelector('.cuenta[data-id]');
    const idCli = sql('ca_prueba', "SELECT id FROM usuarios WHERE usuario='cliente'");
    await p.click(`button[data-editar="${idCli}"]`);
    await p.waitForSelector('#f-cuenta:not([hidden])');
    ok(await visible(p, '#campo-descansos') && !(await p.isChecked('#c-descansos')), 'Cuentas (ATC): al editar al cliente sale «Puede programar descansos», sin marcar');
    await p.selectOption('#c-rol', 'ACCESOS');
    ok(!(await visible(p, '#campo-descansos')), '…con otro perfil (guardia) no sale');
    await p.selectOption('#c-rol', 'CLIENTE');
    await p.check('#c-descansos');
    await p.screenshot({ path: D + 'descansos_cuentas.png' });
    await p.click('#b-guardar');
    ok(await hasta(() => sql('ca_prueba', `SELECT COUNT(*) FROM cuentas_descansos WHERE usuario_id=${idCli} AND activo=1`) === '1'), 'al guardar, el cliente queda con la casilla');
    await p.waitForSelector(`.cuenta[data-id="${idCli}"] [data-descansos]`, { timeout: 5000 }).catch(() => {});
    ok(/Programa descansos/.test(await txt(p, `.cuenta[data-id="${idCli}"]`)), '…y la lista lo dice («📅 Programa descansos»)');
    await p.close();

    // ── 2) El cliente: su menú, su tablero y descansos.html ──
    p = await pagina(b, ATC, ses('cliente', 'CLIENTE'), 'index.html');
    ok(await hasta(() => visible(p, '#m-descansos'), 6000), 'el menú del cliente ofrece «Descansos programados»');
    await p.close();
    p = await pagina(b, ATC, ses('cliente', 'CLIENTE'), 'tablero.html');
    ok(await hasta(() => visible(p, '#ir-descansos'), 8000), '…y su tablero también («📅 Descansos programados»)');
    await p.click('#ir-descansos');
    await p.waitForURL(/descansos\.html/);
    await p.waitForSelector('#todo:not([hidden])', { timeout: 8000 });
    ok(await p.getAttribute('#d-desde', 'min') === HOY && await p.inputValue('#d-desde') === MANANA, 'descansos.html: el día empieza en mañana y no deja elegir uno que ya pasó');
    ok(/PERSONA NO PUEDE INGRESAR PORQUE TIENE DESCANSO PROGRAMADO/.test(await txt(p, '.regla')) && /00:00 a las 23:59/.test(await txt(p, '.regla')), '…dice la leyenda y que dura de las 00:00 a las 23:59');
    // Hoy, a Ramiro
    await p.fill('#d-ids', '287');
    await p.fill('#d-desde', HOY);
    await p.fill('#d-motivo', 'Descanso semanal');
    await p.click('#b-programar');
    await p.waitForSelector('#toast:not([hidden])');
    ok(/Descanso programado: RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(p, '#toast')), 'programa el de hoy: «' + await txt(p, '#toast') + '»');
    await p.waitForFunction(() => /RAMIRO/.test(document.getElementById('lista').textContent));
    ok(/HOY: no puede entrar/.test(await txt(p, '#lista')) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(p, '#lista')) && /Descanso semanal/.test(await txt(p, '#lista')),
       '…la lista lo enseña con «HOY: no puede entrar», su nombre y el motivo');
    // Varios días a otra persona y un ID que no está en la base
    await p.fill('#d-ids', '412, 99999');
    await p.fill('#d-desde', MANANA);
    await p.fill('#d-hasta', PASADO);
    await p.click('#b-programar');
    await p.waitForFunction(() => /99999/.test(document.getElementById('lista').textContent));
    ok(/2 personas/.test(await txt(p, '#toast')) && /99999 no está en la base/.test(await txt(p, '#toast')), 'dos IDs, dos días: «' + await txt(p, '#toast') + '»');
    ok((await p.$$('#lista .desc')).length === 5 && /No está en la base del personal/.test(await txt(p, '#lista')), '…5 descansos en la lista (el de fuera de la base lo dice)');
    ok(await sinScrollLateral(p), 'en un teléfono de 390 px nada se sale de lado');
    await p.screenshot({ path: D + 'descansos_cliente.png', fullPage: true });
    // Quitar uno (el 99999 de pasado mañana)
    const idQ = sql('ca_prueba', `SELECT id FROM accesos_descansos WHERE clave='99999' AND fecha='${PASADO}'`);
    await p.click(`button[data-quitar="${idQ}"]`);
    ok(await hasta(() => sql('ca_prueba', `SELECT IFNULL(vigente,'-') FROM accesos_descansos WHERE id=${idQ}`) === '-'), 'quitar uno: pregunta y deja de contar');
    await p.waitForFunction(() => document.querySelectorAll('#lista .desc').length === 4);
    ok(await visible(p, '#c-quitados'), '…y pasa a «Descansos que se quitaron»');
    await p.close();

    // ── 3) La caseta (la app de ATC, botones) ──
    const g = await pagina(b, ATC, ses('punto1', 'ACCESOS'), 'accesos.html', true);
    ok(await descansosEnEquipo(g, '287'), 'la caseta tiene los descansos en el equipo (consulta de cada minuto)');
    await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: '', ms: 500 }));
    await g.click('.cap.ent');
    await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    let hecho = await txt(g, '#hecho');
    ok(/ACCESO NEGADO/.test(hecho) && hecho.indexOf(TEXTO) >= 0 && /Descanso semanal/.test(hecho) && await g.getAttribute('#hecho', 'class') === 'hecho vetado',
       'ENTRADA de quien descansa hoy: la pantalla en rojo «' + hecho.slice(0, 140) + '…»');
    await g.screenshot({ path: D + 'descansos_caseta.png' });
    ok(await hasta(() => sql('ca_prueba', "SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='DESCANSO' AND TRIM(LEADING '0' FROM codigo)='287'") === '1'),
       '…el intento queda en las incidencias («Intentó entrar con descanso programado»)');
    ok(cuenta('287', 'entrada') === '0', '…y su entrada NO se registra');
    ok(/PERSONA NO PUEDE INGRESAR/.test(await txt(g, '#tarjeta-ultima')), '«Última credencial leída» también lo dice');
    await g.click('#hecho');
    // Su SALIDA sí se registra; la ENTRADA de quien descansa otro día, normal
    await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: '', ms: 500 }));
    await g.click('.cap.sal');
    ok(await hasta(() => cuenta('287', 'salida') === '1'), 'su SALIDA sí se registra');
    await g.click('#hecho').catch(() => {});
    await g.evaluate(() => window.__lecturas.push({ codigo: '00412', nombre: '', ms: 500 }));
    await g.click('.cap.ent');
    await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    ok(/ENTRADA REGISTRADA/.test(await txt(g, '#hecho')) && await hasta(() => cuenta('412', 'entrada') === '1'), 'la de quien descansa mañana: entrada normal');
    await g.click('#hecho').catch(() => {});
    // «Buscar persona»
    await g.fill('#buscar-q', '287'); await g.press('#buscar-q', 'Enter');
    await g.waitForSelector('#v-persona:not([hidden])');
    ok(await hasta(() => visible(g, '#per-desc')) && (await txt(g, '#per-desc')).indexOf(TEXTO) >= 0, '«Buscar persona»: su descanso de hoy, en rojo');
    await g.click('#per-cerrar').catch(() => g.evaluate(() => { document.getElementById('v-persona').hidden = true; }));
    await g.fill('#buscar-q', '412'); await g.press('#buscar-q', 'Enter');
    await g.waitForSelector('#v-persona:not([hidden])');
    ok(await hasta(() => visible(g, '#per-desc')) && /Descansos programados/.test(await txt(g, '#per-desc')) && (await txt(g, '#per-desc')).indexOf(TEXTO) < 0,
       '…de quien descansa mañana: «Descansos programados: …» (sin el rojo de hoy)');
    await g.evaluate(() => { document.getElementById('v-persona').hidden = true; });
    // Sin señal: con lo que tiene el equipo
    await g.context().setOffline(true);
    await g.evaluate(() => window.dispatchEvent(new Event('offline')));
    await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: '', ms: 500 }));
    await g.click('.cap.ent');
    await g.waitForSelector('#hecho.vetado:not([hidden])', { timeout: 8000 });
    ok((await txt(g, '#hecho')).indexOf(TEXTO) >= 0, 'sin señal también: en rojo, con la copia del equipo');
    await g.context().setOffline(false);
    await g.close();

    // ── 4) El equipo fijo (lectura continua): el panel de la app en rojo ──
    const f = await pagina(b, ATC, ses('fijo.entrada', 'ACCESOS', 'E'), 'accesos.html', true);
    ok(await descansosEnEquipo(f, '287'), 'el equipo fijo de ENTRADA también tiene los descansos');
    await hasta(() => f.evaluate(() => window.__continuo.length > 0), 8000);
    const antes = cuenta('287', 'entrada');
    await f.evaluate(() => window.__emitir('lectura', { codigo: '00287', nombre: '', continuo: true, ms: 600 }));
    await hasta(() => f.evaluate(() => window.__mostrados.length > 0), 5000);
    const m = await f.evaluate(() => window.__mostrados[window.__mostrados.length - 1]);
    ok(m && m.color === 'rojo' && /ACCESO NEGADO/.test(m.titulo) && (m.lineas || []).join(' ').indexOf(TEXTO) >= 0, 'lectura continua: el panel en rojo «' + (m && (m.lineas || [])[0]) + '»');
    await espera(1500);
    ok(cuenta('287', 'entrada') === antes, '…y no registra su entrada');
    await f.close();

    // ── 5) Sin la casilla y en CDU ──
    await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: +idCli, descansos: 0 });
    p = await pagina(b, ATC, ses('cliente', 'CLIENTE'), 'descansos.html');
    await p.waitForSelector('#sin-permiso:not([hidden])', { timeout: 8000 });
    ok(/pídeselo a Administración AVBA/.test(await txt(p, '#sin-permiso')), 'sin la casilla, descansos.html lo dice');
    await p.goto(ATC + 'index.html');
    await espera(1500);
    ok(!(await visible(p, '#m-descansos')), '…y su menú ya no lo ofrece');
    await p.close();
    p = await pagina(b, CDU, ses('admin', 'ADMIN'), 'cuentas.html');
    await p.waitForSelector('.cuenta[data-id]');
    const idCliCdu = sql('ca_prueba_cdu', "SELECT id FROM usuarios WHERE usuario='cliente'");
    await p.click(`button[data-editar="${idCliCdu}"]`);
    await p.waitForSelector('#f-cuenta:not([hidden])');
    ok(!(await visible(p, '#campo-descansos')), 'CDU: Cuentas no ofrece la casilla');
    await p.close();
    p = await pagina(b, CDU, ses('admin', 'ADMIN'), 'index.html');
    await espera(1500);
    ok(!(await visible(p, '#m-descansos')), 'CDU: el menú de Administración no ofrece «Descansos programados»');
    await p.close();
  } catch (e) {
    fallas++;
    console.log('FALLA ' + (e && e.stack || e));
  }
  await b.close();
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
