// Incidencias de un turno anterior y a varias personas a la vez (accesos.html, ventana de INCIDENCIA): Administración y la
// planta dicen «¿Cuándo pasó?» (fecha y hora) y la incidencia cuenta en el turno de esa hora (p. ej. lo de ayer que se anota
// hoy); cualquiera escribe varios IDs y se registra una incidencia a cada persona. Contra la API real local, con personas
// inventadas; el reloj del navegador a las 10:00 de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1), VIEJO = dia(-40);
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : u === 'planta' ? 'PLANTA' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), turno: u.startsWith('punto') ? 'D' : '' });

async function equipo(b, sesion, conLector, movil) {
  const ctx = await b.newContext(movil
    ? { timezoneId: 'America/Mexico_City', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { timezoneId: 'America/Mexico_City', viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(([s, conLector]) => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    if (conLector) window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
      leer: () => new Promise(r => setTimeout(() => r({ cancelado: true }), 150)), abrir: () => Promise.resolve({})
    } } };
  }, [sesion, conLector]);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.clock.setFixedTime(new Date(hoy + 'T10:00:00-06:00'));
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2000);
  return { ctx, p };
}
const fecha = async (p, f, h) => { await p.fill('#inc-fecha', f); await p.dispatchEvent('#inc-fecha', 'change'); await p.fill('#inc-hora', h); await p.dispatchEvent('#inc-hora', 'change'); };

(async () => {
  for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['00412', 'LUCIA MENDEZ RIOS', 'AVBA INSPECTIONS'],
       ['01105', 'PEDRO VEGA CRUZ', 'GRUAS DEL NORTE']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  const b = await chromium.launch();

  // ══ Administración en la computadora: lo de ayer en la noche, a tres personas ══
  const A = await equipo(b, ses('admin'), false, false);
  await A.p.click('.cap.inc'); await A.p.waitForTimeout(600);
  ok(await A.p.isVisible('#v-inc') && await A.p.isVisible('#inc-cuando'), 'Administración: la ventana se abre directo, con «¿Cuándo pasó?»');
  ok(await A.p.inputValue('#inc-fecha') === hoy && await A.p.inputValue('#inc-hora') === '10:00' && /Cuenta en el turno de día: .*\(el turno en curso\)/.test(await A.p.textContent('#inc-turno')),
     'por omisión, ahora: cuenta en el turno de día en curso');
  await fecha(A.p, AYER, '22:15');
  ok(/Cuenta en el turno de noche: .*17:30 a .*05:30$/.test(await A.p.textContent('#inc-turno')) && /22:15/.test(await A.p.textContent('#inc-tit')),
     'ayer a las 22:15: cuenta en el turno de noche de ayer: ' + await A.p.textContent('#inc-turno'));
  await A.p.fill('#inc-id', '287, 412 1105'); await A.p.dispatchEvent('#inc-id', 'input');
  const lista = await A.p.textContent('#inc-ids');
  ok(await A.p.isVisible('#inc-ids') && /3 personas/.test(lista) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(lista) && /LUCIA MENDEZ RIOS/.test(lista) && /PEDRO VEGA CRUZ/.test(lista)
     && await A.p.isHidden('#inc-campo-nombre'), 'con tres IDs: dice quién es cada uno (de la base) y ya no pide el nombre');
  await A.p.click('#inc-tipos [data-v="CONDUCTA"]'); await A.p.fill('#inc-detalle', 'Riña en el comedor');
  await A.p.click('#inc-guardar'); await A.p.waitForTimeout(3500);
  const filas = sql("SELECT CONCAT(codigo,'|',nombre,'|',capturado,'|',turno_fecha,'|',turno,'|',usuario,'|',detalle) FROM accesos_incidencias WHERE tipo='CONDUCTA' ORDER BY codigo").split('\n');
  ok(filas.length === 3 && filas.every(f => f.endsWith(`|${AYER} 22:15:00|${AYER}|N|admin|Riña en el comedor`)) && /^1105\|PEDRO VEGA CRUZ/.test(filas[0]) && /^287\|RAMIRO/.test(filas[1]) && /^412\|LUCIA/.test(filas[2]),
     'una incidencia a cada uno, a las 22:15 de ayer y en el turno de noche de ayer: ' + filas.join(' / '));
  ok(/Turno de noche/.test(await A.p.textContent('#t-nombre')), 'la pantalla abre ese turno para verlas');
  const inc = await A.p.$$eval('#lista-inc li', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(inc.length === 3 && inc.every(t => /MALA CONDUCTA/.test(t) && /22:15/.test(t) && /Anotada en el sistema el/.test(t)),
     'en «Incidencias» de ese turno, cada una dice que se anotó después: ' + inc[0]);

  // ── En un turno anterior: sólo INCIDENCIA sigue activo y propone la hora de inicio de ese turno ──
  ok(await A.p.isDisabled('.cap.ent') && await A.p.isEnabled('.cap.inc') && await A.p.isVisible('#aviso-dia-inc'), 'viendo el turno de ayer: ENTRADA desactivada, INCIDENCIA activa');
  await A.p.click('.cap.inc'); await A.p.waitForTimeout(600);
  ok(await A.p.inputValue('#inc-fecha') === AYER && await A.p.inputValue('#inc-hora') === '17:30', 'propone el inicio de ese turno (ayer 17:30)');
  await A.p.click('#inc-cancelar'); await A.p.waitForTimeout(300);
  // ── Una sola persona, ayer en la mañana (desde el turno en curso) ──
  await A.p.click('#btn-curso'); await A.p.waitForTimeout(1200);
  ok(await A.p.isEnabled('.cap.ent'), 'de regreso en el turno en curso, todo activo otra vez');
  await A.p.click('.cap.inc'); await A.p.waitForTimeout(600);
  await fecha(A.p, AYER, '07:10');
  await A.p.fill('#inc-id', '412'); await A.p.dispatchEvent('#inc-id', 'input');
  ok(await A.p.inputValue('#inc-nombre') === 'LUCIA MENDEZ RIOS' && await A.p.isHidden('#inc-ids'), 'con un solo ID, el nombre sale de la base como siempre');
  await A.p.click('#inc-tipos [data-v="ALCOHOLIMETRO"]');
  await A.p.click('#inc-guardar'); await A.p.waitForTimeout(3000);
  ok(sql("SELECT CONCAT(capturado,'|',turno_fecha,'|',turno) FROM accesos_incidencias WHERE tipo='ALCOHOLIMETRO'") === `${AYER} 07:10:00|${AYER}|D`, 'ayer a las 07:10: en el turno de día de ayer');

  // ── Lo que no se puede: una hora que no ha llegado o una fecha de hace más de 31 días ──
  await A.p.click('.cap.inc'); await A.p.waitForTimeout(600);
  await fecha(A.p, hoy, '23:00');
  ok(/todavía no llega/.test(await A.p.textContent('#inc-turno')), 'hoy a las 23:00 (son las 10:00): «Esa hora todavía no llega»');
  await A.p.fill('#inc-id', '287'); await A.p.dispatchEvent('#inc-id', 'input'); await A.p.click('#inc-tipos [data-v="PERSONA"]');
  await A.p.click('#inc-guardar'); await A.p.waitForTimeout(800);
  ok(await A.p.isVisible('#inc-err') && /todavía no llega/.test(await A.p.textContent('#inc-err')) && sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='PERSONA'") === '0', 'y no se guarda');
  await fecha(A.p, VIEJO, '10:00');
  await A.p.click('#inc-guardar'); await A.p.waitForTimeout(800);
  ok(/últimos 31 días/.test(await A.p.textContent('#inc-err')) && sql("SELECT COUNT(*) FROM accesos_incidencias WHERE tipo='PERSONA'") === '0', 'hace 40 días: tampoco');
  await A.p.click('#inc-cancelar');
  ok(!A.p.errores.length, 'sin errores de JavaScript (Administración)' + (A.p.errores.length ? ': ' + A.p.errores.join(' | ') : ''));

  // ══ El administrador de la planta también; el guardia no elige la hora, pero sí varios IDs ══
  const P = await equipo(b, ses('planta'), false, true);
  await P.p.click('.cap.inc'); await P.p.waitForTimeout(600);
  ok(await P.p.isVisible('#inc-cuando'), 'el administrador de la planta también dice cuándo pasó');
  ok(await P.p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'la ventana cabe en el teléfono (sin desplazamiento a lo ancho)');
  await P.p.click('#inc-cancelar');
  const G = await equipo(b, ses('punto1'), true, true);
  await G.p.click('.cap.inc'); await G.p.waitForTimeout(800);       // la cámara se cierra sin leer: se escribe el ID
  ok(await G.p.isVisible('#v-inc') && await G.p.isHidden('#inc-cuando') && await G.p.isVisible('#inc-varios'), 'el guardia: sin «¿Cuándo pasó?» (es ahora), con la ayuda para varios IDs');
  await G.p.fill('#inc-id', '287 1105'); await G.p.dispatchEvent('#inc-id', 'input');
  await G.p.click('#inc-tipos [data-v="OTRO"]'); await G.p.fill('#inc-detalle', 'Intentaron pasar sin credencial');
  await G.p.click('#inc-guardar'); await G.p.waitForTimeout(3000);
  const deG = sql("SELECT CONCAT(codigo,'|',LEFT(capturado,10),'|',turno) FROM accesos_incidencias WHERE usuario='punto1' ORDER BY codigo").split('\n');
  ok(deG.length === 2 && deG[0] === `1105|${hoy}|D` && deG[1] === `287|${hoy}|D`, 'dos incidencias de hoy en su turno: ' + deG.join(' / '));
  ok(!G.p.errores.length && !P.p.errores.length, 'sin errores de JavaScript (planta y guardia)' + (G.p.errores.concat(P.p.errores).length ? ': ' + G.p.errores.concat(P.p.errores).join(' | ') : ''));

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
