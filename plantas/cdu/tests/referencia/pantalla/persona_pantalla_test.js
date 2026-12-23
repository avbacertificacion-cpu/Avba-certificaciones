// «Buscar persona» en la caseta (accesos.html), para todos los perfiles (el guardia también): por su ID o por su nombre (con
// la base del equipo); la ventana dice cómo está ahora (DENTRO · lleva…, FUERA · lleva… fuera, sin salida registrada), el
// resumen de los últimos 30 días, sus entradas y salidas con el tiempo fuera entre una visita y otra; el ID de las listas
// también abre su ventana; sin señal, lo que sabe el equipo; Administración, además, «Dar salida ahora».
// Contra la API real local, con el reloj real (las horas se arman desde «ahora»). Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const API = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
// La hora de la planta (México): «AAAA-MM-DD HH:MM:SS» de hace «min» minutos
const MX = { timeZone: 'America/Mexico_City' };
const local = ms => new Date(ms).toLocaleString('sv-SE', MX);
const hace = min => local(Date.now() - min * 60000);
const ahora = local(Date.now()), H = ahora.slice(0, 10), minDia = +ahora.slice(11, 13) * 60 + +ahora.slice(14, 16);
const dia = n => new Date(new Date(H + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
// Minutos desde el último reinicio de las 05:30 (quien entró antes ya no cuenta como dentro) y el turno en curso por la hora
const desdeReinicio = minDia >= 330 ? minDia - 330 : minDia + 24 * 60 - 330;
const TURNO = minDia >= 330 && minDia < 1050 ? H + '-D' : minDia >= 1050 ? H + '-N' : dia(-1) + '-N';
let n = 0;
const reg = (tipo, cap, codigo, turno = TURNO) => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('per${n}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','punto2','CASETA PUNTO 2','${turno.slice(0, 10)}','${turno.slice(-1)}','','${codigo}','tarjeta')`);
};
async function telefono(b, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2800);
  return { ctx, p };
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
async function buscar(p, q) {
  await p.fill('#buscar-q', q); await p.click('#buscar-form button[type=submit]'); await p.waitForTimeout(1200);
  await p.waitForFunction(() => document.getElementById('v-persona').hidden || !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
}
const cerrar = async p => { await p.click('#per-cerrar'); await p.waitForTimeout(150); };

(async () => {
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Aceros del Norte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00288', nombre: 'Lucia Fernandez Soto', empresa: 'Aceros del Norte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00415', nombre: 'Juan Perez Lopez', empresa: 'Servicios Industriales' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00416', nombre: 'Luis Fernando Diaz Mora', empresa: 'Servicios Industriales' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00290', nombre: 'Ana Sofia Ruiz Paez', empresa: 'Transportes Gomez' });
  const dentroMin = Math.max(2, Math.min(130, desdeReinicio - 3));      // entró después del reinicio de las 05:30
  reg('entrada', hace(dentroMin), '00287');
  reg('entrada', `${dia(-3)} 06:00:00`, '00288', dia(-3) + '-D'); reg('salida', `${dia(-3)} 14:00:00`, '00288', dia(-3) + '-D');   // 8 h
  reg('entrada', hace(240), '00288'); reg('salida', hace(60), '00288');                                                       // 3 h; fuera desde hace 1 h (al llegar a cada paso, «1 h» o «1 h 1 min»…)
  reg('entrada', `${dia(-2)} 18:00:00`, '00415', dia(-2) + '-N');                                                             // sin salida
  reg('entrada', hace(Math.max(1, Math.min(8, desdeReinicio - 1))), '00290');                                                 // en la lista del turno
  const b = await chromium.launch();

  // ══ El guardia: por ID ══
  let { ctx, p } = await telefono(b, ses('punto1'));
  ok(await p.isVisible('#tarjeta-buscar') && /Buscar o validar persona/.test(await texto(p, '#tarjeta-buscar')), 'el guardia tiene la tarjeta «Buscar o validar persona»');
  await buscar(p, '287');
  let ahoraTxt = await texto(p, '#per-ahora');
  ok(await p.isVisible('#v-persona') && await texto(p, '#per-id') === '00287' && await texto(p, '#per-nombre') === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && /^ACEROS DEL NORTE · ✓ Consultado en la base de datos a las \d\d:\d\d$/.test(await texto(p, '#per-sub')),
     'por su ID (sin ceros): su ID, su nombre, su empresa y de dónde salieron (la base, en ese momento): ' + await texto(p, '#per-sub'));
  ok(/^DENTRO · lleva (\d+ h( \d+ min)?|\d+ min)Entró hoy a las \d\d:\d\d por Acceso/.test(ahoraTxt) && await texto(p, '#per-estado') === 'En planta', 'cómo está ahora: DENTRO, cuánto lleva y a qué hora entró → ' + ahoraTxt);
  ok(/^Últimos 30 días: 1 entrada · 0 salidas · entró 1 día\.$/.test(await texto(p, '#per-resumen')) && /sigue en planta/.test(await texto(p, '#per-movs')), 'el resumen y su entrada («sigue en planta") → ' + await texto(p, '#per-resumen'));
  ok(await p.isHidden('#per-salida') && await p.isHidden('#per-personal'), 'el guardia no tiene «Dar salida ahora» ni «Datos y permisos» (son de Administración)');
  await cerrar(p);

  // ══ Por nombre: mientras escribe salen las personas de la base; con una sola, se abre ══
  await p.fill('#buscar-q', 'fern'); await p.waitForTimeout(500);
  let res = await p.$$eval('#buscar-res button', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok(res.length === 2 && res.some(x => /00288\s*LUCIA FERNANDEZ SOTO\s*ACEROS DEL NORTE/.test(x)) && res.some(x => /00416\s*LUIS FERNANDO DIAZ MORA/.test(x)), 'escribiendo «fern» salen las dos personas de la base que lo tienen: ' + res.join(' | '));
  await p.click('#buscar-res button[data-persona="00288"]'); await p.waitForTimeout(1200);
  ahoraTxt = await texto(p, '#per-ahora');
  ok(/^FUERA · lleva 1 h( \d+ min)? fueraSalió hoy a las \d\d:\d\d/.test(ahoraTxt) && await texto(p, '#per-estado') === 'Fuera de planta', 'FUERA: cuánto lleva fuera y a qué hora salió → ' + ahoraTxt);
  ok(/^Últimos 30 días: 2 entradas · 2 salidas · 11 h dentro en 2 visitas \(5 h 30 min en promedio\) · entró 2 días\.$/.test(await texto(p, '#per-resumen')), 'resumen: entradas, salidas, el tiempo dentro y los días → ' + await texto(p, '#per-resumen'));
  const movs = await p.$$eval('#per-movs > li', l => l.map(x => x.className + ':' + x.textContent.replace(/\s+/g, ' ').trim()));
  ok(movs.length === 3 && /^mov:.*3 h dentro$/.test(movs[0]) && /^mov-fuera:fuera \d+ h/.test(movs[1]) && /^mov:.*8 h dentro$/.test(movs[2]), 'sus visitas (lo más reciente primero) y entre ellas, el tiempo que estuvo fuera: ' + movs.join(' / '));
  await cerrar(p);
  await buscar(p, 'villarreal');
  ok(await p.isVisible('#v-persona') && await texto(p, '#per-id') === '00287', 'con una sola persona de ese nombre, se abre directo');
  await cerrar(p);
  await buscar(p, 'zzzz');
  ok(/Nadie en la base se llama «zzzz»/.test(await texto(p, '#buscar-res')), 'un nombre que no está: lo dice');

  // ══ Sin salida registrada, y un ID sin lecturas ══
  await buscar(p, '00415');
  ok(/^FUERA DE PLANTA · sin salida registradaSu última lectura fue una entrada el .* a las 18:00 y no registró su salida/.test(await texto(p, '#per-ahora')), 'entró hace dos días y no registró su salida → ' + await texto(p, '#per-ahora'));
  await cerrar(p);
  await buscar(p, '99999');
  ok(await texto(p, '#per-nombre') === 'No está en la base' && /Sin entradas ni salidas en los últimos 30 días/.test(await texto(p, '#per-resumen')) && await p.isHidden('#per-ahora'), 'un ID sin lecturas y fuera de la base');
  await cerrar(p);

  // ══ El ID de la lista del turno también abre su ventana (antes sólo para Administración) ══
  const enLista = p.locator('#lista [data-persona="00290"]');
  ok(await enLista.count() >= 1, 'en la lista del turno, el ID del guardia también se puede tocar');
  if (await enLista.count()) {
    await enLista.first().click(); await p.waitForTimeout(1200);
    ok(await texto(p, '#per-id') === '00290' && /^DENTRO · lleva/.test(await texto(p, '#per-ahora')), 'y abre la ventana de esa persona');
    await cerrar(p);
  }

  // ══ Sin señal: lo que sabe el equipo (lo último de cada quien y la copia de las últimas 36 h) ══
  await ctx.setOffline(true);
  await buscar(p, '288');
  ok(/^FUERA · lleva 1 h( \d+ min)? fuera/.test(await texto(p, '#per-ahora')) && /Sin señal: es lo que sabe este equipo/.test(await texto(p, '#per-resumen'))
     && (await p.$$eval('#per-movs > li.mov', l => l.length)) === 1, 'sin señal: cómo está y su visita de hoy, con lo que tiene el equipo → ' + await texto(p, '#per-ahora') + ' | '
     + await texto(p, '#per-resumen') + ' | ' + (await p.$$eval('#per-movs > li', l => l.map(x => x.className + ':' + x.textContent.replace(/\s+/g, ' ').trim()))).join(' / '));
  await ctx.setOffline(false);
  ok(!p.errores.length, 'sin errores (guardia)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ══ Administración: lo mismo, más «Dar salida ahora» y «Datos y permisos» ══
  ({ ctx, p } = await telefono(b, ses('admin'), { escritorio: true }));
  await buscar(p, '287');
  ok(/^DENTRO · lleva/.test(await texto(p, '#per-ahora')) && await p.isVisible('#per-salida') && await p.isVisible('#per-personal'), 'Administración: también «Dar salida ahora» y «Datos y permisos»');
  await p.screenshot({ path: __dirname + '/persona_admin.png' });
  await cerrar(p);

  // ══ Administración: «Descargar PDF de entradas y salidas» de un turno (aquí, el que va corriendo) ══
  await p.selectOption('#pdf-turno', TURNO); await p.click('#btn-pdf-datos');
  await p.waitForSelector('#pdf-datos-res a, #pdf-datos-res .mal', { timeout: 20000 });
  const pdf = await texto(p, '#pdf-datos-res'), liga = await p.$eval('#pdf-datos-res', x => (x.querySelector('a') || { href: '' }).href);
  const bajado = liga ? await fetch(liga) : { status: 0 };
  ok(/^[23] personas · \d entradas · \d salidas?/.test(pdf) && /descargar\.php\?tipo=accesos_pdf&f=ACCESOS_/.test(liga) && bajado.status === 200 && Buffer.from(await bajado.arrayBuffer()).subarray(0, 4).toString() === '%PDF',
     'el PDF de las entradas y salidas del turno se genera y se abre: ' + pdf);
  ok(!p.errores.length, 'sin errores (Administración)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  await b.close();
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
