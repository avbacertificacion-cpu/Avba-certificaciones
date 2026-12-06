// El lector de QR rápido (CDU, js/lector-qr.js). Pedido del usuario: «Podemos mejorar la lectura de los qr, en las tablets es muy
// lenta la lectura». El QR lo lee ZXing (ZXing-C++ en WebAssembly, js/qr/zxing-worker.js) en un hilo aparte; jsQR queda de respaldo.
//  1) Al abrir la página se prepara ZXing (motor «zxing», versión 3.1.6) con su .wasm de la propia carpeta (nunca de internet).
//  2) La cámara se pide a 1920×1080.
//  3) Lee rápido un QR con el grano de una cámara frontal con poca luz (el grano que a jsQR lo detiene).
//  4) Mientras busca el QR, la pantalla no se traba (ZXing está en su hilo); con jsQR, en la misma imagen, sí se traba.
//  5) Un QR grande y borroso (muy cerca de una cámara de foco fijo): «Aleja un poco el QR»; al alejarlo, se lee.
//  6) Sin el .wasm (no llegó) la cámara sigue con jsQR y lee, y queda en el «Diagnóstico de la app» (una vez al día por equipo).
//  7) La política de seguridad (CSP) del sitio: con la de la raíz (sin 'wasm-unsafe-eval') ZXing no arranca; con la del .htaccess
//     de la planta, sí (y la página funciona igual).
// Contra las dos plantas (tests/referencia/plantas.sh). La cámara se simula (un lienzo). IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => { try { return execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { return ''; } };   // (la tabla de diagnósticos nace con el primero)
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', llave_envio: llave('punto1') };
const svgQR = t => 'data:image/svg+xml;base64,' + Buffer.from(execSync('php tests/referencia/php/qr_svg.php ' + JSON.stringify(t))).toString('base64');
const REGLAS = JSON.parse(fs.readFileSync(path.join(__dirname, '../../../api/plantas/cdu.json'), 'utf8')).tarjeta;
const OPC = { titulo: 'PRUEBA', digitosId: 5, qr: REGLAS.qr, prefijosTmp: (REGLAS.temporal || {}).prefijos || [] };

/* La cámara de la tableta, simulada (vertical, 720×1280): __escena(url, {lado, borroso, grano}) prepara 6 imágenes (con el grano
   distinto en cada una, como un video) y la cámara las pasa una tras otra; prepararlas antes deja la cámara simulada ligera, así lo
   que se mide es el lector. El QR va abajo, en el recuadro. */
function camara() {
  const W = 720, H = 1280, lienzo = document.createElement('canvas'); lienzo.width = W; lienzo.height = H;
  const g = lienzo.getContext('2d');
  window.__cam = { cuadros: [], i: 0, pedido: null };
  function fondo(c) { c.fillStyle = '#9aa5b1'; c.fillRect(0, 0, W, H); c.fillStyle = '#2f4f7f'; c.beginPath(); c.ellipse(360, 1180, 330, 420, 0, 0, 7); c.fill();
    c.fillStyle = '#c68e64'; c.beginPath(); c.ellipse(360, 420, 125, 160, 0, 0, 7); c.fill(); }
  window.__escena = (url, o) => new Promise(listo => {
    o = o || {};
    const arma = img => {
      const cuadros = [];
      for (let k = 0; k < 6; k++) {
        const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true });
        const t = document.createElement('canvas'); t.width = W; t.height = H; const tx = t.getContext('2d');
        fondo(tx);
        if (img) { const s = o.lado || 280; tx.fillStyle = '#fff'; tx.fillRect(360 - s / 2 - 20, 930 - s / 2 - 20, s + 40, s + 40); tx.drawImage(img, 360 - s / 2, 930 - s / 2, s, s); }
        x.filter = o.borroso ? 'blur(' + o.borroso + 'px)' : 'none'; x.drawImage(t, 0, 0); x.filter = 'none';
        if (o.grano) {
          const d = x.getImageData(0, 0, W, H), p = d.data;
          for (let j = 0; j < p.length; j += 4) { const n = (Math.random() + Math.random() + Math.random() - 1.5) * 2 * o.grano; p[j] += n; p[j + 1] += n; p[j + 2] += n; }
          x.putImageData(d, 0, 0);
        }
        cuadros.push(c);
      }
      window.__cam.cuadros = cuadros; listo();
    };
    if (!url) { arma(null); return; }
    const i = new Image(); i.onload = () => arma(i); i.src = url;
  });
  (function pinta() {
    const c = window.__cam.cuadros;
    if (c.length) g.drawImage(c[window.__cam.i++ % c.length], 0, 0); else fondo(g);
    setTimeout(pinta, 66);
  })();
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async (pedido) => { window.__cam.pedido = pedido; return lienzo.captureStream(15); };
  // Las pausas largas del hilo de la pantalla (lo que se siente «trabado»)
  window.__largas = [];
  try { new PerformanceObserver(l => l.getEntries().forEach(e => window.__largas.push(Math.round(e.duration)))).observe({ type: 'longtask' }); } catch (e) {}
}

async function tableta(b, antes) {
  const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses);
  await ctx.addInitScript(camara);
  if (antes) await antes(ctx);
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  await p.goto(CDU + 'accesos.html');
  await p.waitForFunction(() => window.CA_ARRANQUE_OK, null, { timeout: 15000 }).catch(() => {});
  return p;
}
/** Abre la cámara (leer) con la escena puesta y espera lo leído: { r, ms } (ms desde que se abrió la cámara) */
async function leer(p, ms) {
  return p.evaluate(async ([o, ms]) => {
    const t0 = performance.now();
    const r = await Promise.race([CA_LECTOR_QR.leer(o), new Promise(ok => setTimeout(() => ok({ tardo: true }), ms))]);
    const t = performance.now() - t0;
    if (r && r.tardo) document.querySelector('#lqr [data-a=cancelar]').click();      // (cierra la cámara)
    return { r, ms: Math.round(t) };
  }, [OPC, ms || 6000]);
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── 1) ZXing se prepara al abrir la página, con el .wasm de la propia carpeta ──
    const wasm = [];
    let p = await tableta(b, ctx => ctx.on('request', r => { if (/\.wasm(\?|$)/.test(r.url())) wasm.push(r.url()); }));
    await p.waitForFunction(() => CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    const m = await p.evaluate(() => CA_LECTOR_QR.motor());
    ok(m.motor === 'zxing' && m.version === '3.1.6' && !m.fallo, 'al abrir la página se prepara ZXing (versión 3.1.6): ' + JSON.stringify(m));
    ok(wasm.length >= 1 && wasm.every(u => u === CDU + 'js/qr/zxing_reader-3.1.6.wasm'), '…con su .wasm de la propia carpeta, nunca de internet: ' + wasm.join(', '));
    ok((await p.evaluate(() => CA_LECTOR_QR.disponible())).motor === 'zxing', 'disponible() dice con qué lee («zxing»)');

    // ── 2) La cámara se pide a 1920×1080 ──
    await p.evaluate(u => window.__escena(u, {}), svgQR('AVBA-0287'));
    let l = await leer(p);
    const pedido = await p.evaluate(() => window.__cam.pedido);
    ok(pedido && pedido.video && pedido.video.width && pedido.video.width.ideal === 1920 && pedido.video.height.ideal === 1080,
       'la cámara se pide a 1920×1080 (más detalle en cada cuadrito del QR): ' + JSON.stringify(pedido && pedido.video));
    ok(l.r && l.r.codigo === '00287' && l.r.qr === 'AVBA-0287', 'un QR limpio se lee: ' + JSON.stringify(l.r && { codigo: l.r.codigo, qr: l.r.qr }) + ' en ' + l.ms + ' ms');
    const insignia = () => p.evaluate(() => { const x = document.querySelector('#lqr .lqr-motor'); return x && !x.hidden ? x.textContent : ''; });
    ok(await insignia() === '⚡ Lector rápido', 'la cámara dice, debajo del subtítulo, con qué lee: «' + await insignia() + '»');

    // ── 3) Con grano (una cámara frontal con poca luz): ZXing lo lee rápido ──
    await p.evaluate(u => window.__escena(u, { grano: 10 }), svgQR('AVBA-0412'));
    l = await leer(p);
    ok(l.r && l.r.codigo === '00412', 'con el grano de una cámara con poca luz, ZXing lo lee: ' + (l.r && l.r.codigo) + ' en ' + l.ms + ' ms');
    ok(l.ms < 3000, '…rápido (menos de 3 s desde que se abre la cámara): ' + l.ms + ' ms');

    // ── 4) Mientras busca el QR (sin QR, con grano), la pantalla no se traba ──
    await p.evaluate(() => window.__escena(null, { grano: 10 }));
    await p.evaluate(() => { window.__largas = []; });
    l = await leer(p, 3500);
    const largasZX = await p.evaluate(() => window.__largas.slice());
    ok(l.r && l.r.tardo && largasZX.filter(d => d >= 100).length === 0,
       'con ZXing, 3.5 s buscando un QR con grano: ninguna pausa larga de la pantalla (≥ 100 ms) · pausas de 50 ms o más: ' + (largasZX.join(', ') || 'ninguna'));
    await p.context().close();

    // …y con jsQR (el respaldo) en las mismas imágenes, para comparar: aquí sí se traba
    p = await tableta(b, ctx => ctx.addInitScript(() => { window.CA_QR_SIN_ZXING = true; }));
    await p.waitForFunction(() => !!window.jsQR, null, { timeout: 10000 }).catch(() => {});
    ok((await p.evaluate(() => CA_LECTOR_QR.motor())).motor === 'jsqr', 'sin ZXing (CA_QR_SIN_ZXING) la cámara lee con jsQR');
    await p.evaluate(() => window.__escena(null, { grano: 10 }));
    await p.evaluate(() => { window.__largas = []; });
    await leer(p, 3500);
    const largasJs = await p.evaluate(() => window.__largas.slice());
    console.log('     (comparación) con jsQR en las mismas imágenes, pausas de 50 ms o más: ' + (largasJs.length ? largasJs.length + ', la mayor de ' + Math.max.apply(null, largasJs) + ' ms' : 'ninguna'));
    // …y jsQR sigue leyendo un QR limpio (el respaldo funciona)
    await p.evaluate(u => window.__escena(u, {}), svgQR('AVBA-0287'));
    l = await leer(p);
    ok(l.r && l.r.codigo === '00287', 'con jsQR (el respaldo), un QR limpio se lee: ' + (l.r && l.r.codigo) + ' en ' + l.ms + ' ms');
    ok(await p.evaluate(() => document.querySelector('#lqr .lqr-motor').textContent) === 'Lector básico', '…y la cámara dice «Lector básico»');
    await p.context().close();

    // ── 5) Un QR grande y borroso (muy cerca de una cámara de foco fijo): «Aleja un poco el QR»; al alejarlo, se lee ──
    p = await tableta(b);
    await p.waitForFunction(() => CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(u => window.__escena(u, { lado: 520, borroso: 10, grano: 2 }), svgQR('AVBA-0287'));
    const leyendo = p.evaluate(o => CA_LECTOR_QR.leer(o), OPC);
    const aviso = await p.waitForFunction(() => /Aleja un poco el QR/.test((document.querySelector('#lqr .lqr-estado') || {}).textContent || ''), null, { timeout: 8000 })
      .then(() => true, () => false);
    ok(aviso, 'un QR grande y borroso (muy cerca): la cámara dice «' + await p.textContent('#lqr .lqr-estado') + '»');
    await p.evaluate(u => window.__escena(u, { lado: 240, grano: 3 }), svgQR('AVBA-0287'));
    const r5 = await Promise.race([leyendo, new Promise(ok => setTimeout(() => ok(null), 6000))]);
    ok(r5 && r5.codigo === '00287', '…al alejarlo (más chico y nítido), se lee: ' + (r5 && r5.codigo));
    ok(!p.errores.length, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await p.context().close();

    // ── 6) Sin el .wasm (no llegó: sin señal la primera vez): sigue con jsQR, lee y queda en el «Diagnóstico de la app» ──
    const diag = () => +sql("SELECT COUNT(*) FROM app_diagnosticos WHERE texto LIKE '%lector rápido de QR%'") || 0;
    const diagAntes = diag();
    p = await tableta(b, ctx => ctx.route(/\.wasm(\?|$)/, r => r.abort('internetdisconnected')));
    await p.waitForFunction(() => CA_LECTOR_QR.motor().fallo, null, { timeout: 15000 }).catch(() => {});
    const m6 = await p.evaluate(() => CA_LECTOR_QR.motor());
    ok(m6.motor === 'jsqr' && /ZXing/.test(m6.fallo), 'si el .wasm no llega, la cámara sigue con jsQR: ' + JSON.stringify(m6));
    await p.evaluate(u => window.__escena(u, {}), svgQR('AVBA-0287'));
    l = await leer(p);
    ok(l.r && l.r.codigo === '00287', '…y lee: ' + (l.r && l.r.codigo) + ' en ' + l.ms + ' ms');
    await new Promise(r => setTimeout(r, 800));
    const d6 = sql("SELECT CONCAT_WS('|', tipo, cuenta, pantalla, LEFT(texto, 90)) FROM app_diagnosticos WHERE texto LIKE '%lector rápido de QR%' ORDER BY id DESC LIMIT 1");
    ok(diag() === diagAntes + 1 && /^otro\|punto1\|accesos\.html\|El lector rápido de QR \(ZXing\) no pudo arrancar/.test(d6),
       '…y queda en el «Diagnóstico de la app» de Administración (una vez): ' + d6.replace(/\\n|\n/g, ' / '));
    await p.reload();
    await p.waitForFunction(() => CA_LECTOR_QR.motor().fallo, null, { timeout: 15000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 800));
    ok(diag() === diagAntes + 1, '…y no se repite el mismo día en ese equipo');
    await p.context().close();

    // ── 7) La política de seguridad (CSP) del sitio: la de la raíz no deja compilar WebAssembly (sin 'wasm-unsafe-eval' ZXing no
    //       arranca y se queda jsQR); la del .htaccess de la planta (para las páginas y el hilo del lector) sí ──
    const RAIZ = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; " +
                 "media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'self'";   // la del .htaccess de la raíz del sitio
    const ht = fs.readFileSync(path.join(__dirname, '../../../.htaccess'), 'utf8');
    const PLANTA = ((/<FilesMatch "\(\\\.html\$\|\^zxing-worker\\\.js\$\)">\s*Header always set Content-Security-Policy "([^"]+)"/.exec(ht)) || [])[1] || '';
    ok(/'wasm-unsafe-eval'/.test(PLANTA) && PLANTA.replace(" 'wasm-unsafe-eval'", '') === RAIZ,
       'el .htaccess de la planta pone, para las páginas y el hilo del lector, la política de la raíz más \'wasm-unsafe-eval\'');
    const conCsp = csp => ctx => ctx.route(/\/controlaccesos-cdu\/(?:[^/?]*\.html|js\/qr\/zxing-worker\.js)(?:\?.*)?$/, async r => {
      const resp = await r.fetch();
      await r.fulfill({ response: resp, headers: Object.assign({}, resp.headers(), { 'content-security-policy': csp }) });
    });
    p = await tableta(b, conCsp(RAIZ));
    await p.waitForFunction(() => CA_LECTOR_QR.motor().fallo || CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    const m7a = await p.evaluate(() => CA_LECTOR_QR.motor());
    ok(m7a.motor === 'jsqr' && /ZXing/.test(m7a.fallo), 'con la política de la raíz (sin \'wasm-unsafe-eval\'), ZXing no arranca: ' + m7a.fallo.slice(0, 140) + '…');
    await p.context().close();
    p = await tableta(b, conCsp(PLANTA));
    await p.waitForFunction(() => CA_LECTOR_QR.motor().fallo || CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    const m7b = await p.evaluate(() => CA_LECTOR_QR.motor());
    ok(m7b.motor === 'zxing', 'con la política del .htaccess de la planta, ZXing arranca: ' + JSON.stringify(m7b));
    await p.evaluate(u => window.__escena(u, { grano: 10 }), svgQR('AVBA-0412'));
    l = await leer(p);
    ok(l.r && l.r.codigo === '00412', '…y lee (con grano): ' + (l.r && l.r.codigo) + ' en ' + l.ms + ' ms');
    ok(!p.errores.length, '…y la página funciona igual con esa política' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await p.context().close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
