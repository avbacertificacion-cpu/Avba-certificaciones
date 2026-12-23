// La ENTRADA de quien tiene una incidencia, en MORADO (CDU: regla tarjeta.incidenciaMorado de api/plantas/cdu.json; accesos.html y
// js/lector-qr.js). Pedido del usuario: «Necesito que a las personas que se les haya detectado una incidencia real, no observación,
// se muestre en color morado, toda la pantalla en color morado, para que se dé como constancia de que incurrió en algo. Eso solo en
// la entrada, y preferentemente muestre un sonido diferente».
//   · Con los botones: la confirmación (#hecho) en morado, con su sonido (tres tonos que bajan: 988, 740 y 494 Hz) y una vibración
//     más larga. Su SALIDA, como siempre (no morado; los dos tonos).
//   · La tableta sola (lectura continua, el lector de QR de la página): la pantalla completa en morado, con el mismo sonido.
//   · Sólo la observación (no es una incidencia): como siempre, no morado (su recuadro ámbar; la tableta sola, amarillo). Sin nada: verde.
//   · El rojo gana: vetada o sin IMSS ni SUA (la ruta crítica) no entra, aunque tenga una incidencia.
//   · Con una incidencia y un requisito vencido: morado (gana al amarillo) y la caja de requisitos sigue a la vista.
//   · ATC no tiene la regla.
// Contra las dos plantas (tests/referencia/plantas.sh), con la cámara simulada. Personas, NSS y fechas inventados; las fechas se arman
// a partir de hoy.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const BASE = 'http://localhost:8796/';
const CDU = BASE + 'controlaccesos-cdu/';
const A = CDU + 'api/index.php';
const D = '/tmp/ca_incidencia_morado/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = q => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const hoy = dia(0);
const post = async (url, accion, tok, payload = {}) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                          body: JSON.stringify({ action: accion, payload }) })).json();
// Una foto JPEG inventada (un cuadro de color): así nadie pide «la primera vez» su foto
const jpg = (r, g, b) => Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,${r},${g},${b})); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const fotoDe = async (codigo, k) => {
  const fd = new FormData();
  for (const [c, v] of Object.entries({ action: 'PERSONA_FOTO', uid: 'fp-' + String(k).padStart(10, '0'), codigo, capturado: `${hoy} 05:40:00` })) fd.append(c, v);
  fd.append('foto', new Blob([jpg(40 + k * 20, 90, 140)], { type: 'image/jpeg' }), 'foto.jpg');
  return (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: fd })).json();
};
const MORADO = [988, 740, 494], DOS = [1100, 740], UNO = [1650];

/* La cámara simulada (un lienzo con el QR que se le ponga), el sonido (cada tono que suena, por su frecuencia) y la vibración */
function simulado() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
  window.__tonos = []; window.__vib = [];
  window.AudioContext = function () {
    this.state = 'running'; this.currentTime = 0; this.destination = {};
    this.resume = () => Promise.resolve();
    this.createOscillator = () => { const o = { type: '', frequency: { value: 0 }, connect() {}, start() { window.__tonos.push(o.frequency.value); }, stop() {} }; return o; };
    this.createGain = () => ({ gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} });
  };
  window.webkitAudioContext = window.AudioContext;
  navigator.vibrate = x => { window.__vib.push(JSON.stringify(x)); return true; };
}
async function equipo(b, s) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', s]);
  await ctx.addInitScript(simulado);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
// Los tonos desde la última vez, sin el clic suave del lector al leer (520 Hz: no es el resultado)
const tonos = p => p.evaluate(() => window.__tonos.splice(0).filter(f => f !== 520));
const vib = p => p.evaluate(() => window.__vib.splice(0));
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function leerCon(p, boton, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await tonos(p); await vib(p);
  await p.click(boton);
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  await espera(200);
  return { clase: await p.getAttribute('#hecho', 'class'), texto: (await p.textContent('#hecho')).replace(/\s+/g, ' '),
           fondo: await p.evaluate(() => getComputedStyle(document.getElementById('hecho')).backgroundColor),
           caja: await p.evaluate(() => !!document.querySelector('#hecho .req-caja')), tonos: await tonos(p), vib: await vib(p) };
}
const registros = c => sql(`SELECT COUNT(*) FROM accesos_registros WHERE codigo IN ('${c}','${String(+c)}') AND tipo = 'entrada'`);

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de ingreso de CDU (con la ruta crítica) ──
    // [carnet, N° IMSS, SUA sep, SUA oct, nombre, empresa, sin antidoping]
    fs.mkdirSync(D, { recursive: true });
    fs.writeFileSync(D + 'filas.json', JSON.stringify([
      ['AVBA-0001', '12345678901', '', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEL NORTE', 0], // con una incidencia: MORADO
      ['AVBA-0002', '12345678902', '', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 0],       // sólo una observación: amarillo
      ['AVBA-0003', '12345678903', '', 'OK', 'TEODORO SAUCEDO IBARRA', 'MONTAJES DEL GOLFO', 0],             // incidencia y VETADO: rojo
      ['AVBA-0004', '', '', '', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS DEL NORTE', 0],                     // incidencia y sin IMSS ni SUA: rojo
      ['AVBA-0005', '12345678904', '', 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'SERVICIOS DEL NORTE', 0],     // la tableta sola: MORADO
      ['AVBA-0006', '12345678905', '', 'OK', 'PAULINA ROSALES ESCAMILLA', 'SERVICIOS DEL NORTE', 0],        // sin nada: verde
      ['AVBA-0007', '12345678906', '', 'OK', 'OSCAR DANIEL AVENDAÑO RIOS', 'CONSTRUCTORA DEL NORTE', 1]     // incidencia y sin antidoping: MORADO
    ]));
    execSync(`python3 - "${D}ingreso.xlsx" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (7, 'SALUD (EXAMENES MEDICOS)'), (9, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA SEPTIEMBRE 2026', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
for r in filas: ws.append(r[:6] + [f(fecha), None if r[6] else f(fecha), f(fecha), 'APROBADO', f(vig)])
wb.save(ruta)
EOF`);
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso.xlsx')]), 'base_ingreso.xlsx');
    const carga = await (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
    ok(carga.status === 'success' && (carga.requisitos || {}).ruta_critica === 1, 'la base de ingreso se carga (1 sin IMSS ni SUA): ' + (carga.message || ''));
    for (let k = 1; k <= 7; k++) { const f = await fotoDe('0000' + k, k); if (f.status !== 'success') ok(false, 'la foto de ' + k + ': ' + JSON.stringify(f)); }

    // Las incidencias (de la caseta y del supervisor), la observación y el veto
    const inc = (n, codigo, tipo, detalle) => post(A, 'ACCESO_INCIDENCIA', 'tok-punto2', { uid: 'inc-' + String(n).padStart(10, '0'), incidencia: tipo, detalle, capturado: `${hoy} 05:45:00`, lugar: 'ACCESO', codigo, origen: 'tarjeta' });
    let r = await inc(1, '00001', 'ALCOHOLIMETRO', 'Prueba positiva');
    ok(r.status === 'success', 'RAMIRO tiene una incidencia (alcoholímetro positivo)');
    r = await post(A, 'ACCESO_OBSERVACION', 'tok-punto2', { uid: 'obs-0000000001', capturado: `${hoy} 05:55:00`, origen: 'tarjeta', codigo: '00002', articulos: ['CADENA'], comentario: 'Cadena de oro' });
    ok(r.status === 'success', 'LUCIA sólo tiene una observación (no es una incidencia)');
    await inc(3, '00003', 'CONDUCTA', 'Discutió con el guardia');
    r = await post(A, 'VETO_AGREGAR', 'tok-admin', { codigo: '00003', motivo: 'Agresión a un guardia' });
    ok(r.status === 'success', 'TEODORO tiene una incidencia y está vetado');
    await inc(4, '00004', 'CONDUCTA', 'Mala conducta');
    await inc(5, '00005', 'OTRO', 'Tiró basura en el área');
    await inc(7, '00007', 'CONDUCTA', 'No respetó la fila');

    // ── La caseta de CDU ──
    const p = await equipo(b, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 7; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_tarjeta_reglas') || 'null').incidenciaMorado === true; } catch (e) { return false; } }, null, { timeout: 10000 })
      .then(() => ok(true, 'la caseta de CDU tiene la regla incidenciaMorado'), () => ok(false, 'la caseta de CDU no recibió la regla incidenciaMorado'));

    // 1) RAMIRO: ENTRADA con una incidencia → MORADO, «TIENE UNA INCIDENCIA», su sonido y la vibración larga; se registra
    let h = await leerCon(p, '.cap.ent', 'AVBA-0001');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /\bmorado\b/.test(h.clase) && /TIENE UNA INCIDENCIA/.test(h.texto) && /ALCOHOLÍMETRO POSITIVO/.test(h.texto),
       'RAMIRO (con una incidencia): «ENTRADA REGISTRADA» en MORADO con «TIENE UNA INCIDENCIA» (' + h.clase + ')');
    ok(h.fondo === 'rgb(107, 33, 168)', '…toda la pantalla morada (' + h.fondo + ')');
    ok(igual(h.tonos, MORADO), '…con su propio sonido: tres tonos que bajan (988, 740, 494 Hz): ' + JSON.stringify(h.tonos));
    ok(h.vib.includes('[300,120,300,120,300]'), '…y una vibración más larga: ' + JSON.stringify(h.vib));
    await p.screenshot({ path: 'tests/referencia/pantalla/incidencia_morado_entrada.png' });

    // 2) Su SALIDA: como siempre (no morado: la incidencia a la vista y los dos tonos)
    h = await leerCon(p, '.cap.sal', 'AVBA-0001');
    ok(/SALIDA REGISTRADA/.test(h.texto) && /hecho salida atencion/.test(h.clase) && !/morado/.test(h.clase) && h.fondo !== 'rgb(107, 33, 168)' && /TIENE UNA INCIDENCIA/.test(h.texto),
       'su SALIDA: como siempre, NO morado, con la incidencia a la vista (' + h.clase + ', ' + h.fondo + ')');
    ok(igual(h.tonos, DOS), '…con los dos tonos de siempre: ' + JSON.stringify(h.tonos));

    // 3) LUCIA: sólo una observación → como siempre (con los botones, su recuadro ámbar), no morado
    h = await leerCon(p, '.cap.ent', 'AVBA-0002');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && h.clase === 'hecho entrada' && /OBSERVACI/.test(h.texto) && await p.isVisible('#hecho .obs-caja'),
       'LUCIA (sólo una observación, no es una incidencia): como siempre, con su observación en el recuadro ámbar, NO morado (' + h.clase + ')');
    ok(igual(h.tonos, DOS), '…con los dos tonos de siempre: ' + JSON.stringify(h.tonos));

    // 4) El rojo gana: TEODORO (vetado) y NORMA (sin IMSS ni SUA) no entran
    h = await leerCon(p, '.cap.ent', 'AVBA-0003');
    ok(/vetado/.test(h.clase) && !/morado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto), 'TEODORO (incidencia y vetado): ROJO, «ACCESO NEGADO» (el rojo gana)');
    ok(!h.tonos.includes(494), '…sin el sonido de la incidencia: ' + JSON.stringify(h.tonos));
    h = await leerCon(p, '.cap.ent', 'AVBA-0004');
    ok(/vetado/.test(h.clase) && !/morado/.test(h.clase) && /ACCESO NEGADO/.test(h.texto) && /SIN IMSS/.test(h.texto), 'NORMA (incidencia y sin IMSS ni SUA): ROJO, «ACCESO NEGADO»');
    ok(!h.tonos.includes(494), '…sin el sonido de la incidencia: ' + JSON.stringify(h.tonos));

    // 5) OSCAR: incidencia y sin antidoping → MORADO (gana al amarillo) y la caja de requisitos sigue a la vista
    h = await leerCon(p, '.cap.ent', 'AVBA-0007');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /\bmorado\b/.test(h.clase) && h.caja && /SIN ANTIDOPING/.test(h.texto) && /TIENE UNA INCIDENCIA/.test(h.texto),
       'OSCAR (incidencia y sin antidoping): MORADO, con su caja de requisitos y su incidencia a la vista');

    // 6) PAULINA: sin nada → verde, un pitido
    h = await leerCon(p, '.cap.ent', 'AVBA-0006');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/morado|atencion|vetado/.test(h.clase), 'PAULINA (sin nada): VERDE (' + h.clase + ')');
    ok(igual(h.tonos, UNO), '…un pitido: ' + JSON.stringify(h.tonos));
    await espera(2000);
    ok(registros('00001') === '1' && registros('00007') === '1' && registros('00006') === '1', 'las entradas de RAMIRO, OSCAR y PAULINA se registraron (el morado sí entra)');
    ok(registros('00003') === '0' && registros('00004') === '0', 'las de TEODORO (vetado) y NORMA (sin IMSS ni SUA), no');

    // 7) La tableta sola (lectura continua en la ENTRADA): JULIAN, la pantalla completa en MORADO con su sonido
    await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await tonos(p); await vib(p);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0005'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /JULIAN ANDRES BECERRA OLVERA/.test(x.textContent); }, null, { timeout: 8000 });
    await espera(150);
    const panel = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' ');
    const clase = await p.getAttribute('#lqr .lqr-panel', 'class');
    const fondo = await p.evaluate(() => getComputedStyle(document.querySelector('#lqr .lqr-panel')).backgroundColor);
    ok(/ENTRADA REGISTRADA/.test(panel) && /\bmorado\b/.test(clase) && /TIENE UNA INCIDENCIA/.test(panel) && fondo === 'rgb(107, 33, 168)',
       'tableta sola: JULIAN (con una incidencia): «ENTRADA REGISTRADA» a pantalla completa en MORADO (' + clase + ', ' + fondo + ')');
    const t7 = await tonos(p), v7 = await vib(p);
    ok(igual(t7, MORADO), '…con el sonido de la incidencia: ' + JSON.stringify(t7));
    ok(v7.includes('[300,120,300,120,300]'), '…y la vibración larga: ' + JSON.stringify(v7));
    await p.screenshot({ path: 'tests/referencia/pantalla/incidencia_morado_tableta.png' });
    await p.evaluate(() => window.__qr(null));
    await espera(800);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0002'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /LUCIA FERNANDA/.test(x.textContent); }, null, { timeout: 8000 });
    const c2 = await p.getAttribute('#lqr .lqr-panel', 'class');
    ok(c2.includes('amarillo') && !c2.includes('morado'), 'tableta sola: LUCIA (sólo una observación): sigue en AMARILLO (' + c2 + ')');
    await p.evaluate(() => window.__qr(null));
    await espera(1500);
    ok(registros('00005') === '1', 'la entrada de JULIAN (tableta sola) se registró');
    await p.context().close();

    // ── ATC no tiene la regla ──
    const reglas = await (await fetch(BASE + 'controlaccesos/api/index.php?action=ACCESOS_TARJETA_REGLAS', { headers: { Authorization: 'Bearer tok-punto1' } })).json();
    const rg = reglas.data || reglas.reglas || reglas;
    ok(reglas.status === 'success' && !JSON.stringify(rg).includes('incidenciaMorado'), 'ATC no tiene la regla incidenciaMorado (su caseta sigue como siempre)');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
