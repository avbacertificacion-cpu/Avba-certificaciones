// Credenciales temporales en la caseta (botones INGRESO TEMPORAL y SALIDA TEMPORAL), con la app simulada, contra la API real
// local. El ingreso lee la credencial temporal y después la INE (de la INE sólo se guarda el nombre; su foto se queda en el
// teléfono); la salida lee sólo la credencial temporal y lleva el nombre de su ingreso. Los botones de ENTRADA y SALIDA (y la
// lectura continua) rechazan las credenciales temporales y las INE. También: sin la app, la tarjeta de la lista, En planta de
// Administración y lo que queda en la cola de un teléfono (se sube desde el inicio de sesión).
// Personas, números de credencial y datos de la INE inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});

function app() {
  window.__ev = {}; window.__mostrados = []; window.__continuo = []; window.__opciones = []; window.__lecturas = [];
  window.__emitir = (ev, d) => (window.__ev[ev] || []).forEach(f => f(d));
  const L = {
    disponible: () => Promise.resolve({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    base: () => Promise.resolve({ cambiada: true }),
    mostrar: d => { window.__mostrados.push(d); return Promise.resolve({ mostrado: true }); },
    detener: () => Promise.resolve(),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
    leer: o => { window.__opciones.push(o); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
    continuo: o => { window.__continuo.push(o); return Promise.resolve({ iniciado: true }); },
    abrir: () => Promise.resolve({})
  };
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: L } };
}
async function telefono(b, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (op.app !== false) await ctx.addInitScript(app);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  p.envios = []; p.on('request', r => { if (r.method() === 'POST') p.envios.push(r.postData() || ''); });
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2500);
  return { ctx, p };
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const lecturas = (p, l) => p.evaluate(l => { window.__lecturas.push(...l); }, l);
const tmpDe = cred => sql(`SELECT CONCAT_WS('|', tipo, credencial, nombre, identificacion, origen, usuario) FROM accesos_temporales WHERE credencial = '${cred}' ORDER BY id`);
// Una INE inventada: el reverso (zona de lectura mecánica) y el frente
const INE_REVERSO = 'IDMEX1234567897<<0747116375842\n8501019H3112315MEX<02<<12345<7\nPEREZ<LOPEZ<<JUAN<CARLOS<<<<<<';
const INE_FRENTE = 'INSTITUTO NACIONAL ELECTORAL\nMÉXICO\nCREDENCIAL PARA VOTAR\nNOMBRE\nSEXO M\nRUIZ\nPAEZ\nANA SOFIA\nDOMICILIO\nC PINO 12\n' +
                   'CLAVE DE ELECTOR RZPZAN90020322M300\nCURP RUPA900203MQTZZN05 AÑO DE REGISTRO 2010 01\nFECHA DE NACIMIENTO 03/02/1990 SECCIÓN 0412 VIGENCIA 2014 - 2024';

(async () => {
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00427', nombre: 'Rogelio Duran Saenz', empresa: 'Montajes del Golfo' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '04127', nombre: 'Lucia Mendez Rios', empresa: 'Montajes del Golfo' });
  const b = await chromium.launch();

  // ══ 1) INGRESO TEMPORAL: la credencial temporal y después la INE (reverso) ══
  const K = await telefono(b, ses('punto1'));
  let p = K.p;
  ok(await p.isVisible('.cap.tmpe') && await p.isVisible('.cap.tmps') && /INGRESO TEMPORAL/.test(await texto(p, '.cap.tmpe')) && /SALIDA TEMPORAL/.test(await texto(p, '.cap.tmps')),
     'el guardia tiene los botones INGRESO TEMPORAL y SALIDA TEMPORAL, aparte de ENTRADA y SALIDA');
  const fotoIne = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 86; c.height = 54; const x = c.getContext('2d'); x.fillStyle = '#c8d6e5'; x.fillRect(0, 0, 86, 54); return c.toDataURL('image/jpeg').split(',')[1]; });
  await lecturas(p, [{ codigo: '0427', texto: 'ID: ATC-0427\nCOMEDOR GENERAL', ms: 500 }, { codigo: '123456', texto: INE_REVERSO, foto: fotoIne, ms: 700 }]);
  await p.click('.cap.tmpe'); await p.waitForTimeout(1100);
  const op = await p.evaluate(() => window.__opciones);
  ok(op.length === 2 && /A.*T.*C/.test(op[0].patron) && op[0].orientacion === 'vertical' && op[0].foto === false && op[0].minDigitos === 4 && op[0].ids.length === 0
     && /^INGRESO TEMPORAL · 1 de 2/.test(op[0].titulo), 'primero lee la credencial temporal (con su patrón, sin la base del personal): ' + JSON.stringify(op[0] && { titulo: op[0].titulo, patron: op[0].patron }));
  ok(op[1] && op[1].orientacion === 'horizontal' && op[1].foto === true && /IDMEX|DMEX/.test(op[1].patron.replace(/\\W\?/g, '')) && /INE/.test(op[1].titulo),
     'después la INE (horizontal, con su foto): ' + (op[1] && op[1].titulo));
  ok(await p.isVisible('#v-tmp') && await p.inputValue('#tmp-cred') === 'ATC-0427' && await p.inputValue('#tmp-nombre') === 'JUAN CARLOS PEREZ LOPEZ'
     && /Nombre leído del reverso de su INE/.test(await texto(p, '#tmp-aviso')) && await p.isVisible('#tmp-img'),
     'la ventana trae el número de la credencial, el nombre de la INE (para revisarlo) y la foto de la INE');
  await p.click('#tmp-guardar'); await p.waitForTimeout(400);
  const hecho = await texto(p, '#hecho');
  ok(/INGRESO TEMPORAL REGISTRADO/.test(hecho) && /ATC-0427/.test(hecho) && /JUAN CARLOS PEREZ LOPEZ/.test(hecho) && /Nombre de su INE/.test(hecho) && /Foto de la INE guardada sólo en este equipo/.test(hecho),
     'confirmación grande: ' + hecho.slice(0, 160));
  await p.waitForTimeout(2500);
  ok(tmpDe('ATC-0427') === 'E|ATC-0427|JUAN CARLOS PEREZ LOPEZ|ine_reverso|tarjeta|punto1', 'llega al servidor con el nombre de la INE: ' + tmpDe('ATC-0427'));
  ok(sql("SELECT COUNT(*) FROM accesos_registros") === '0', 'no es una entrada con credencial de acceso (ATC-0427 nunca se confunde con el 00427)');
  ok(!p.envios.some(d => /ACCESO_TEMPORAL/.test(d) && /name="foto/.test(d)) && p.envios.some(d => /ACCESO_TEMPORAL/.test(d)), 'la foto de la INE no se manda al servidor');
  const fotoLocal = await p.evaluate(() => new Promise(ok => { const r = indexedDB.open('ca_accesos', 2); r.onsuccess = () => { const q = r.result.transaction('fotos').objectStore('fotos').getAll(); q.onsuccess = () => ok(q.result.length); }; }));
  ok(fotoLocal === 1, 'se queda en el teléfono (fotos: ' + fotoLocal + ')');
  let tarjeta = await texto(p, '#tarjeta-tmp');
  ok(await p.isVisible('#tarjeta-tmp') && /1 persona dentro con credencial temporal/.test(tarjeta) && /ATC-0427 JUAN CARLOS PEREZ LOPEZ/.test(tarjeta) && /INGRESO TEMPORAL/.test(tarjeta)
     && /Registró: (PUNTO1|CASETA PUNTO 1)/.test(tarjeta), 'la tarjeta «Credenciales temporales» dice quién está dentro: ' + tarjeta.slice(tarjeta.indexOf('Al salir'), tarjeta.indexOf('Al salir') + 260));
  ok(/^0$/.test(await texto(p, '#totales .tot.e b')), 'no cuenta en las entradas del turno');

  // ══ 2) Los botones normales rechazan la credencial temporal y la INE ══
  await lecturas(p, [{ codigo: '04127', texto: 'ID: ATC -04127\nCOMEDOR GENERAL', ms: 500 }]);
  await p.click('.cap.ent'); await p.waitForTimeout(700);
  ok(/Es una CREDENCIAL TEMPORAL: usa los botones INGRESO TEMPORAL o SALIDA TEMPORAL/.test(await texto(p, '#toast')) && await p.isHidden('#hecho'),
     'ENTRADA con una credencial temporal (la raya leída como «1» dejaba 04127, el ID de otra persona): no se registra: ' + await texto(p, '#toast'));
  await lecturas(p, [{ codigo: '12345', texto: INE_FRENTE, ms: 500 }]);
  await p.click('.cap.sal'); await p.waitForTimeout(700);
  ok(/Es una INE/.test(await texto(p, '#toast')), 'SALIDA con una INE tampoco: ' + await texto(p, '#toast'));
  await p.waitForTimeout(1500);
  ok(sql("SELECT COUNT(*) FROM accesos_registros") === '0', 'ninguna llegó al servidor como entrada o salida');
  // La credencial de acceso de alguien cuya empresa empieza con esas letras («ATC 2000») sí se registra
  await lecturas(p, [{ codigo: '00427', nombre: 'ROGELIO DURAN SAENZ', nombreConId: true, ms: 500,
                       texto: 'ID: 00427\nNOMBRE: ROGELIO DURAN SAENZ\nEMPRESA: ATC 2000 SA DE CV\nCARGO: AYUDANTE\nNSS: 12345678901\nCREDENCIAL DE ACCESO' }]);
  await p.click('.cap.ent'); await p.waitForTimeout(2500);
  ok(/ENTRADA REGISTRADA/.test(await texto(p, '#hecho')) && sql("SELECT CONCAT(tipo, '|', codigo) FROM accesos_registros") === 'entrada|00427',
     'la credencial de acceso con la empresa «ATC 2000 SA DE CV» se registra normal (no es una credencial temporal)');
  // La incidencia de quien trae credencial temporal va con su nombre
  await lecturas(p, [{ codigo: '0427', texto: 'ID: ATC-0427', ms: 500 }]);
  await p.click('.cap.inc'); await p.waitForTimeout(700);
  ok(await p.isVisible('#v-inc') && await p.inputValue('#inc-nombre') === 'JUAN CARLOS PEREZ LOPEZ' && await p.inputValue('#inc-id') === '' && /ATC-0427/.test(await p.inputValue('#inc-detalle')),
     'INCIDENCIA con la credencial temporal: abre la ventana con su nombre, sin ID');
  await p.click('#inc-cancelar'); await p.waitForTimeout(200);

  // ══ 3) Otro teléfono: SALIDA TEMPORAL con sólo la credencial temporal ══
  const Q = await telefono(b, ses('punto2'));
  let q = Q.p;
  ok(/1 persona dentro con credencial temporal/.test(await texto(q, '#tarjeta-tmp')), 'el otro teléfono ya sabe quién está dentro (su copia)');
  await lecturas(q, [{ codigo: '0427', texto: 'ID: ATC-0427\nCOMEDOR GENERAL', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(500);
  const hs = await texto(q, '#hecho');
  ok(await q.isHidden('#v-tmp') && /SALIDA TEMPORAL REGISTRADA/.test(hs) && /JUAN CARLOS PEREZ LOPEZ/.test(hs) && /Entró a las \d\d:\d\d · \d+ min dentro/.test(hs),
     'sin ventana: se registra al momento con el nombre de su ingreso: ' + hs.slice(0, 160));
  await q.waitForTimeout(2500);
  ok(tmpDe('ATC-0427') === 'E|ATC-0427|JUAN CARLOS PEREZ LOPEZ|ine_reverso|tarjeta|punto1\nS|ATC-0427|JUAN CARLOS PEREZ LOPEZ||tarjeta|punto2', 'la salida llega con su nombre: ' + tmpDe('ATC-0427').replace(/\n/g, ' / '));
  tarjeta = await texto(q, '#tarjeta-tmp');
  ok(/0 personas dentro con credencial temporal/.test(tarjeta) && /SALIDA TEMPORAL/.test(tarjeta) && /Entró a las \d\d:\d\d · \d+ min dentro/.test(tarjeta), 'ya nadie dentro: ' + tarjeta.slice(0, 220));

  // ══ 4) Ingreso del frente de la INE; la INE no se lee: se escribe el nombre ══
  await lecturas(q, [{ codigo: '0510', texto: 'ID: ATC-0510', ms: 500 }, { codigo: '900203', texto: INE_FRENTE, foto: fotoIne, ms: 500 }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(1100);
  ok(await q.inputValue('#tmp-nombre') === 'ANA SOFIA RUIZ PAEZ' && /frente de su INE/.test(await texto(q, '#tmp-aviso')) && /Su INE venció \(2024\)/.test(await texto(q, '#tmp-aviso')),
     'del frente de la INE: nombre, apellidos y el aviso de que venció: ' + await texto(q, '#tmp-aviso'));
  await q.click('#tmp-guardar'); await q.waitForTimeout(400);
  await lecturas(q, [{ codigo: '0611', texto: 'ID: ATC-0611', ms: 500 }, { cancelado: true }]);
  await q.click('.cap.tmpe'); await q.waitForTimeout(1100);
  ok(await q.isVisible('#v-tmp') && await q.inputValue('#tmp-cred') === 'ATC-0611' && await q.inputValue('#tmp-nombre') === '', 'si la INE no se lee, la ventana pide escribir el nombre');
  await q.fill('#tmp-nombre', 'MARIO');
  await q.click('#tmp-guardar'); await q.waitForTimeout(200);
  ok(/nombre completo/.test(await texto(q, '#tmp-err')), 'con una sola palabra no se guarda: ' + await texto(q, '#tmp-err'));
  await q.fill('#tmp-nombre', 'mario díaz luna');
  await q.click('#tmp-guardar'); await q.waitForTimeout(2500);
  ok(tmpDe('ATC-0510') === 'E|ATC-0510|ANA SOFIA RUIZ PAEZ|ine_frente|tarjeta|punto2' && tmpDe('ATC-0611') === 'E|ATC-0611|MARIO DIAZ LUNA|escrito|tarjeta|punto2',
     'los dos ingresos llegan: ' + tmpDe('ATC-0510') + ' · ' + tmpDe('ATC-0611'));

  // ══ 5) SALIDA TEMPORAL con la raya leída como «1» de más: si sólo una de las opciones está dentro, es ella ══
  await lecturas(q, [{ codigo: '05110', texto: 'ID: ATC-05110', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(500);
  ok(await q.isHidden('#v-tmp') && /ATC-0510/.test(await texto(q, '#hecho')) && /ANA SOFIA RUIZ PAEZ/.test(await texto(q, '#hecho')), 'leída «05110»: es la ATC-0510, la única que está dentro');
  await lecturas(q, [{ codigo: '01999', texto: 'ID: ATC-01999', ms: 500 }]);
  await q.click('.cap.tmps'); await q.waitForTimeout(500);
  ok(await q.isVisible('#v-tmp') && await q.inputValue('#tmp-cred') === 'ATC-0999' && /Revisa el número/.test(await texto(q, '#tmp-aviso')) && /no tiene ingreso registrado/.test(await texto(q, '#tmp-aviso')),
     'leída «01999» y nadie dentro con ese número: pide revisarlo en la ventana: ' + await texto(q, '#tmp-aviso'));
  await q.click('#tmp-cancelar'); await q.waitForTimeout(2500);

  // ══ 6) Lectura continua (equipo fijo en la SALIDA): la credencial temporal no se registra ══
  await q.evaluate(() => localStorage.setItem('ca_accesos_carril', JSON.stringify('salida')));
  await q.reload(); await q.waitForTimeout(3000);
  await q.evaluate(() => window.__emitir('lectura', { codigo: '04127', nombre: '', texto: 'ID: ATC-04127\nCOMEDOR GENERAL', continuo: true, ms: 600 }));
  await q.waitForTimeout(800);
  const m = await q.evaluate(() => window.__mostrados[window.__mostrados.length - 1] || null);
  ok(m && m.titulo === 'CREDENCIAL TEMPORAL' && m.color === 'amarillo' && /SALIDA TEMPORAL/.test(m.lineas.join(' ')), 'lectura continua: «CREDENCIAL TEMPORAL», en amarillo, y no se registra');
  await q.waitForTimeout(1500);
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo LIKE '%4127'") === '0', 'nada en las entradas y salidas');

  // ══ 7) Sin la app: se escriben el número y el nombre ══
  const N = await telefono(b, ses('punto3'), { app: false });
  await N.p.click('.cap.tmpe'); await N.p.waitForTimeout(400);
  ok(await N.p.isVisible('#v-tmp') && await N.p.isHidden('#tmp-leer-ine'), 'sin la app, INGRESO TEMPORAL abre la ventana para escribir');
  await N.p.fill('#tmp-cred', 'atc 77'); await N.p.fill('#tmp-nombre', 'Laura Soto Rios');
  await N.p.click('#tmp-guardar'); await N.p.waitForTimeout(2500);
  ok(tmpDe('ATC-0077') === 'E|ATC-0077|LAURA SOTO RIOS|escrito|manual|punto3', '«atc 77» → ATC-0077, escrito a mano: ' + tmpDe('ATC-0077'));

  // ══ 8) Administración: En planta los dice aparte ══
  const A = await telefono(b, ses('admin'), { escritorio: true, app: false });
  await A.p.click('#f-planta'); await A.p.waitForTimeout(1500);
  const pl = await texto(A.p, '#tarjeta-lista');
  ok(/y 2 con credencial temporal/.test(pl) && /Con credencial temporal · 2/.test(pl) && /ATC-0611\s*MARIO DIAZ LUNA/.test(pl) && /ATC-0077\s*LAURA SOTO RIOS/.test(pl) && !/ATC-0510/.test(pl),
     'En planta: los que siguen dentro con credencial temporal, aparte: ' + pl.slice(0, 260));
  await A.p.fill('#planta-buscar', 'mario'); await A.p.waitForTimeout(200);
  ok(/Con credencial temporal · 1/.test(await texto(A.p, '#tarjeta-lista')), 'el buscador también los encuentra');

  // ══ 9) Lo que se quedó en la cola de un teléfono se sube desde el inicio de sesión (con su llave) ══
  const L = await telefono(b, ses('punto4'), { app: false });
  await L.p.goto(B + 'login.html'); await L.p.waitForTimeout(800);
  await L.p.evaluate(l => new Promise(ok => { const r = indexedDB.open('ca_accesos', 2); r.onsuccess = () => {
    const t = r.result.transaction('cola', 'readwrite');
    t.objectStore('cola').put({ uid: 'tmp-pendiente-000001', clase: 'temporal', tipo: 'salida', capturado: new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }),
      lugar: 'ACCESO', nota: '', credencial: 'ATC-0077', clave: 'ATC77', persona: '', identificacion: '', origen: 'tarjeta', cuenta: 'PUNTO4', llave: l });
    t.oncomplete = ok; }; }), llave('punto4'));
  await L.p.reload(); await L.p.waitForTimeout(4000);
  ok(tmpDe('ATC-0077').split('\n')[1] === 'S|ATC-0077|LAURA SOTO RIOS||tarjeta|punto4', 'desde el inicio de sesión se sube la salida temporal, a nombre de quien la capturó: ' + tmpDe('ATC-0077').replace(/\n/g, ' / '));

  for (const [n, x] of [['punto1', p], ['punto2', q], ['sin app', N.p], ['admin', A.p], ['login', L.p]]) ok(!x.errores.length, 'sin errores en ' + n + (x.errores.length ? ': ' + x.errores.join(' | ') : ''));
  await b.close();
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
