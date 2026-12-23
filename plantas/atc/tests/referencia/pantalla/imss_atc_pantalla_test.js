// ATC: la FECHA LÍMITE DEL IMSS, en las pantallas (cuidado 54). Pedido del usuario: «tenemos una columna que es fecha límite de IMSS… la columna
// P. Esa va a ser la fecha límite para ingreso, es decir, si ahí dice 20 de enero… ese día ya no se le podrá dar acceso».
//  1) «Cargar Excel»: dice de qué columna sale, cuántos ya no podrán entrar y quiénes; «Sólo actualizar la fecha límite del IMSS».
//  2) La caseta (la app de ATC simulada): la ENTRADA de quien ya llegó a su fecha, en rojo «IMSS VENCIDO», sin registrarla (el intento queda en
//     las incidencias), también sin señal; su SALIDA sí; quien vence mañana, normal; «Buscar persona» y «VALIDAR»; la lectura continua en rojo.
//  3) Personal y permisos: la lista de vencidos y cambiar la fecha en la ventana de la persona; la caseta la deja entrar.
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const path = require('path');
const crypto = require('crypto');
const regla = require('./regla_imss.js');
const ATC = 'http://localhost:8796/controlaccesos/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol, modo = '') => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' && !modo ? 'D' : '', modo, llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(200); } return false; };
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);
const sinScroll = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && [...document.querySelectorAll('.ventana')].every(v => v.scrollWidth <= v.clientWidth + 1));
const dia = (mas = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date(Date.now() + mas * 86400e3));
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const HOY = dia(0), MANANA = dia(1), LEJOS = dia(40), AYER = dia(-1);
function app() {
  window.__lecturas = []; window.__ev = {}; window.__mostrados = []; window.__continuo = [];
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, continuo: true, observaciones: true, pitido: true, version: 999 }),
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    continuo: o => { window.__continuo.push(o); return Promise.resolve({ iniciado: true }); },
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve({ mostrado: true }); },
    detener: () => Promise.resolve(), base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); } } } };
}
const dialogos = [];
async function pagina(b, raiz, s, ruta, conApp) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (conApp) await ctx.addInitScript(app);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { dialogos.push(d.message()); d.accept(); });
  await p.goto(raiz + ruta);
  return p;
}
const enEquipo = (p, k, vi) => hasta(() => p.evaluate(([k, vi]) => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); const q = x && x.personas[k] && x.personas[k][3]; return vi === null ? !!(x && x.personas[k]) && !(q && q.vi) : !!q && q.vi === vi; } catch (e) { return false; } }, [k, vi]), 12000);
const cuenta = (cod, tipo) => sql('ca_prueba', `SELECT COUNT(*) FROM accesos_registros WHERE TRIM(LEADING '0' FROM codigo) = '${cod}' AND tipo = '${tipo}'`);
const lee = (p, cod) => p.evaluate(c => window.__lecturas.push({ codigo: c, nombre: '', ms: 500 }), cod);

const RAM = ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'], GRI = ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA', 'MONTAJES DEL GOLFO', 'AYUDANTE'],
      NOR = ['01105', 'NORMA ISELA TREVIÑO GARZA', 'ANDAMIOS DEL NORTE', 'ANDAMIERO'], LUI = ['00690', 'LUIS OMAR CANTU BARRERA', 'ANDAMIOS DEL NORTE', 'ANDAMIERO'];
const excel = (n, filas) => { const f = '/tmp/ca-imss-pantalla-' + process.pid + '-' + n + '.xlsx'; execFileSync('python3', [path.join(D, '../excel_imss_atc.py'), f, JSON.stringify(filas)]); return f; };

(async () => {
  const b = await chromium.launch();
  try {
    regla(true);                                      // (en el proyecto está EN PAUSA: aquí se enciende y al final se vuelve a pausar)
    // ── 1) Cargar Excel ──
    let p = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html');
    await p.waitForSelector('#b-importar');
    ok(!(await visible(p, '#c-limite')), 'sin fechas cargadas, la tarjeta «Fecha límite del IMSS» no sale');
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', excel(1, [[...RAM, HOY], [...GRI, MANANA], [...NOR, ''], [...LUI, AYER]]));
    await p.waitForSelector('#imp-limite', { timeout: 15000 });
    let t = await txt(p, '#imp-limite');
    ok(/columna P, «ALTA DE SEGURO \(IMSS\) · FECHA VENC\.»/.test(t) && /2 personas NO podrán entrar desde hoy/.test(t), 'la revisión: «' + t.slice(0, 210) + '…»');
    ok(/3 personas con fecha/.test(t) && /1 sin fecha \(siguen entrando\)/.test(t), '…cuántas con fecha y cuántas sin fecha');
    ok(/00287.*RAMIRO/.test(await txt(p, '#imp-limite-l')) && /Fecha límite: /.test(await txt(p, '#imp-limite-l')), '…y quiénes');
    ok(await p.$eval('#imp-col-limite', s => s.options[s.selectedIndex].textContent) === 'P · ALTA DE SEGURO (IMSS) · FECHA VENC.5', 'la columna se ve (y se puede cambiar) con su letra');
    ok(await sinScroll(p), 'en un teléfono de 390 px nada se sale de lado');
    await p.evaluate(() => document.getElementById('imp-limite').scrollIntoView());
    await p.screenshot({ path: D + 'imss_carga.png' });
    dialogos.length = 0;
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent), null, { timeout: 15000 });
    ok(/⛔ 2 personas NO podrán entrar desde hoy/.test(dialogos[0] || ''), 'la confirmación lo repite: «' + (dialogos[0] || '').split('\n')[0] + '»');
    ok(/2 ya no pueden entrar \(IMSS vencido\)/.test(await txt(p, '#imp-msg')), 'y el mensaje al cargar');
    await p.close();

    // ── 2) La caseta ──
    const g = await pagina(b, ATC, ses('punto1', 'ACCESOS'), 'accesos.html', true);
    ok(await enEquipo(g, '287', HOY), 'la tableta tiene la fecha en su copia');
    await espera(800);
    await lee(g, '00287'); await g.click('.cap.ent');
    await g.waitForSelector('#hecho.vetado:not([hidden])', { timeout: 8000 });
    t = await txt(g, '#hecho');
    ok(/ACCESO NEGADO/.test(t) && /IMSS VENCIDO: NO PUEDE ENTRAR/.test(t) && t.includes('Su fecha límite es el ' + dmy(HOY)), 'el MISMO día de su fecha ya no entra: «' + t.slice(0, 190) + '…»');
    ok(await sinScroll(g), '…sin salirse de lado');
    await g.screenshot({ path: D + 'imss_caseta.png' });
    ok(await hasta(() => sql('ca_prueba', "SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='IMSS_VENCIDO' AND TRIM(LEADING '0' FROM codigo)='287'") === '1'), '…el intento queda en las incidencias');
    ok(cuenta('287', 'entrada') === '0', '…y su entrada NO se registra');
    ok(/IMSS VENCIDO/.test(await txt(g, '#tarjeta-ultima')), '«Última credencial leída» también lo dice');
    await g.click('#hecho');
    await lee(g, '00287'); await g.click('.cap.sal');
    ok(await hasta(() => cuenta('287', 'salida') === '1'), 'su SALIDA sí se registra');
    await g.click('#hecho').catch(() => {});
    for (const [c, que] of [['00412', 'vence mañana'], ['01105', 'no trae fecha']]) {
      await espera(300); await lee(g, c); await g.click('.cap.ent');
      await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
      t = await txt(g, '#hecho');
      ok(/ENTRADA REGISTRADA/.test(t) && !/IMSS|REQUISITOS/.test(t) && await hasta(() => cuenta(c.replace(/^0+/, ''), 'entrada') === '1'), 'quien ' + que + ': entrada normal, como siempre');
      await g.click('#hecho').catch(() => {});
    }
    // Buscar o validar persona
    const buscar = async q => { await g.fill('#buscar-q', q); await g.press('#buscar-q', 'Enter'); await g.waitForSelector('#v-persona:not([hidden])'); await espera(1200); };
    await buscar('287');
    ok(await g.getAttribute('#per-vered', 'data-vered') === 'rojo' && /NO PUEDE ENTRAR/.test(await txt(g, '#per-vered')) && /IMSS VENCIDO: no puede entrar desde el/.test(await txt(g, '#per-vered')), '«Validar persona»: rojo, «IMSS VENCIDO»');
    await g.evaluate(() => { document.getElementById('v-persona').hidden = true; });
    await buscar('412');
    t = await txt(g, '#per-vered');
    ok(await g.getAttribute('#per-vered', 'data-vered') === 'verde' && t.includes('IMSS vigente: puede entrar hasta el ' + dmy(HOY)) && !/TIENE TODO/.test(t), 'quien vence mañana: «' + t.slice(0, 150) + '…»');
    ok(!/Sin cursos registrados/.test(await txt(g, '#per-req')), '…sin decir de los cursos (la base de ATC no los trae)');
    await g.evaluate(() => { document.getElementById('v-persona').hidden = true; });
    await buscar('1105');
    ok(await g.getAttribute('#per-vered', 'data-vered') === 'gris', 'sin fecha: como siempre');
    await g.evaluate(() => { document.getElementById('v-persona').hidden = true; });
    // Sin señal
    await g.context().setOffline(true); await g.evaluate(() => window.dispatchEvent(new Event('offline')));
    await lee(g, '00690'); await g.click('.cap.ent');
    await g.waitForSelector('#hecho.vetado:not([hidden])', { timeout: 8000 });
    ok(/IMSS VENCIDO/.test(await txt(g, '#hecho')), 'sin señal también: en rojo, con la copia del equipo');
    await g.context().setOffline(false); await g.close();
    // La lectura continua (el panel de la app)
    const f = await pagina(b, ATC, ses('fijo.entrada', 'ACCESOS', 'E'), 'accesos.html', true);
    await enEquipo(f, '287', HOY);
    await hasta(() => f.evaluate(() => window.__continuo.length > 0), 8000);
    await f.evaluate(() => window.__emitir('lectura', { codigo: '00287', nombre: '', continuo: true, ms: 600 }));
    await hasta(() => f.evaluate(() => window.__mostrados.length > 0), 5000);
    let m = await f.evaluate(() => window.__mostrados[window.__mostrados.length - 1]);
    ok(m && m.color === 'rojo' && /ACCESO NEGADO/.test(m.titulo) && /IMSS VENCIDO: NO PUEDE ENTRAR/.test(m.lineas[0]) && cuenta('287', 'entrada') === '0', 'lectura continua: el panel en rojo «' + (m && m.lineas.join(' · ')) + '»');

    // ── 3) Personal y permisos: renovó ──
    p = await pagina(b, ATC, ses('planta', 'PLANTA'), 'personal.html');
    await p.waitForSelector('#c-limite:not([hidden])', { timeout: 10000 });
    t = await txt(p, '#limite-txt');
    ok(/2 ya no pueden entrar · 1 vence en los próximos 7 días · 3 con fecha · 1 sin fecha/.test(t), 'la tarjeta: «' + t.slice(0, 170) + '…»');
    await p.click('#limite-sum');
    ok(await p.locator('#limites .per').count() === 3 && /IMSS vencido: no entra desde el/.test(await txt(p, '#limites')), '…con la lista de personas');
    await p.screenshot({ path: D + 'imss_personal.png', fullPage: true });
    await p.locator('#limites .per', { hasText: 'RAMIRO' }).click();
    await p.waitForSelector('#p-limite-fila:not([hidden])', { timeout: 8000 });
    ok(await p.inputValue('#p-limite') === HOY && /IMSS VENCIDO/.test(await txt(p, '#p-limite-txt')), 'su ventana trae la fecha');
    await p.fill('#p-limite', LEJOS); await p.click('#p-guardar');
    ok(await hasta(() => JSON.parse(sql('ca_prueba', "SELECT datos FROM personal_requisitos WHERE clave='287'")).vi === LEJOS), 'la planta cambia su fecha');
    ok(await hasta(async () => /IMSS vigente/.test(await txt(p, '#p-limite-txt'))), '…y la ventana dice hasta cuándo');
    ok(await sinScroll(p), '…sin salirse de lado');
    await p.screenshot({ path: D + 'imss_ventana.png' });
    await p.close();
    await f.reload();
    ok(await enEquipo(f, '287', LEJOS), 'la tableta recibe la fecha nueva');
    await hasta(() => f.evaluate(() => window.__continuo.length > 0), 8000);
    await f.evaluate(() => { window.__mostrados.length = 0; window.__emitir('lectura', { codigo: '00287', nombre: '', continuo: true, ms: 600 }); });
    await hasta(() => f.evaluate(() => window.__mostrados.length > 0), 5000);
    m = await f.evaluate(() => window.__mostrados[window.__mostrados.length - 1]);
    ok(m && /ENTRADA REGISTRADA/.test(m.titulo) && m.color === 'verde' && !/IMSS/.test(m.lineas.join(' ')), 'renovado: entra en verde');
    await f.close();

    // ── «Sólo actualizar la fecha» ──
    p = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html');
    await p.waitForSelector('#c-limite:not([hidden])');
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', excel(2, [['00287', 'RAMIRO VILLARREAL DUARTE', 'OTRA EMPRESA', 'OTRO', LEJOS], [...LUI, LEJOS], ['02001', 'MARISOL DEL CARMEN PEÑA LARA', 'OTRA', '', LEJOS]]));
    await p.waitForSelector('#imp-solo-limite');
    ok(/1nuevas/.test((await txt(p, '#imp-cuenta')).replace(/ /g, '')), 'normal: 1 nueva y 1 con cambios');
    await p.check('#imp-solo-limite');
    ok(await hasta(async () => /^3?.*0 ?nuevas.*0 ?con cambios/.test(await txt(p, '#imp-cuenta'))) && await p.isChecked('#imp-solo-limite'), '«Sólo actualizar la fecha»: nadie nuevo ni con cambios');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Fecha límite del IMSS: 2 personas/.test(document.getElementById('imp-msg').textContent), null, { timeout: 15000 });
    ok(sql('ca_prueba', "SELECT CONCAT(nombre,'|',empresa) FROM personal WHERE clave='287'") === RAM[1] + '|' + RAM[2] && sql('ca_prueba', "SELECT COUNT(*) FROM personal WHERE clave='2001'") === '0', 'sólo cambió la fecha');
    await p.close();

    // ── EN PAUSA (pedido del usuario: «déjalo hasta que yo te dé la indicación… no hay que eliminarla») ──
    p = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html');
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', excel(3, [[...RAM, HOY], [...GRI, AYER], [...NOR, AYER], [...LUI, AYER]]));
    await p.waitForSelector('#imp-limite', { timeout: 15000 });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent), null, { timeout: 15000 });
    await p.close();
    const h = await pagina(b, ATC, ses('punto1', 'ACCESOS'), 'accesos.html', true);
    await enEquipo(h, '412', AYER); await espera(800);
    await lee(h, '00412'); await h.click('.cap.ent');
    await h.waitForSelector('#hecho.vetado:not([hidden])', { timeout: 8000 });
    ok(/IMSS VENCIDO/.test(await txt(h, '#hecho')), '(encendida: a quien ya se le venció, en rojo)');
    await h.click('#hecho');
    const n412 = +cuenta('412', 'entrada');
    regla(false);
    await h.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));    // (la consulta de cada minuto, sin esperarla)
    ok(await hasta(() => h.evaluate(() => { try { return JSON.parse(localStorage.getItem('ca_tarjeta_reglas')).ingreso.limiteImss === false; } catch (e) { return false; } })), 'se pausa: la tableta que ya estaba abierta lo sabe sin volver a abrirla');
    await lee(h, '00412'); await h.click('.cap.ent');
    ok(await hasta(async () => /ENTRADA REGISTRADA/.test(await txt(h, '#hecho')) && +cuenta('412', 'entrada') === n412 + 1), 'en pausa, esa misma persona entra y se registra');
    ok(!/IMSS/.test(await txt(h, '#hecho')) && !/IMSS/.test(await txt(h, '#tarjeta-ultima')), '…sin mencionar el IMSS');
    await h.click('#hecho').catch(() => {});
    await h.reload(); await h.waitForSelector('#buscar-q'); await espera(800);
    await h.fill('#buscar-q', '412'); await h.press('#buscar-q', 'Enter'); await h.waitForSelector('#v-persona:not([hidden])'); await espera(1200);
    ok(await h.getAttribute('#per-vered', 'data-vered') === 'gris' && !/IMSS/.test(await txt(h, '#per-vered') + await txt(h, '#per-req')), 'en pausa, «Validar persona»: «' + (await txt(h, '#per-vered')).slice(0, 60) + '…» (sus intentos de antes siguen en su historial)');
    await h.evaluate(() => { document.getElementById('v-persona').hidden = true; });
    const fijo = await pagina(b, ATC, ses('fijo.entrada', 'ACCESOS', 'E'), 'accesos.html', true);
    await enEquipo(fijo, '690', AYER); await hasta(() => fijo.evaluate(() => window.__continuo.length > 0), 8000);
    await fijo.evaluate(() => window.__emitir('lectura', { codigo: '00690', nombre: '', continuo: true, ms: 600 }));
    await hasta(() => fijo.evaluate(() => window.__mostrados.length > 0), 5000);
    m = await fijo.evaluate(() => window.__mostrados[window.__mostrados.length - 1]);
    ok(m && /ENTRADA REGISTRADA/.test(m.titulo) && m.color === 'verde', 'en pausa, la lectura continua: verde «' + (m && m.titulo) + '»');
    await fijo.close();
    p = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html');
    await p.waitForSelector('#b-importar'); await espera(1000);
    ok(!(await visible(p, '#c-limite')), 'en pausa, Personal y permisos no enseña la tarjeta «Fecha límite del IMSS»');
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', excel(4, [[...RAM, AYER], [...GRI, AYER], [...NOR, AYER], [...LUI, AYER]]));
    await p.waitForSelector('#imp-cuenta', { timeout: 15000 }); await espera(300);
    ok(!(await p.$('#imp-limite')) && !(await p.$('#imp-col-limite')) && !(await p.$('#imp-solo-limite')) && !/fecha límite/i.test(await txt(p, '#v-imp')), '…ni la revisión del Excel');
    dialogos.length = 0;
    if (await visible(p, '#imp-aplicar')) { await p.click('#imp-aplicar'); await espera(1500); }
    ok(!/NO podrá/.test(dialogos.join(' ')), '…ni la confirmación');
    await p.close(); await h.close();
    regla(true);
  } catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
