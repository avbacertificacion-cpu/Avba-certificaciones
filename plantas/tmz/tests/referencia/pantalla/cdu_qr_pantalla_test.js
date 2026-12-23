// Planta CDU: la copia del sistema en su propia carpeta (controlaccesos-cdu), con su base de datos y sus cuentas, que lee el
// QR de la credencial con la cámara del equipo (js/lector-qr.js + jsQR). Corre contra las DOS plantas en el mismo dominio,
// como en el hosting (tests/referencia/plantas.sh): http://localhost:8796/controlaccesos/ (ATC) y …/controlaccesos-cdu/ (CDU).
// La cámara se simula: getUserMedia entrega un lienzo en el que la prueba dibuja el QR que «enseña» la persona.
// Personas, IDs y credenciales inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : u === 'medico' ? 'MEDICO' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));

/* La cámara del equipo, simulada: un lienzo de 1280×720 con el QR que se le ponga (window.__qr(url)) */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, abiertas: 0, pedidas: [] };
  (function pinta() {
    g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 1280, 720);
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  // «Que la pantalla no se apague» (Screen Wake Lock), simulado: cuántas veces se pidió y cuántas siguen activas
  const wl = window.__wl = { pedidas: 0, activas: 0, ultima: null };
  try {
    Object.defineProperty(Navigator.prototype, 'wakeLock', { configurable: true, get: () => ({
      request: async () => {
        wl.pedidas++; wl.activas++;
        const t = new EventTarget(); let libre = false;
        t.release = async () => { if (!libre) { libre = true; wl.activas--; t.dispatchEvent(new Event('release')); } };
        return (wl.ultima = t);
      } }) });
  } catch (e) {}
  if (!navigator.mediaDevices) return;
  navigator.mediaDevices.getUserMedia = async c => { window.__cam.abiertas++; window.__cam.pedidas.push(c); return lienzo.captureStream(15); };
}
async function equipo(b, raiz, s, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  // La sesión como la deja login.html: en CDU, con el prefijo de su planta (js/planta.js)
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  await ctx.addInitScript(camara);
  if (op.app) await ctx.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('  [error de la página] ' + e.message));
  p.on('dialog', d => d.accept());
  return p;
}

(async () => {
  const b = await chromium.launch();
  try {
    // Una cuenta de guardia propia de cada planta (para la tableta del paso 8: la cuenta dice la planta)
    let c1 = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.caseta', nombre: 'Caseta CDU', rol: 'ACCESOS', turno: 'D', password: 'clave-cdu-123' });
    let c2 = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'atc.caseta', nombre: 'Caseta ATC', rol: 'ACCESOS', turno: 'D', password: 'clave-atc-123' });
    ok(c1.status === 'success' && c2.status === 'success', 'una cuenta de guardia propia de cada planta');
    // ── Las bases: el mismo ID, una persona distinta en cada planta (cada una tiene la suya) ──
    let r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE', cargo: 'SOLDADOR' });
    ok(r.status === 'success', 'CDU: se agrega una persona a su base (' + (r.message || '') + ')');
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES DEL BAJIO', cargo: 'AYUDANTE' });
    r = await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'NORMA ISELA TREVIÑO GARZA', empresa: 'SERVICIOS ATC', cargo: 'ELECTRICISTA' });
    ok(r.status === 'success', 'ATC: su base tiene a otra persona con el ID 00287');
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal") === '2' && sql('ca_prueba', "SELECT COUNT(*) FROM personal WHERE clave='287'") === '1',
       'cada planta guarda su base en su propia base de datos');

    // ── 1) La caseta de CDU: ENTRADA lee el QR de la credencial ──
    const p = await equipo(b, CDU, ses('punto1', { turno: 'D' }));
    await p.goto(CDU + 'accesos.html');
    await p.waitForFunction(() => window.CA_PLANTA && document.querySelector('.planta-nombre') && !document.querySelector('.planta-nombre').hidden);
    ok((await p.textContent('h1')).includes('Planta CDU'), 'la caseta dice «Planta CDU» en su título');
    ok(await p.evaluate(() => CA_PLANTA.lector === 'qr' && !!window.CA_LECTOR_QR), 'la planta CDU usa el lector de QR de la página');
    await p.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    ok(true, 'el lector de QR (jsQR) se bajó al abrir la página');
    // La base de CDU en el teléfono (no la de ATC)
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 2; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(await p.evaluate(() => localStorage.getItem.call(localStorage, 'ca_cdu_padron') !== null), 'la copia de la base se guarda como «ca_cdu_padron»');

    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    ok((await p.textContent('#lqr .lqr-tit')).includes('ENTRADA'), 'ENTRADA abre la cámara con su título');
    await p.waitForFunction(() => window.__wl.activas === 1, null, { timeout: 2000 }).catch(() => {});
    ok(await p.evaluate(() => window.__wl.activas === 1), 'con la cámara abierta se le pide al navegador que no apague la pantalla');
    await espera(500); await p.screenshot({ path: 'tests/referencia/pantalla/cdu_lector.png' });
    await p.evaluate(u => window.__qr(u), svgQR('00287'));
    await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const hecho = await p.textContent('#hecho');
    ok(/ENTRADA REGISTRADA/.test(hecho) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(hecho) && /00287/.test(hecho),
       'al leer el QR se registra la ENTRADA con el nombre de la base de CDU');
    ok(await p.isHidden('#lqr'), 'la cámara se cierra después de leer');
    ok(await p.evaluate(() => window.__wl.activas === 0), '…y la pantalla ya se puede apagar como siempre');
    // La foto de la credencial llega aparte (r.fotoLista: su JPEG se hace sin detener la confirmación) y se le pone en cuanto llega
    const conFoto = await p.waitForFunction(() => /Foto de la credencial · guardada sólo en este equipo/.test(document.getElementById('hecho').textContent), null, { timeout: 4000 }).then(() => true, () => false);
    ok(conFoto, 'la foto de la credencial se queda en el equipo (como en ATC): la confirmación sale antes y la foto se le pone al llegar');
    await p.evaluate(() => window.__qr(null));
    for (let i = 0; i < 40 && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00287' AND tipo='entrada'") !== '1'; i++) await espera(250);
    ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00287' AND tipo='entrada'") === '1', 'la entrada llega a la base de CDU');
    ok(sql('ca_prueba', "SELECT COUNT(*) FROM accesos_registros") === '0', '…y nada a la de ATC');
    ok(sql('ca_prueba_cdu', "SELECT origen FROM accesos_registros WHERE codigo='00287' LIMIT 1") === 'tarjeta', 'el registro dice que se leyó (no escrito a mano)');

    // ── 2) Un QR que no es de una credencial: lo dice y sigue buscando; una credencial temporal con ENTRADA se rechaza ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    await p.click('.cap.ent');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('https://ejemplo.mx/promocion'));
    await p.waitForFunction(() => /no es de una credencial/.test(document.querySelector('#lqr .lqr-estado').textContent), null, { timeout: 6000 });
    ok(await p.isVisible('#lqr'), 'un QR que no es de una credencial no se registra: la cámara lo dice y sigue abierta');
    const antes = sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros');
    await p.evaluate(u => window.__qr(u), svgQR('CDU-0100'));
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 6000 });
    await p.waitForFunction(() => /CREDENCIAL TEMPORAL/.test(document.getElementById('toast').textContent), null, { timeout: 4000 });
    ok(true, 'el QR de una credencial temporal con ENTRADA: «usa INGRESO TEMPORAL»');
    await espera(1500);
    ok(sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros') === antes, '…y no se registra nada');
    await p.evaluate(() => window.__qr(null));

    // ── 3) Escribir el ID cuando el QR no se lee ──
    await p.click('.cap.sal');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.click('#lqr [data-a=escribir]');
    ok(/Número del carnet, sin «AVBA-»/.test(await p.textContent('#lqr .lqr-escribir label')), 'con carnet de ingreso, la ventana pide el número del carnet (sin «AVBA-»)');
    ok(await p.getAttribute('#lqr .lqr-escribir input', 'maxlength') === '5', 'el campo acepta a lo más 5 números (los del ID)');
    // El número como va impreso en el carnet («AVBA-0412» → 0412) o sin sus ceros: se completa con ceros como el QR
    await p.fill('#lqr .lqr-escribir input', '412');
    await p.click('#lqr .lqr-escribir button[type=submit]');
    await p.waitForFunction(() => /SALIDA REGISTRADA/.test(document.getElementById('hecho').textContent) && !document.getElementById('hecho').hidden, null, { timeout: 6000 });
    ok(/LUCIA FERNANDA OCHOA MIRELES/.test(await p.textContent('#hecho')), 'con el ID escrito se registra la SALIDA con el nombre de la base');
    for (let i = 0; i < 40 && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00412'") !== '1'; i++) await espera(250);
    ok(sql('ca_prueba_cdu', "SELECT origen FROM accesos_registros WHERE codigo='00412' LIMIT 1") === 'manual', '…y queda como escrito a mano');
    ok(/SALIDA/.test(sql('ca_prueba_cdu', "SELECT tipo FROM accesos_registros WHERE codigo='00412' LIMIT 1").toUpperCase()), '«412» escrito es el ID 00412 (se completa con ceros, como el QR)');

    // ── 3b) El QR del carnet de ingreso trae el número como va impreso («AVBA-0287»): es el ID 00287 ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    await p.click('.cap.sal');
    await p.waitForSelector('#lqr:not([hidden])');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0287'));
    await p.waitForFunction(() => /SALIDA REGISTRADA/.test(document.getElementById('hecho').textContent) && !document.getElementById('hecho').hidden, null, { timeout: 8000 });
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await p.textContent('#hecho')), 'el QR del carnet «AVBA-0287» registra la SALIDA de RAMIRO (ID 00287 de la base)');
    for (let i = 0; i < 40 && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00287' AND tipo='salida'") !== '1'; i++) await espera(250);
    ok(sql('ca_prueba_cdu', "SELECT CONCAT(origen, '|', codigo) FROM accesos_registros WHERE codigo='00287' AND tipo='salida' LIMIT 1") === 'tarjeta|00287', '…con el ID 00287, leído (no escrito a mano)');
    await p.evaluate(() => window.__qr(null));

    // ── 4) INGRESO TEMPORAL: sólo vale el QR de la credencial temporal; después, la foto de la INE ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    await p.click('.cap.tmpe');
    await p.waitForSelector('#lqr:not([hidden])');
    ok(/INGRESO TEMPORAL/.test(await p.textContent('#lqr .lqr-tit')), 'INGRESO TEMPORAL abre la cámara con su título');
    await p.evaluate(u => window.__qr(u), svgQR('00287'));
    await p.waitForFunction(() => /credencial de acceso \(ID 00287\)/.test(document.querySelector('#lqr .lqr-estado').textContent), null, { timeout: 6000 });
    ok(await p.isVisible('#lqr'), 'el QR de una credencial de acceso no vale como temporal: lo dice y sigue buscando');
    await p.evaluate(u => window.__qr(u), svgQR('CDU-0100'));
    await p.waitForSelector('#v-tmp:not([hidden])', { timeout: 6000 });
    ok(await p.inputValue('#tmp-cred') === 'CDU-0100', 'el QR «CDU-0100» abre la ventana con la credencial temporal');
    const JPG = Buffer.from(await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 640; c.height = 400; const x = c.getContext('2d');
      x.fillStyle = '#e9d8c3'; x.fillRect(0, 0, 640, 400); x.fillStyle = '#333'; x.font = '40px sans-serif'; x.fillText('INE (prueba)', 40, 200);
      return Array.from(atob(c.toDataURL('image/jpeg', 0.8).split(',')[1]), ch => ch.charCodeAt(0)); }));
    const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 4000 }), p.click('#tmp-foto')]);
    await fc.setFiles({ name: 'ine.jpg', mimeType: 'image/jpeg', buffer: JPG });
    for (let i = 0; i < 40 && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_temporales WHERE credencial='CDU-0100'") !== '1'; i++) await espera(250);
    ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', tipo, credencial, clave, identificacion) FROM accesos_temporales") === 'E|CDU-0100|CDU100|foto',
       'el ingreso temporal llega a CDU con su credencial «CDU-0100» y la foto de la INE se queda en el equipo');
    await p.evaluate(() => window.__qr(null));

    // ── 5) Lectura continua (equipo fijo): cada QR se registra solo, con su panel; mantener 2 s para salir ──
    await p.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 }).catch(() => {});
    ok(await p.isVisible('#tarjeta-fijo') && await p.isVisible('#btn-carril-ent'), 'con el lector de QR, la caseta ofrece la lectura continua (sin pedir la app)');
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    ok(await p.isVisible('#lqr [data-a=salir]') && await p.isHidden('#lqr [data-a=cancelar]'), 'la lectura continua se sale manteniendo el botón (no hay «Cancelar»)');
    // La pantalla no se apaga mientras lee; el navegador la suelta cuando la página se oculta: al volver se pide otra vez
    await p.waitForFunction(() => window.__wl.activas === 1, null, { timeout: 2000 }).catch(() => {});
    const pedidas0 = await p.evaluate(() => window.__wl.pedidas);
    await p.evaluate(async () => { await window.__wl.ultima.release(); document.dispatchEvent(new Event('visibilitychange')); });
    await p.waitForFunction(n => window.__wl.activas === 1 && window.__wl.pedidas === n + 1, pedidas0, { timeout: 2000 }).catch(() => {});
    ok(await p.evaluate(n => window.__wl.activas === 1 && window.__wl.pedidas === n + 1, pedidas0),
       'lectura continua: la pantalla no se apaga, y si el navegador la suelta (se ocultó la página) al volver se pide otra vez');
    const n0 = +sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE tipo='entrada'");
    await p.evaluate(u => window.__qr(u), svgQR('00412'));
    await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && /REGISTRADA/.test(x.textContent); }, null, { timeout: 8000 });
    const panel = await p.textContent('#lqr .lqr-panel');
    ok(/ENTRADA REGISTRADA/.test(panel) && /LUCIA FERNANDA OCHOA MIRELES/.test(panel), 'lectura continua: el panel dice ENTRADA REGISTRADA con el nombre');
    ok((await p.getAttribute('#lqr .lqr-panel', 'class')).includes('verde'), '…en verde');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_continua.png' });
    // Sin fotografía: la cámara pasa a tomarla (la ficha de la persona: fichas_pantalla_test.js); aquí «Ahora no» y sigue leyendo
    await p.waitForSelector('#lqr.modo-foto', { timeout: 6000 });
    ok(/Primera vez: mira a la cámara/.test(await p.textContent('#lqr .lqr-estado')), 'sin fotografía, la cámara le pide a la persona su foto («Primera vez: mira a la cámara…»)');
    await p.click('#lqr [data-a=foto-no]');
    await p.waitForFunction(() => !document.getElementById('lqr').classList.contains('modo-foto'));
    await espera(800);                               // la misma credencial sigue frente a la cámara: no se vuelve a registrar
    for (let i = 0; i < 20 && +sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE tipo='entrada'") < n0 + 1; i++) await espera(250);
    ok(+sql('ca_prueba_cdu', "SELECT COUNT(*) FROM accesos_registros WHERE tipo='entrada'") === n0 + 1, 'la misma credencial frente a la cámara se registra una sola vez');
    await p.evaluate(() => window.__qr(null)); await espera(400);
    await p.evaluate(u => window.__qr(u), svgQR('00287'));
    await p.waitForFunction(() => /YA REGISTRADA/.test(document.querySelector('#lqr .lqr-panel').textContent), null, { timeout: 8000 });
    ok(true, 'quien ya entró hace un momento por este equipo: «ENTRADA YA REGISTRADA»');
    await p.evaluate(() => window.__qr(null));
    // «Mantén para salir» con el dedo. En iPhone y iPad (Safari y Chrome), mantener el dedo empieza a seleccionar texto y el
    // sistema cancela el toque si la página no se quedó con él (touchstart sin preventDefault): el botón nunca llegaba a los
    // 3 s (lo reportó el usuario). Chromium no hace eso: aquí se imita a iPhone.
    const estilos = await p.evaluate(() => {
      const us = x => { const c = getComputedStyle(x); return c.userSelect || c.webkitUserSelect; };
      const bt = document.querySelector('#lqr [data-a=salir]');
      return { boton: us(bt), titulo: us(document.querySelector('#lqr .lqr-tit')), pagina: us(document.querySelector('h1')),
               campo: us(document.querySelector('#lqr .lqr-escribir input')), toque: getComputedStyle(bt).touchAction };
    });
    ok(estilos.boton === 'none' && estilos.titulo === 'none' && estilos.pagina === 'none' && estilos.toque === 'none',
       'con la cámara abierta no se puede seleccionar texto, ni el de la página de atrás, y el botón se queda con el toque (' + JSON.stringify(estilos) + ')');
    ok(estilos.campo !== 'none', '…salvo el campo para escribir el ID');
    await p.evaluate(() => {
      window.__ios = { cancelados: 0 };
      window.addEventListener('touchstart', e => {
        if (e.defaultPrevented) return;                  // la página se quedó con el toque: el sistema no hace nada
        const t = e.target;
        setTimeout(() => {
          const r = document.createRange(); r.selectNodeContents(document.querySelector('h1'));
          getSelection().removeAllRanges(); getSelection().addRange(r);
          t.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch', isPrimary: true }));
          window.__ios.cancelados++;
        }, 500);
      });
    });
    const caja = await p.locator('#lqr [data-a=salir]').boundingBox();
    const cdp = await p.context().newCDPSession(p);
    const dedo = tipo => cdp.send('Input.dispatchTouchEvent', { type: tipo, touchPoints: tipo === 'touchEnd' ? [] : [{ x: caja.x + caja.width / 2, y: caja.y + caja.height / 2 }] });
    await dedo('touchStart'); await espera(1200);
    const durante = await p.textContent('#lqr [data-a=salir]');
    await dedo('touchEnd'); await espera(200);
    ok(await p.isVisible('#lqr') && /Sigue presionando/.test(durante), 'con el dedo: mientras se mantiene dice «Sigue presionando…» (como la app) y soltar antes de 2 s no sale');
    ok(/Para salir, mantén presionado/.test(await p.textContent('#lqr .lqr-estado')) && /^Mantén para salir$/.test((await p.textContent('#lqr [data-a=salir]')).trim()),
       '…y la cámara dice cómo se sale');
    await dedo('touchStart');
    const salio = await p.waitForSelector('#lqr', { state: 'hidden', timeout: 4500 }).then(() => true, () => false);
    await dedo('touchEnd');
    const ios = await p.evaluate(() => ({ cancelados: window.__ios.cancelados, seleccion: String(getSelection()) }));
    ok(salio && ios.cancelados === 0 && ios.seleccion === '',
       'mantener el dedo 2 s sale de la cámara aunque sea un iPhone: el sistema no cancela el toque ni selecciona texto (' + JSON.stringify(ios) + ')');
    ok(await p.isVisible('#fijo-elegir'), '…y se vuelve a elegir entrada o salida');
    ok(await p.evaluate(() => !document.documentElement.classList.contains('lqr-abierto') && getComputedStyle(document.querySelector('h1')).userSelect !== 'none'),
       'fuera de la cámara, el texto de la página se puede seleccionar como siempre');
    ok(await p.evaluate(() => window.__wl.activas === 0), '…y la pantalla ya se puede apagar');
    // Con el ratón (una computadora), igual
    await p.click('#btn-carril-ent');
    await p.waitForSelector('#lqr:not([hidden])');
    const caja2 = await p.locator('#lqr [data-a=salir]').boundingBox();
    await p.mouse.move(caja2.x + caja2.width / 2, caja2.y + caja2.height / 2);
    await p.mouse.down(); await espera(1200); await p.mouse.up();
    ok(await p.isVisible('#lqr'), 'con el ratón: soltar antes de 2 s no sale');
    await p.mouse.down(); await espera(2400); await p.mouse.up();
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
    ok(await p.isVisible('#fijo-elegir'), 'mantener 2 s: sale de la cámara y se vuelve a elegir entrada o salida');
    ok(await p.evaluate(() => window.__cam.abiertas) >= 5, 'la cámara se abrió para cada lectura (' + await p.evaluate(() => window.__cam.abiertas) + ' veces)');

    // ── 6) Los datos de cada planta en el navegador: CDU con su prefijo, ATC como siempre ──
    const datos = await p.evaluate(async () => {
      const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i));
      const dbs = indexedDB.databases ? (await indexedDB.databases()).map(d => d.name) : [];
      return { ks, dbs };
    });
    ok(datos.ks.includes('ca_cdu_sesion') && !datos.ks.includes('ca_sesion') && datos.ks.every(k => !/^ca_(?!cdu_)/.test(k)),
       'en CDU todo lo guardado lleva «ca_cdu_» (' + datos.ks.filter(k => /^ca/.test(k)).slice(0, 6).join(', ') + '…)');
    ok(datos.dbs.includes('ca_cdu_accesos') && !datos.dbs.includes('ca_accesos'), 'la cola y las fotos de CDU van en su propia base del navegador («ca_cdu_accesos»)');
    await p.context().close();

    // ── 7) Un mismo navegador con las dos plantas: cada una con su sesión ──
    const ctx2 = await b.newContext({ viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' });
    await ctx2.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses('admin', { rol: 'ADMIN' }));
    const q = await ctx2.newPage();
    q.on('pageerror', e => console.log('  [error de la página] ' + e.message));
    await q.goto(CDU + 'index.html');
    await q.waitForFunction(() => !document.getElementById('dentro').hidden);
    ok((await q.textContent('h1')).includes('Planta CDU'), 'el menú de CDU dice «Planta CDU»');
    await q.click('#b-salir');
    await q.waitForURL(/controlaccesos-cdu\/login\.html/);
    const ks2 = await q.evaluate(() => { const ks = []; for (let i = 0; i < localStorage.length; i++) ks.push(localStorage.key(i)); return ks; });
    ok(!ks2.includes('ca_cdu_sesion') && ks2.includes('ca_sesion'), 'cerrar sesión en CDU no cierra la de ATC');
    ok(await q.$('#otras-plantas') === null && /Planta CDU/.test(await q.textContent('h1')), 'el inicio de sesión de CDU dice «Planta CDU» y no pregunta de qué planta eres (la cuenta lo dice)');
    await q.goto(ATC + 'index.html');
    await q.waitForFunction(() => !document.getElementById('dentro').hidden);
    ok((await q.textContent('h1')).includes('Planta ATC'), 'la sesión de ATC sigue y su menú dice «Planta ATC»');
    ok(await q.evaluate(() => CA_PLANTA.lector === 'ocr' && !window.jsQR), 'ATC no carga el lector de QR');
    await ctx2.close();

    // ── 8) La app abre ATC; la cuenta dice la planta: una de CDU entra directo a CDU y la tableta se queda en CDU ──
    const t = await equipo(b, ATC, null, { app: true });
    await t.goto(ATC + 'login.html');
    ok(t.url().includes('/controlaccesos/login.html'), 'una tableta nueva abre ATC (como siempre)');
    await t.waitForSelector('#f-login:not([hidden])');
    await t.fill('#usuario', 'cdu.caseta'); await t.fill('#password', 'clave-cdu-123');
    await t.click('#b-login');
    await t.waitForURL(/controlaccesos-cdu\/accesos\.html/);
    ok(await t.evaluate(() => localStorage.getItem('caeq_planta')) === 'cdu', 'con una cuenta de CDU entra directo a CDU (sin elegir) y la tableta queda de CDU');
    await t.goto(ATC + 'accesos.html');                 // la app siempre abre ATC…
    await t.waitForURL(/controlaccesos-cdu\/accesos\.html/);
    ok(true, '…y la página de ATC se cambia sola a la de CDU');
    await t.waitForFunction(() => window.CA_PLANTA && CA_PLANTA.clave === 'cdu' && document.getElementById('sub-usuario').textContent.length > 0);
    ok(/CASETA CDU/i.test(await t.textContent('#sub-usuario')), 'con la sesión de CDU');
    // Una cuenta de ATC en esa tableta: entra a ATC y la tableta vuelve a ser de ATC
    await t.evaluate(() => localStorage.removeItem('ca_sesion'));
    await t.goto(CDU + 'login.html');
    await t.waitForSelector('#f-login:not([hidden])');
    await t.fill('#usuario', 'atc.caseta'); await t.fill('#password', 'clave-atc-123');
    await t.click('#b-login');
    await t.waitForURL(/\/controlaccesos\/accesos\.html/);
    ok(await t.evaluate(() => localStorage.getItem('caeq_planta')) === 'atc', '…y al entrar con una cuenta de ATC la tableta vuelve a ser de ATC');
    await t.goto(ATC + 'accesos.html'); await espera(800);
    ok(t.url().includes('/controlaccesos/accesos.html'), '…y la app ya abre ATC sin cambiarse');
    await t.context().close();
    const n = await equipo(b, ATC, null);             // en una computadora no se cambia sola
    await n.addInitScript(() => localStorage.setItem('caeq_planta', 'cdu'));
    await n.goto(ATC + 'login.html');
    await espera(600);
    ok(n.url().includes('/controlaccesos/login.html'), 'fuera de la app (una computadora) cada planta se abre por su dirección');
    await n.context().close();

    // ── 9) Servicio médico de CDU: escanear el QR ──
    const m = await equipo(b, CDU, ses('medico', { rol: 'MEDICO' }));
    await m.goto(CDU + 'medico.html');
    await m.waitForSelector('#b-escanear:not([hidden])');
    await m.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await m.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 2; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(await m.isHidden('#nota-app'), 'el servicio médico de CDU no pide instalar otra versión de la app');
    await m.click('#b-escanear');
    await m.waitForSelector('#lqr:not([hidden])');
    await m.evaluate(u => window.__qr(u), svgQR('00412'));
    await m.waitForSelector('#lqr', { state: 'hidden', timeout: 6000 });
    await m.waitForFunction(() => /LUCIA FERNANDA OCHOA MIRELES/.test(document.body.innerText), null, { timeout: 5000 });
    ok(true, 'el servicio médico de CDU identifica a la persona por el QR de su credencial');
    await m.context().close();

    // ── 10) Imprimir los QR (Personal y permisos → Imprimir QR): lo que se imprime se lee igual ──
    const leerEtiquetas = pg => pg.evaluate(async () => {
      const salida = [];
      for (const e of document.querySelectorAll('#hoja .etq')) {
        const svg = new XMLSerializer().serializeToString(e.querySelector('svg')).replace('<svg ', '<svg width="400" height="400" ');
        const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
        const c = document.createElement('canvas'); c.width = 400; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 400); g.drawImage(img, 0, 0, 400, 400);
        const d = g.getImageData(0, 0, 400, 400), r = window.jsQR(d.data, 400, 400);
        salida.push({ qr: e.dataset.qr, leido: r && r.data, txt: e.innerText.replace(/\s+/g, ' ').trim() });
      }
      return salida;
    });
    // (la sesión de admin de CDU se cerró en el paso 7: aquí, el administrador de la planta)
    const a = await equipo(b, CDU, ses('planta', { rol: 'PLANTA' }), { escritorio: true });
    await a.goto(CDU + 'personal.html');
    await a.waitForSelector('#b-qr:not([hidden])');
    ok(true, 'en CDU, «Personal y permisos» tiene el botón «Imprimir QR»');
    await a.click('#b-qr');
    await a.waitForURL(/controlaccesos-cdu\/qr\.html/);
    await a.waitForFunction(() => document.getElementById('empresa').options.length > 1);
    await a.click('#b-preparar');
    await a.waitForFunction(() => /etiquetas? listas?/.test(document.getElementById('estado').textContent));
    await a.addScriptTag({ url: CDU + 'js/qr/jsQR.min.js' });
    var et = await leerEtiquetas(a);
    ok(et.length === 2 && et.every(x => x.leido === x.qr) && et[0].qr === 'AVBA-0287' && /AVBA-0287/.test(et[0].txt) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(et[0].txt) && /CONSTRUCTORA DEL NORTE/.test(et[0].txt),
       'la hoja de todo el personal: una etiqueta por persona, con su nombre y empresa; cada QR trae el número como va en el carnet de ingreso («AVBA-0287») y se lee (' + et.map(x => x.leido).join(', ') + ')');
    await a.screenshot({ path: 'tests/referencia/pantalla/cdu_imprimir.png', fullPage: true });
    await a.check('input[name=tam][value=vertical]');
    await a.click('#b-preparar');
    await a.waitForFunction(() => /etiquetas listas/.test(document.getElementById('estado').textContent) && document.querySelectorAll('#hoja .etq.vertical').length === 2);
    et = await leerEtiquetas(a);
    ok(et.length === 2 && et.every(x => x.leido === x.qr), 'el tamaño para el reverso de la credencial también se lee');
    await a.screenshot({ path: 'tests/referencia/pantalla/cdu_imprimir_vertical.png', fullPage: true });
    await a.check('input[name=tam][value=""]');
    await a.check('#opciones input[value=ids]');
    await a.fill('#ids', '412, 99999');
    await a.click('#b-preparar');
    await a.waitForFunction(() => /etiqueta lista/.test(document.getElementById('estado').textContent));
    et = await leerEtiquetas(a);
    ok(et.length === 1 && et[0].leido === 'AVBA-0412' && /No están en la base.*99999/.test(await a.textContent('#no-estan')), 'por IDs: los que están, y avisa de los que no');
    await a.check('#opciones input[value=temporales]');
    await a.fill('#t-desde', '1'); await a.fill('#t-hasta', '3'); await a.selectOption('#t-dig', '3');
    await a.click('#b-preparar');
    await a.waitForFunction(() => /3 etiquetas listas/.test(document.getElementById('estado').textContent));
    et = await leerEtiquetas(a);
    ok(et.map(x => x.leido).join(',') === 'CDU-001,CDU-002,CDU-003' && /CREDENCIAL TEMPORAL/.test(et[0].txt), 'credenciales temporales: CDU-001 a CDU-003, cada QR se lee con su número');
    // Y el QR impreso de una credencial temporal sirve en la caseta: INGRESO TEMPORAL lo toma
    const qrTmp = await a.evaluate(() => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(document.querySelector('#hoja .etq svg')).replace('<svg ', '<svg width="300" height="300" ')));
    await a.context().close();
    const g2 = await equipo(b, CDU, ses('punto3', { turno: 'D' }));
    await g2.goto(CDU + 'accesos.html');
    await g2.waitForFunction(() => !!window.jsQR, null, { timeout: 8000 });
    await g2.click('.cap.tmpe');
    await g2.waitForSelector('#lqr:not([hidden])');
    await g2.evaluate(u => window.__qr(u), qrTmp);
    await g2.waitForSelector('#v-tmp:not([hidden])', { timeout: 6000 });
    ok(await g2.inputValue('#tmp-cred') === 'CDU-001', 'la etiqueta impresa de la credencial temporal se lee en la caseta (CDU-001)');
    await g2.context().close();
    const a2 = await equipo(b, ATC, ses('admin', { rol: 'ADMIN' }), { escritorio: true });
    await a2.goto(ATC + 'personal.html');
    await a2.waitForSelector('#todo:not([hidden])');
    ok(await a2.isHidden('#b-qr'), 'en ATC (lee la credencial con la app) no aparece «Imprimir QR»');
    await a2.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
