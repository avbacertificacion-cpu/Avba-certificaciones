// Quitar la fotografía de una persona desde «Personal y permisos» (CDU: la ficha de la persona; personal.html + api/Personal.php
// ficha + PERSONA_FOTO_QUITAR). Pedido del usuario: «Para personal y permisos en esa área, necesito que al buscar a una persona y
// seleccionarla, permita eliminar la fotografía que tiene, y la próxima vez que vuelva a escanear, iniciar el proceso desde cero para
// tener una fotografía mejor».
//   · La caseta tiene su foto: al leer su credencial la enseña (no pide otra).
//   · Administración busca a la persona en «Personal y permisos», la abre, ve su fotografía y «Quitar la fotografía».
//   · La siguiente lectura en la caseta pide la foto desde cero («Primera vez…»), y la nueva queda como su fotografía.
//   · El administrador de la planta también puede; ATC no enseña la sección.
// Contra las dos plantas (tests/referencia/plantas.sh), con la cámara simulada. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const BASE = 'http://localhost:8796/';
const CDU = BASE + 'controlaccesos-cdu/';
const ATC = BASE + 'controlaccesos/';
const A = CDU + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ROL = { admin: 'ADMIN', planta: 'PLANTA' };
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: ROL[u] || 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) }, extra || {});
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const post = async (url, accion, tok, payload = {}) => (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                          body: JSON.stringify({ action: accion, payload }) })).json();
const jpg = execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,90,120,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString();
const fotoDe = async (url, codigo, uid) => {
  const fd = new FormData();
  for (const [c, v] of Object.entries({ action: 'PERSONA_FOTO', uid, codigo, capturado: `${hoy} 05:40:00` })) fd.append(c, v);
  fd.append('foto', new Blob([Buffer.from(jpg, 'base64')], { type: 'image/jpeg' }), 'f.jpg');
  return (await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer tok-punto2' }, body: fd })).json();
};

function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 1280; lienzo.height = 720;
  const g = lienzo.getContext('2d');
  window.__cam = { img: null };
  (function pinta() {
    g.fillStyle = '#6d7480'; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#e8c2a0'; g.beginPath(); g.ellipse(640, 330, 150, 200, 0, 0, Math.PI * 2); g.fill();     // «una cara»
    const i = window.__cam.img;
    if (i) { const s = 300; g.fillStyle = '#fff'; g.fillRect(640 - s / 2 - 24, 360 - s / 2 - 24, s + 48, s + 48); g.drawImage(i, 640 - s / 2, 360 - s / 2, s, s); }
    setTimeout(pinta, 50);
  })();
  window.__qr = url => new Promise(ok => {
    if (!url) { window.__cam.img = null; ok(); return; }
    const i = new Image(); i.onload = () => { window.__cam.img = i; ok(); }; i.src = url;
  });
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(15);
}
async function equipo(b, s, clave, op = {}) {
  const ctx = await b.newContext(op.escritorio ? { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' }
    : { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave || 'ca_cdu_sesion', s]);
  await ctx.addInitScript(camara);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogo = d.message(); d.accept(); });
  return p;
}
async function leerEntrada(p, id) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (!h.hidden) h.click(); });
  await p.click('.cap.ent');
  await p.waitForSelector('#lqr:not([hidden])');
  await p.evaluate(u => window.__qr(u), svgQR(id));
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
  await p.evaluate(() => window.__qr(null));
  return (await p.textContent('#hecho')).replace(/\s+/g, ' ');
}
/** Busca a la persona en «Personal y permisos» (por su nombre) y la abre tocando su renglón */
async function abrirEnPersonal(p, texto) {
  await p.fill('#q', texto);
  await p.waitForFunction(t => [...document.querySelectorAll('.per')].some(x => x.textContent.includes(t)), texto, { timeout: 8000 });
  await p.locator('.per', { hasText: texto }).first().click();
  await p.waitForSelector('#v-per:not([hidden])');
}

(async () => {
  const b = await chromium.launch();
  try {
    // La base de CDU (inventada) y su fotografía (la tomó otra tableta)
    await post(A, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
    await post(A, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'MONTAJES DEL BAJIO' });
    let r = await fotoDe(A, '00287', 'fp-0000000001');
    ok(r.status === 'success', 'RAMIRO ya tiene su fotografía (la tomó otra tableta)');
    r = await fotoDe(A, '00412', 'fp-0000000002');
    ok(r.status === 'success', 'LUCIA también');

    // ── 1) La caseta tiene su foto: al leer su credencial la enseña y no pide otra ──
    const c = await equipo(b, ses('punto1', { turno: 'D' }));
    await c.goto(CDU + 'accesos.html');
    await c.waitForFunction(() => !!window.CA_LECTOR_QR, null, { timeout: 10000 });
    await c.waitForFunction(() => { try { return JSON.parse(localStorage.getItem('ca_padron') || 'null').total === 2; } catch (e) { return false; } }, null, { timeout: 10000 });
    let h = await leerEntrada(c, '00287');
    ok(/ENTRADA REGISTRADA/.test(h) && /Verifica que sea la persona/.test(h) && !/Primera vez/.test(h), 'la caseta enseña la foto de RAMIRO y no pide otra');

    // ── 2) «Personal y permisos»: buscar a RAMIRO, abrirlo, ver su fotografía y quitarla ──
    const adm = await equipo(b, ses('admin'), 'ca_cdu_sesion', { escritorio: true });
    await adm.goto(CDU + 'personal.html');
    await abrirEnPersonal(adm, 'RAMIRO ESTEBAN');
    await adm.waitForSelector('#sec-foto:not([hidden]) .foto-per img', { timeout: 8000 });
    const cargo = await adm.waitForFunction(() => { const i = document.querySelector('#sec-foto img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).then(() => true, () => false);
    ok(cargo, 'al abrir a RAMIRO se ve su fotografía (la de la caseta)');
    const txt = (await adm.textContent('#sec-foto')).replace(/\s+/g, ' ');
    ok(/Tomada el/.test(txt) && /PUNTO 2/.test(txt) && await adm.isVisible('#b-quitar-foto'), '…con cuándo y quién la tomó, y «Quitar la fotografía»: ' + txt.slice(0, 140));
    await adm.screenshot({ path: 'tests/referencia/pantalla/personal_foto.png' });
    await adm.click('#sec-foto img');
    await adm.waitForSelector('#v-foto:not([hidden])');
    ok(/tipo=persona_foto/.test(await adm.getAttribute('#foto-grande', 'src')), 'tocarla la abre en grande');
    await adm.click('#v-foto [data-cerrar]');
    await adm.click('#b-quitar-foto');
    ok(/Quitar la fotografía de RAMIRO ESTEBAN VILLARREAL DUARTE/.test(adm.__dialogo || '') && /le tomará una nueva/.test(adm.__dialogo || ''), 'pregunta antes de quitarla: «' + (adm.__dialogo || '').split('\n')[0] + '»');
    ok(await hasta(async () => /Se quitó la fotografía/.test(await adm.textContent('#toast'))), 'aviso: «Se quitó la fotografía: la caseta pedirá otra…»');
    ok(await hasta(() => adm.isVisible('#per-sin-foto')), 'la ficha ya dice «Sin fotografía: la caseta se la toma la próxima vez que pase su credencial»');
    ok(sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='287' AND vigente=1") === '0' && sql("SELECT quitada_por FROM personal_fotos WHERE clave='287'") !== '',
       'en el servidor ya no tiene fotografía vigente (queda en el historial, con quién la quitó)');
    await adm.screenshot({ path: 'tests/referencia/pantalla/personal_foto_quitada.png' });

    // ── 3) La siguiente lectura en la caseta empieza desde cero: le pide (o le toma) su fotografía, como la primera vez ──
    await espera(1600);                                  // (otra lectura de la misma persona, no «ya registrada» del mismo segundo)
    h = await leerEntrada(c, '00287');
    ok(/Primera vez/.test(h) && !/Verifica que sea la persona/.test(h), 'la siguiente lectura en la caseta empieza desde cero: «' + (h.match(/📷[^·]*?(fotografía|foto)/) || [''])[0] + '»');
    if (await c.isVisible('#hecho [data-foto-per]')) {          // (con los botones: «Tomar su fotografía»)
      await c.click('#hecho [data-foto-per]');
      await c.waitForSelector('#lqr.modo-foto:not([hidden])');
      // (como una persona: «Tomar foto» cuando la cámara ya tiene imagen; antes no hace nada —«La cámara todavía no está lista»—
      //  y la prueba fallaba a veces si el equipo estaba ocupado)
      await c.waitForFunction(() => { const v = document.querySelector('#lqr video'); return !!v && v.videoWidth > 0; }, null, { timeout: 10000 });
      await c.click('#lqr [data-a=foto-tomar]'); await c.waitForSelector('#lqr.congelada');
      await c.click('#lqr [data-a=foto-guardar]');
      await c.waitForSelector('#lqr', { state: 'hidden' });
    }
    ok(await hasta(() => sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='287' AND vigente=1") === '1', 10000), 'la nueva fotografía queda como la suya');
    ok(sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='287'") === '2', '…y la de antes queda en el historial (2 en total)');
    await adm.reload();
    await abrirEnPersonal(adm, 'RAMIRO ESTEBAN');
    ok(await hasta(() => adm.isVisible('#sec-foto .foto-per img')), '«Personal y permisos» ya enseña la fotografía nueva');
    await adm.context().close();

    // ── 4) El administrador de la planta también la quita ──
    const pl = await equipo(b, ses('planta'), 'ca_cdu_sesion', { escritorio: true });
    await pl.goto(CDU + 'personal.html');
    await abrirEnPersonal(pl, 'LUCIA FERNANDA');
    await pl.waitForSelector('#b-quitar-foto', { timeout: 8000 });
    await pl.click('#b-quitar-foto');
    ok(await hasta(() => pl.isVisible('#per-sin-foto')) && sql("SELECT COUNT(*) FROM personal_fotos WHERE clave='412' AND vigente=1") === '0', 'el administrador de la planta también la quita');
    await pl.context().close();

    // ── 5) ATC: «Personal y permisos» no tiene la sección (allá no hay fotografía de la persona) ──
    await post(ATC + 'api/index.php', 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
    const atc = await equipo(b, ses('admin'), 'ca_sesion', { escritorio: true });
    await atc.goto(ATC + 'personal.html');
    await abrirEnPersonal(atc, 'RAMIRO ESTEBAN');
    await atc.waitForFunction(() => !/Cargando permisos/.test(document.getElementById('permisos').textContent), null, { timeout: 8000 });
    ok(await atc.isHidden('#sec-foto'), 'ATC: la ficha de la persona no tiene la sección de la fotografía (como siempre)');
    const fa = await post(ATC + 'api/index.php', 'PADRON_FICHA', 'tok-admin', { codigo: '00287' });
    ok(fa.status === 'success' && fa.con_ficha === undefined && fa.foto_persona === undefined, 'ATC: PADRON_FICHA no manda nada de la fotografía');
    await atc.context().close();
    await c.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
