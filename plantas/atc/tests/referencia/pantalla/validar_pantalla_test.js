// «VALIDAR PERSONA» en la caseta de ATC (accesos.html; cuidado 40): el guardia lee la credencial de una persona, o escribe su ID o su nombre
// en «Buscar o validar persona», y la pantalla le dice si puede entrar, por qué no o qué le falta, sin registrar nada. Pedido del usuario:
// «necesito que desde perfil de guardia puedan hacer una búsqueda de personas y que les muestre qué les falta o si tienen todo. Que esta
// búsqueda y esta validación no cuente como entrada». El veredicto, con las mismas reglas de una ENTRADA:
//  · «SIN IMPEDIMENTOS PARA ENTRAR»: la base del cliente no trae requisitos de ingreso (en gris); con su IMSS vigente, en verde y hasta cuándo.
//  · «NO PUEDE ENTRAR», en rojo: ya llegó a la fecha límite de su IMSS (cuidado 54; también el personal de AVBA: aquí nadie está exento) o
//    tiene descanso programado hoy (cuidado 39).
//  · «NO ESTÁ EN LA BASE DEL PERSONAL», en amarillo.
//  · Si el Excel de la planta trae la salud y la inducción de alguien: «TIENE TODO» (verde) o «LE FALTA 1 REQUISITO» (amarillo).
// También sin señal (con la copia del equipo), en la caseta del administrador de la planta, en el equipo fijo y en una computadora sin la app.
// Nada queda registrado: ni entradas ni salidas ni el intento de entrar en las incidencias.
// La fecha límite del IMSS está EN PAUSA: aquí se enciende sólo en el laboratorio (regla_imss.js) y al final se revisa cómo se ve en pausa.
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh), y la app simulada. Hora fija: hoy a las 12:00, en la pantalla y en
// el servidor. Personas y fechas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const regla = require('./regla_imss.js');
const ATC = 'http://localhost:8796/controlaccesos/';
const D = os.tmpdir() + '/ca-atc-validar/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const HOY = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${HOY} 12:00:00`;
const dia = n => new Date(new Date(HOY + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const dmy = f => f.split('-').reverse().join('/');
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, modo = '') => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' && !modo ? 'D' : '', modo, llave_envio: llave(u) });
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(ATC + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const espera = ms => new Promise(r => setTimeout(r, ms));
const txt = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);

// La app de ATC simulada: leer() entrega lo que haya en __lecturas y anota con qué título abrió la cámara
function app() {
  window.__lecturas = []; window.__camara = []; window.__ev = {};
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, continuo: true, observaciones: true, pitido: true, version: 999 }),
    leer: o => { window.__camara.push(o.titulo + ' | ' + o.subtitulo); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
    continuo: () => Promise.resolve({ iniciado: true }), mostrar: () => Promise.resolve({ mostrado: true }), detener: () => Promise.resolve(),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); } } } };
}
/** La caseta: un teléfono con la app o, sin ella, una computadora */
async function equipo(b, s, conApp = true) {
  const ctx = await b.newContext(conApp ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' }
                                        : { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (conApp) await ctx.addInitScript(app);
  await ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': AHORA });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(`${HOY}T12:00:00-06:00`));
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  await p.goto(ATC + 'accesos.html');
  await p.waitForFunction(n => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === n; } catch (e) { return false; } }, 7, { timeout: 15000 });
  // …y, con la app, las reglas de la planta y los descansos (sirven sin señal)
  if (conApp) await p.waitForFunction(() => { try { return !!localStorage.getItem('ca_tarjeta_reglas') && JSON.parse(localStorage.getItem('ca_accesos_descansos')).l.length > 0; } catch (e) { return false; } }, null, { timeout: 15000 });
  return p;
}
/** El veredicto, cuando el servidor ya contestó (sus entradas y salidas de los últimos 30 días) o, sin señal, con la copia del equipo */
async function veredicto(p) {
  await p.waitForSelector('#v-persona:not([hidden]) #per-vered:not([hidden])', { timeout: 10000 });
  await p.waitForFunction(() => !/^Consultando/.test(document.getElementById('per-resumen').textContent || ''), null, { timeout: 10000 }).catch(() => {});
  await espera(300);
  return { color: await p.getAttribute('#per-vered', 'data-vered'), texto: await txt(p, '#per-vered'), hecho: await p.isVisible('#hecho') };
}
async function cerrar(p) { await p.click('#per-cerrar'); await p.waitForSelector('#v-persona', { state: 'hidden' }); }
/** El botón «VALIDAR PERSONA»: lee su credencial */
async function validar(p, codigo, nombre) {
  await p.evaluate(([codigo, nombre]) => window.__lecturas.push({ codigo, nombre }), [codigo, nombre]);
  await p.click('#btn-validar');
  return veredicto(p);
}
/** «Buscar o validar persona»: su ID o su nombre, escrito */
async function buscar(p, q) {
  await p.fill('#buscar-q', q);
  await p.click('#buscar-form button[type=submit]');
  return veredicto(p);
}
const nada = () => sql('SELECT (SELECT COUNT(*) FROM accesos_registros) + (SELECT COUNT(*) FROM accesos_incidencias)') === '0';

(async () => {
  regla(true);                                     // (como si ya se hubiera reactivado; en pausa, al final)
  const b = await chromium.launch();
  try {
    // ── La base del cliente: quien no trae nada, con su IMSS vigente, vencido (hoy es su fecha límite), de AVBA y vencido desde ayer ──
    const RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE', GRISELDA = 'GRISELDA PAOLA RENTERIA ACUÑA', NORMA = 'NORMA ISELA TREVIÑO GARZA', LUIS = 'LUIS OMAR CANTU BARRERA',
          TEODORO = 'TEODORO SAUCEDO IBARRA', MARTA = 'MARTA ELENA QUIROZ SALAS', LUCIA = 'LUCIA FERNANDA OCHOA MIRELES';
    for (const [codigo, nombre, empresa, limite] of [['00287', RAMIRO, 'MONTAJES DEL GOLFO'], ['00412', GRISELDA, 'MONTAJES DEL GOLFO'], ['01105', NORMA, 'ANDAMIOS DEL NORTE', HOY],
                                                     ['00690', LUIS, 'ANDAMIOS DEL NORTE', dia(40)], ['00950', TEODORO, 'AVBA INSPECTIONS', dia(-1)]]) {
      const r = await post('PADRON_GUARDAR', 'tok-admin', Object.assign({ codigo, nombre, empresa, cargo: 'SOLDADOR' }, limite ? { limite_imss: limite } : {}));
      ok(r.status === 'success', 'ATC: ' + nombre + ' en la base' + (limite ? ', con su fecha límite del IMSS (' + dmy(limite) + ')' : ''));
    }
    const rd = await post('DESCANSO_AGREGAR', 'tok-admin', { ids: '412', desde: HOY, motivo: 'Acordado con su empresa' });
    ok(rd.status === 'success', 'ATC: Administración le programa a 00412 un descanso hoy: ' + rd.message);
    const rp = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '00690', tipos: 'RADIO', detalle: 'Radio de prueba', vigencia: dia(-3) });
    ok(rp.status === 'success', 'ATC: 00690 tiene un permiso de radio que ya venció');
    // Un Excel que sí trae la salud y la inducción (de dos personas)
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([['00555', MARTA, 'MONTAJES DEL GOLFO', dia(-20), dia(-20), dia(-20), 'APROBADO', dia(160)],
                                                       ['00600', LUCIA, 'MONTAJES DEL GOLFO', dia(-20), 'VENCIDO', dia(-20), 'APROBADO', dia(160)]]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" <<'EOF'
import sys, re, json, datetime, openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['ID', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO MEDICO', 'ANTIDOPING', 'FECHA INDUCCION', 'CALIFICACION INDUCCION', 'VIGENCIA DE INDUCCION'])
for r in json.load(open(sys.argv[2])): ws.append([datetime.datetime.strptime(x, '%Y-%m-%d') if re.match(r'^\\d{4}-\\d\\d-\\d\\d$', x) else x for x in r])
wb.save(sys.argv[1])
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'salud_e_induccion.xlsx');
    const carga = await (await fetch(ATC + 'api/index.php', { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success' && sql('SELECT COUNT(*) FROM personal') === '7', 'ATC: un Excel con la salud y la inducción de otras dos personas: ' + carga.message);

    // ── El guardia, con la app ──
    const a = await equipo(b, ses('punto1', 'ACCESOS'));
    ok(await a.isVisible('#btn-validar') && /VALIDAR PERSONA/.test(await txt(a, '#btn-validar')) && /No registra entrada ni salida/.test(await txt(a, '#btn-validar')) &&
       await visible(a, '.cap.ent') && await visible(a, '.cap.sal'), 'ATC: el guardia también tiene «VALIDAR PERSONA» («No registra entrada ni salida»), junto a ENTRADA y SALIDA');
    ok(/Buscar o validar persona/.test(await txt(a, '#tarjeta-buscar')) && /Sólo consulta: no registra entrada ni salida/.test(await txt(a, '#tarjeta-buscar')),
       '«Buscar o validar persona» dice que sólo consulta');
    await a.screenshot({ path: D + 'botones.png' });

    // 1) Nada se lo impide: la base no trae sus requisitos
    let v = await validar(a, '00287', RAMIRO);
    ok(v.color === 'gris' && /SIN IMPEDIMENTOS PARA ENTRAR/.test(v.texto) && /no trae sus requisitos de ingreso/.test(v.texto) && !v.hecho,
       'ATC, 00287 (la base no trae requisitos): «✔ SIN IMPEDIMENTOS PARA ENTRAR», sin registrar');
    const camara = await a.evaluate(() => window.__camara[0]);
    ok(/^VALIDAR PERSONA · NO REGISTRA \| .*No se registra entrada ni salida/.test(camara), 'la cámara se abre con «' + camara + '»');
    ok(/Sólo consulta: no se registró ninguna entrada ni salida/.test(v.texto), '…y abajo, «Sólo consulta: no se registró ninguna entrada ni salida»');
    await a.screenshot({ path: D + 'gris.png' });
    await cerrar(a);

    // 2) La fecha límite del IMSS: vigente, en verde; ese día y los que siguen, en rojo (también al personal de AVBA)
    v = await validar(a, '00690', LUIS);
    ok(v.color === 'verde' && /SIN IMPEDIMENTOS PARA ENTRAR/.test(v.texto) && v.texto.includes('IMSS vigente: puede entrar hasta el ' + dmy(dia(39))) && !/TIENE TODO/.test(v.texto),
       'ATC, 00690: verde, «IMSS vigente: puede entrar hasta el ' + dmy(dia(39)) + '» (sin decir que tiene todo: lo demás no viene en la base)');
    ok(/También ?⚠ ?Tiene un permiso vencido/.test(v.texto), '…y «También: Tiene un permiso vencido»');
    await cerrar(a);
    v = await validar(a, '01105', NORMA);
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /la caseta le niega el acceso/.test(v.texto) && v.texto.includes('IMSS VENCIDO: no puede entrar desde el ' + dmy(HOY)) && !v.hecho,
       'ATC, 01105 (hoy es su fecha límite): rojo «NO PUEDE ENTRAR · IMSS VENCIDO: no puede entrar desde el ' + dmy(HOY) + '»');
    await a.screenshot({ path: D + 'rojo.png' });
    await cerrar(a);
    v = await validar(a, '00950', TEODORO);
    ok(v.color === 'rojo' && v.texto.includes('IMSS VENCIDO: no puede entrar desde el ' + dmy(dia(-1))) && !/PERSONAL DE AVBA/.test(v.texto), 'ATC, 00950 (de AVBA, vencido desde ayer): rojo también: aquí nadie está exento');
    await cerrar(a);

    // 3) El descanso programado de hoy
    v = await validar(a, '00412', GRISELDA);
    ok(v.color === 'rojo' && /NO PUEDE ENTRAR/.test(v.texto) && /DESCANSO PROGRAMADO hoy: «Acordado con su empresa»/.test(v.texto), 'ATC, 00412: rojo «NO PUEDE ENTRAR · Tiene DESCANSO PROGRAMADO hoy» y su motivo');
    ok(/PERSONA NO PUEDE INGRESAR PORQUE TIENE DESCANSO PROGRAMADO/.test(await txt(a, '#per-desc')) && /de las 00:00 a las 23:59/.test(await txt(a, '#per-desc')), '…y debajo, la leyenda de la caseta: ese día completo');
    await cerrar(a);

    // 4) Con la salud y la inducción en la base: tiene todo o qué le falta
    v = await validar(a, '00555', MARTA);
    ok(v.color === 'verde' && /TIENE TODO · PUEDE ENTRAR/.test(v.texto) && /Sus requisitos de ingreso están al día/.test(v.texto), 'ATC, 00555 (la base trae su salud y su inducción): verde «✔ TIENE TODO · PUEDE ENTRAR»');
    await cerrar(a);
    v = await validar(a, '00600', LUCIA);
    ok(v.color === 'amarillo' && /LE FALTA 1 REQUISITO/.test(v.texto) && /ANTIDOPING VENCIDO/.test(v.texto) && /Puede entrar, pero la caseta lo enseña en amarillo/.test(v.texto),
       'ATC, 00600: amarillo «⚠ LE FALTA 1 REQUISITO» con el antidoping vencido');
    await a.screenshot({ path: D + 'amarillo.png' });
    ok(await a.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && [...document.querySelectorAll('.ventana')].every(x => x.scrollWidth <= x.clientWidth + 1)),
       'en un teléfono de 390 px nada se sale de lado');
    await cerrar(a);

    // 5) Escrito en «Buscar o validar persona»: un ID que no está en la base y un nombre
    v = await buscar(a, '777');
    ok(v.color === 'amarillo' && /NO ESTÁ EN LA BASE DEL PERSONAL/.test(v.texto) && /No se puede revisar qué le falta/.test(v.texto), 'el 777, escrito: amarillo «⚠ NO ESTÁ EN LA BASE DEL PERSONAL»');
    await cerrar(a);
    v = await buscar(a, 'treviño');
    ok(v.color === 'rojo' && (await txt(a, '#per-nombre')) === NORMA && /IMSS VENCIDO/.test(v.texto), 'por su nombre («treviño»): NORMA, con el mismo veredicto en rojo');
    await cerrar(a);

    // 6) Sin señal: con la copia del equipo
    await a.context().setOffline(true);
    v = await buscar(a, '1105');
    ok(v.color === 'rojo' && /IMSS VENCIDO/.test(v.texto) && /Sin señal: es lo que sabe este equipo/.test(await txt(a, '#per-resumen')), 'sin señal, NORMA con la copia del equipo: sigue en rojo por su IMSS');
    await cerrar(a);
    v = await buscar(a, '412');
    ok(v.color === 'rojo' && /DESCANSO PROGRAMADO hoy/.test(v.texto), '…y GRISELDA por su descanso de hoy');
    await cerrar(a);
    await a.context().setOffline(false);
    await espera(2000);
    ok(sql('SELECT COUNT(*) FROM accesos_registros') === '0' && sql('SELECT COUNT(*) FROM accesos_incidencias') === '0', 'ATC: ninguna entrada, salida ni intento anotado');
    await a.context().close();

    // ── El administrador de la planta (aquí también registra entradas): lo mismo ──
    const pl = await equipo(b, ses('planta', 'PLANTA'));
    ok(await visible(pl, '.cap.ent') && await pl.isVisible('#btn-validar'), 'el administrador de la planta: con ENTRADA y con «VALIDAR PERSONA»');
    v = await validar(pl, '01105', NORMA);
    ok(v.color === 'rojo' && /IMSS VENCIDO/.test(v.texto) && !v.hecho && nada(), '…el mismo veredicto, sin registrar nada');
    await pl.context().close();

    // ── El equipo fijo («Siempre ENTRADA»: lee solo) no tiene el botón: ahí se escribe en «Buscar o validar persona» ──
    const f = await equipo(b, ses('fijo.entrada', 'ACCESOS', 'E'));
    v = await buscar(f, '1105');
    ok(!(await visible(f, '#btn-validar')) && v.color === 'rojo' && /IMSS VENCIDO/.test(v.texto) && nada(), 'el equipo fijo no tiene el botón (sólo lee); escribiendo el ID dice lo mismo');
    await f.context().close();

    // ── Una computadora, sin la app: el botón lleva a escribir su ID o su nombre ──
    const c = await equipo(b, ses('admin', 'ADMIN'), false);
    await c.click('#btn-validar');
    ok(/Escribe su ID o su nombre y toca «Buscar»/.test(await txt(c, '#toast')) && await c.evaluate(() => document.activeElement.id) === 'buscar-q', 'sin la app, «VALIDAR PERSONA» pide escribir su ID o su nombre');
    v = await buscar(c, '690');
    ok(v.color === 'verde' && /IMSS vigente/.test(v.texto) && /Sólo consulta/.test(v.texto), '…y da el veredicto con lo que contesta el servidor');
    await cerrar(c);
    await c.context().close();
    await espera(1000);
    ok(nada(), 'ninguna de las consultas dejó una entrada, una salida ni un intento anotado');

    // ── EN PAUSA (como está hoy en ATC): su fecha límite no cuenta ni se enseña, aunque esté guardada ──
    regla(false);
    const z = await equipo(b, ses('punto1', 'ACCESOS'));
    for (const [codigo, nombre] of [['01105', NORMA], ['00950', TEODORO], ['00690', LUIS]]) {
      v = await validar(z, codigo, nombre);
      ok(v.color === 'gris' && /SIN IMPEDIMENTOS PARA ENTRAR/.test(v.texto) && !/IMSS/.test(v.texto) && !v.hecho, 'EN PAUSA, ' + codigo + ': «SIN IMPEDIMENTOS PARA ENTRAR», sin mencionar el IMSS');
      await cerrar(z);
    }
    v = await validar(z, '00412', GRISELDA);
    ok(v.color === 'rojo' && /DESCANSO PROGRAMADO hoy/.test(v.texto), '…y lo demás sigue igual: el descanso programado de hoy, en rojo');
    await z.context().close();
    ok(nada(), '…tampoco se registra nada');
  } catch (e) { fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
