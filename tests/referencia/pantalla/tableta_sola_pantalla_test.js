// La entrada continua con la tableta SOLA (CDU, QR). Pedido del usuario: «necesito que exista una entrada continua para que cuando
// la tablet se quede sola, ellos mismos puedan ir haciendo su registro. Es tomar QR, tomar la foto, y las nuevas veces que intenten
// ingresar, muestre la primera foto que se le tomó para que la persona pueda hacer el comparativo. Toda la pantalla debe aparecer en
// verde si está autorizado, en amarillo si tenemos alguna observación, o en rojo si está vetado».
// Una cuenta de equipo fijo («Siempre ENTRADA») en una tableta de CDU: la cámara se abre sola y cada quien pasa su QR.
//  1) La primera vez: TODA la pantalla en verde, «Primera vez…», y la cámara toma la foto sola (cuenta 3, 2, 1) y la guarda sola.
//  2) La siguiente vez: verde, con la foto registrada en grande junto a la cámara en vivo («Foto registrada» / «Ahora»).
//  3) Con la foto que tomó otra tableta: la del equipo al momento y, con señal, la completa del servidor.
//  4) Con una observación: TODA la pantalla en amarillo, con la observación. 5) Vetado: en rojo, «ACCESO NEGADO» (no se registra).
//  6) Tocar la pantalla verde la quita antes; la roja no.  7) Si alguien sale de la cámara, el equipo fijo vuelve a leer solo.
// Contra las dos plantas (tests/referencia/plantas.sh). La cámara se simula: un lienzo con una persona dibujada y el QR que enseña.
// Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(CDU + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const hoy = execSync("php -r 'date_default_timezone_set(\"America/Mexico_City\"); echo date(\"Y-m-d\");'").toString().trim();
const VERDE = 'rgb(22, 115, 58)', AMARILLO = 'rgb(246, 192, 38)', ROJO = 'rgb(179, 38, 30)';

/* La cámara de la tableta, simulada: una persona frente a ella (cabeza y hombros) y, cuando la enseña, el QR de su credencial */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null, abiertas: 0 };
  (function pinta() {
    g.fillStyle = '#c9d3dc'; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#2f4f7f'; g.beginPath(); g.ellipse(640, 760, 330, 230, 0, 0, Math.PI * 2); g.fill();          // hombros
    g.fillStyle = '#c68e64'; g.beginPath(); g.ellipse(640, 330, 118, 150, 0, 0, Math.PI * 2); g.fill();          // cara
    g.fillStyle = '#2b1d14'; g.beginPath(); g.ellipse(640, 220, 125, 70, 0, Math.PI, Math.PI * 2); g.fill();     // pelo
    g.fillStyle = '#1b1b1b'; [596, 684].forEach(x => { g.beginPath(); g.arc(x, 320, 11, 0, Math.PI * 2); g.fill(); });
    g.strokeStyle = '#6b3a2a'; g.lineWidth = 7; g.beginPath(); g.arc(640, 380, 42, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { window.__cam.abiertas++; return lienzo.captureStream(15); };
}
// Una foto de cara (como la que tomó otra tableta), en JPEG
const caraJpg = () => Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(360,480); imagefill($i,0,0,imagecolorallocate($i,214,222,230));
  imagefilledellipse($i,180,520,420,300,imagecolorallocate($i,120,40,40)); imagefilledellipse($i,180,210,190,240,imagecolorallocate($i,198,142,100));
  imagefilledarc($i,180,140,200,110,180,360,imagecolorallocate($i,40,30,20),IMG_ARC_PIE); imagefilledellipse($i,145,200,18,18,0); imagefilledellipse($i,215,200,18,18,0);
  ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
async function subirFoto(codigo, uid) {
  const fd = new FormData(); fd.append('action', 'PERSONA_FOTO'); fd.append('uid', uid); fd.append('codigo', codigo);
  fd.append('foto', new Blob([caraJpg()], { type: 'image/jpeg' }), 'f.jpg');
  return (await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json()).status;
}
/** El resultado a pantalla completa: su color, si cubre toda la pantalla, su texto y sus fotos */
const panel = p => p.evaluate(() => {
  const x = document.querySelector('#lqr .lqr-panel'); if (!x || x.hidden) return null;
  const r = x.getBoundingClientRect(), img = x.querySelector('.lqr-p-foto'), vivo = x.querySelector('.lqr-p-vivo');
  return { color: getComputedStyle(x).backgroundColor, clase: x.className, texto: x.textContent.replace(/\s+/g, ' '),
           completa: r.left <= 0 && r.top <= 0 && r.right >= innerWidth && r.bottom >= innerHeight,
           foto: img ? img.getAttribute('src') : '', fotoVisible: !!img && img.getBoundingClientRect().width > 150,
           vivo: !!vivo && !!vivo.srcObject && vivo.getBoundingClientRect().width > 150, figuras: [...x.querySelectorAll('figcaption')].map(f => f.textContent) };
});
const esperaPanel = (p, re, ms = 9000) => p.waitForFunction(re => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden && new RegExp(re).test(x.textContent); }, re, { timeout: ms });

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de CDU: cuatro personas inventadas ──
    for (const [codigo, nombre, empresa] of [['00301', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEL NORTE'], ['00302', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL BAJIO'],
                                             ['00303', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS INDUSTRIALES'], ['00304', 'JORGE ALBERTO CANTU SALAZAR', 'CONSTRUCTORA DEL NORTE']])
      ok((await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa, cargo: 'AYUDANTE' })).status === 'success', 'en la base de CDU: ' + nombre);
    ok(await subirFoto('00304', 'fp-tableta-304') === 'success' && await subirFoto('00303', 'fp-tableta-303') === 'success', 'otra tableta ya les tomó su foto a 00304 y a 00303');
    let r = await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: 'obs-tableta-302', codigo: '00302', articulos: 'CASQUILLO', comentario: 'Botas con casquillo metálico', capturado: hoy + ' 06:00:00', origen: 'tarjeta' });
    ok(r.status === 'success', '00302 tiene una observación (calzado con casquillo metálico)');
    r = await post('VETO_AGREGAR', 'tok-admin', { codigo: '00303', motivo: 'Agresión a un guardia' });
    ok(r.status === 'success', '00303 está vetada');

    // ── La tableta: la cuenta del equipo fijo de ENTRADA (sin turno) ──
    const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
    await ctx.route(/action=ACCESOS_TARJETA_REGLAS/, async rt => {        // que la misma persona pueda volver a pasar a los 2 s
      const resp = await rt.fetch(); const j = await resp.json(); if (j && j.reglas) j.reglas.repetirSeg = 2; await rt.fulfill({ response: resp, json: j });
    });
    await ctx.addInitScript(s => {
      if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
      window.CA_FIJO_VUELVE_MS = 3000;                                    // (la tableta vuelve a leer sola al minuto: aquí, a los 3 s)
    }, { token: 'tok-fijo.entrada', rol: 'ACCESOS', usuario: 'fijo.entrada', nombre: 'EQUIPO FIJO ENTRADA', turno: '', modo: 'E', llave_envio: llave('fijo.entrada') });
    await ctx.addInitScript(camara);
    const p = await ctx.newPage();
    p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    p.on('dialog', d => d.accept());
    await p.goto(CDU + 'accesos.html');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 15000 });
    ok(/ENTRADA/.test(await p.textContent('#lqr .lqr-tit')) && /Acerca el QR de tu credencial/.test(await p.textContent('#lqr .lqr-sub')),
       'la tableta del equipo fijo abre sola la cámara de ENTRADA y le habla a la persona («Acerca el QR de tu credencial…»)');
    await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total === 4; } catch (e) { return false; } }, null, { timeout: 10000 });
    await p.waitForFunction(() => { try { const f = JSON.parse(localStorage.getItem('ca_accesos_fichas') || 'null'); return f && f.vetos && f.vetos.length === 1 && f.fotos && f.fotos['304'] > 0; } catch (e) { return false; } }, null, { timeout: 15000 });
    await p.waitForFunction(() => { try { const o = JSON.parse(localStorage.getItem('ca_accesos_obs') || 'null'); return o && JSON.stringify(o).includes('00302'); } catch (e) { return false; } }, null, { timeout: 15000 });
    ok(true, 'el equipo tiene la base, los vetos, las fotos y las observaciones');

    // ── 1) La primera vez: toda la pantalla verde y la foto se toma sola ──
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0301'));
    await esperaPanel(p, 'ENTRADA REGISTRADA');
    let x = await panel(p);
    ok(x.completa && x.color === VERDE, 'la primera vez: TODA la pantalla en verde (' + x.color + ')');
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(x.texto) && /CONSTRUCTORA DEL NORTE/.test(x.texto) && /Primera vez: en un momento la cámara te toma tu foto/.test(x.texto) && !x.foto,
       '…con su nombre, su empresa y «Primera vez: en un momento la cámara te toma tu foto» (todavía no tiene foto)');
    await p.evaluate(() => window.__qr(null));                            // baja su credencial y mira a la cámara
    await p.waitForSelector('#lqr.modo-foto', { timeout: 6000 });
    ok(/Primera vez: mira a la cámara, la foto se toma sola en 3…/.test(await p.textContent('#lqr .lqr-estado')) && (await p.textContent('#lqr .lqr-cuenta')) === '3',
       'la cámara pasa sola a la foto (el óvalo) y cuenta en grande: «…la foto se toma sola en 3…»');
    await p.screenshot({ path: 'tests/referencia/pantalla/tableta_sola_cuenta.png' });
    const t0 = Date.now();
    await p.waitForSelector('#lqr.congelada', { timeout: 6000 });
    ok((Date.now() - t0) > 1500 && await p.isHidden('#lqr .lqr-cuenta'), 'a los 3 s toma la foto sola, sin tocar nada (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    ok(/Se guarda sola/.test(await p.textContent('#lqr .lqr-estado')) && await p.isVisible('#lqr [data-a=foto-repetir]'), '…y la enseña: «Se guarda sola…» o «Repetir»');
    await esperaPanel(p, 'FOTO GUARDADA', 8000);
    x = await panel(p);
    ok(x.completa && x.color === VERDE && x.foto.startsWith('data:image/jpeg') && x.vivo && x.figuras.join('|') === 'Foto registrada|Ahora',
       'se guarda sola: «✔ FOTO GUARDADA» en verde, con la foto tomada junto a la cámara en vivo');
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='301' AND vigente=1") === '1'), 'su foto llega al servidor (una sola vez)');

    // ── 2) La siguiente vez: su foto registrada en grande junto a la cámara, para comparar ──
    await p.click('#lqr .lqr-panel');                                     // tocar la pantalla verde la quita
    ok(await p.evaluate(() => document.querySelector('#lqr .lqr-panel').hidden), 'tocar la pantalla verde la quita y vuelve la cámara');
    await espera(2200);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0301'));
    await esperaPanel(p, 'ENTRADA REGISTRADA');
    x = await panel(p);
    ok(x.completa && x.color === VERDE && x.fotoVisible && x.vivo && x.figuras.join('|') === 'Foto registrada|Ahora' && !/Primera vez/.test(x.texto),
       'la siguiente vez: verde, con la PRIMERA foto que se le tomó en grande junto a la cámara en vivo («Foto registrada» y «Ahora»)');
    await p.evaluate(() => window.__qr(null));
    await p.screenshot({ path: 'tests/referencia/pantalla/tableta_sola_verde.png' });
    ok(+sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00301' AND tipo='entrada'") >= 1, 'sus entradas se registran en CDU');

    // ── 3) Con la foto que tomó otra tableta: la del equipo y, con señal, la completa ──
    await espera(600);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0304'));
    await esperaPanel(p, 'JORGE ALBERTO CANTU SALAZAR');
    x = await panel(p);
    ok(x.color === VERDE && x.fotoVisible && x.vivo, '00304 (foto de otra tableta): verde, con su foto y la cámara');
    await p.waitForFunction(() => { const i = document.querySelector('#lqr .lqr-p-foto'); return i && /tipo=persona_foto/.test(i.src) && !/[?&]m=1/.test(i.src); }, null, { timeout: 6000 }).catch(() => {});
    ok(await p.evaluate(() => { const i = document.querySelector('#lqr .lqr-p-foto'); return /tipo=persona_foto/.test(i.src) && !/[?&]m=1/.test(i.src) && i.naturalWidth >= 300; }),
       '…con señal se cambia sola por la completa del servidor (más nítida en grande)');
    await p.evaluate(() => window.__qr(null));

    // ── 4) Con una observación: toda la pantalla en amarillo ──
    await espera(600);
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0302'));
    await esperaPanel(p, 'LUCIA FERNANDA OCHOA MIRELES');
    x = await panel(p);
    ok(x.completa && x.color === AMARILLO && /ENTRADA REGISTRADA/.test(x.texto) && /OBSERVACI/.test(x.texto) && /CASQUILLO/i.test(x.texto),
       'con una observación: TODA la pantalla en amarillo, con la observación (' + x.color + ')');
    await p.screenshot({ path: 'tests/referencia/pantalla/tableta_sola_amarillo.png' });
    await p.evaluate(() => window.__qr(null));
    // (la primera vez también se le toma su foto: aquí «Ahora no»)
    await p.waitForSelector('#lqr.modo-foto', { timeout: 8000 });
    await p.click('#lqr [data-a=foto-no]');
    await p.waitForFunction(() => !document.getElementById('lqr').classList.contains('modo-foto'));
    ok(sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='302'") === '0', '«Ahora no» salta la foto (se le pide la próxima vez)');

    // ── 5) Vetado: toda la pantalla en rojo, «ACCESO NEGADO», no se registra su entrada; tocarla no la quita ──
    await espera(600);
    const antes = sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00303'");
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0303'));
    await esperaPanel(p, 'ACCESO NEGADO');
    x = await panel(p);
    ok(x.completa && x.color === ROJO && /NORMA ISELA TREVI/.test(x.texto) && /Agresión a un guardia/.test(x.texto) && x.fotoVisible && x.vivo,
       'vetada: TODA la pantalla en rojo, «ACCESO NEGADO», el motivo y su foto junto a la cámara (' + x.color + ')');
    await p.screenshot({ path: 'tests/referencia/pantalla/tableta_sola_rojo.png' });
    await p.click('#lqr .lqr-panel');
    ok(!(await p.evaluate(() => document.querySelector('#lqr .lqr-panel').hidden)), 'tocar la pantalla roja no la quita (se queda su tiempo)');
    await p.evaluate(() => window.__qr(null));
    await espera(1500);
    ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00303'") === antes, '…y su entrada no se registra');

    // ── 6) Si alguien sale de la cámara, el equipo fijo vuelve a leer solo ──
    await p.waitForFunction(() => document.querySelector('#lqr .lqr-panel').hidden, null, { timeout: 10000 });
    const caja = await p.locator('#lqr [data-a=salir]').boundingBox();
    await p.mouse.move(caja.x + caja.width / 2, caja.y + caja.height / 2);
    await p.mouse.down(); await espera(3400); await p.mouse.up();
    await p.waitForSelector('#lqr', { state: 'hidden', timeout: 3000 });
    ok(/Vuelve a leer sola en \d+ s/.test(await p.textContent('#fijo-estado')), 'alguien salió de la cámara: «Vuelve a leer sola en … s»');
    await p.waitForSelector('#lqr:not([hidden])', { timeout: 8000 });
    ok(/ENTRADA/.test(await p.textContent('#lqr .lqr-tit')), '…y vuelve a abrir la cámara sola: la tableta no se queda parada');
    await p.evaluate(u => window.__qr(u), svgQR('AVBA-0304'));
    await esperaPanel(p, 'JORGE ALBERTO CANTU SALAZAR');
    ok(true, '…y sigue registrando');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
