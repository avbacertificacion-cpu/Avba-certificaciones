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
//  8) El hilo de ZXing entiende el mensaje de antes ({inv}) y el nuevo ({bin: local|fijo}); con dos QR en la imagen entrega el del
//     centro; con un «QR» que no se puede leer junto al verdadero, lee el verdadero (antes ZXing se detenía en el primero).
//  9) Con los botones (leer): la primera imagen en cuanto la cámara la tiene (sin los 300 ms fijos), una vibración y un clic suave
//     al leer (no el pitido), r.fotoLista (el JPEG de la credencial, aparte) en lugar de r.foto, y la cara sólo si la página la
//     pide (o.quiereCara → r.caraLista).
// 10) La tableta sola (continuo): el evento sale ANTES de dibujar la foto; sin sonido al leer, sólo el letrero gris «LEÍDO ·
//     consultando…»; sin acuse, el provisional «LEÍDA» sale sin tono; con LECTOR.recibido no sale; el resultado quita el letrero.
// 11) La medición en la planta: se manda a APP_DIAGNOSTICO (tipo 'medicion') en un momento libre, sólo tiempos (ni IDs ni
//     nombres, aunque la página los mande por error) y a lo más una vez cada 2 horas.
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
    //    (con borroso 10 ZXing ya lo lee en la imagen completa desde que pide todos los QR de la imagen: aquí, uno que no se lee)
    p = await tableta(b);
    await p.waitForFunction(() => CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(u => window.__escena(u, { lado: 520, borroso: 12, grano: 2 }), svgQR('AVBA-0287'));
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

    // ── 8) El hilo de ZXing: el mensaje de antes y el nuevo, dos QR en la imagen y un «QR» que no se lee junto al verdadero ──
    p = await tableta(b);
    const w8 = await p.evaluate(async ([u1, u2, uF]) => {
      const carga = u => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = u; });
      const [a, b2, f] = await Promise.all([carga(u1), carga(u2), carga(uF)]);
      const W = 760, c = document.createElement('canvas'); c.width = W; c.height = W;
      const g = c.getContext('2d', { willReadFrequently: true });
      const lienzo = dib => { g.fillStyle = '#9aa5b1'; g.fillRect(0, 0, W, W); dib(g); return g.getImageData(0, 0, W, W); };
      const wk = new Worker('js/qr/zxing-worker.js');
      await new Promise((ok, mal) => { wk.onmessage = e => (e.data.listo ? ok() : e.data.fallo ? mal(new Error(e.data.fallo)) : 0); });
      let id = 0;
      const lee = (img, extra) => new Promise(ok => {
        const mi = ++id; wk.onmessage = e => { if (e.data.id === mi) ok(e.data); };
        wk.postMessage(Object.assign({ id: mi, w: img.width, h: img.height, buf: img.data.buffer }, extra), [img.data.buffer]);
      });
      // Un «QR» que no se puede leer: el de AVBA-9999 con sus tres esquinas y lo demás al azar (21 cuadritos + 4 de margen)
      const falso = x => {
        const L = 300, m = L / 29, x0 = 20, y0 = 20; let s = 7;
        x.drawImage(f, x0, y0, L, L);
        for (let r = 0; r < 21; r++) for (let q = 0; q < 21; q++) {
          if ((r < 9 && q < 9) || (r < 9 && q >= 13) || (r >= 13 && q < 9)) continue;
          s = (s * 1103515245 + 12345) & 0x7fffffff;
          x.fillStyle = s & 0x10000 ? '#000' : '#fff'; x.fillRect(x0 + (q + 4) * m, y0 + (r + 4) * m, Math.ceil(m), Math.ceil(m));
        }
      };
      const uno = () => lienzo(x => x.drawImage(a, 230, 230, 300, 300));
      const dos = () => lienzo(x => { x.drawImage(b2, 16, 16, 150, 150); x.drawImage(a, 270, 270, 230, 230); });
      const conFalso = () => lienzo(x => { falso(x); x.drawImage(a, 420, 420, 230, 230); });
      const r = {
        viejo: await lee(uno(), { inv: false }), viejoInv: await lee(uno(), { inv: true }),
        local: await lee(uno(), { bin: 'local' }), fijo: await lee(uno(), { bin: 'fijo' }),
        dosLocal: await lee(dos(), { bin: 'local' }), dosFijo: await lee(dos(), { bin: 'fijo' }),
        falsoLocal: await lee(conFalso(), { bin: 'local' }), falsoFijo: await lee(conFalso(), { bin: 'fijo' }),
        soloFalso: await lee(lienzo(falso), { bin: 'local' })
      };
      wk.terminate();
      return r;
    }, [svgQR('AVBA-0001'), svgQR('AVBA-0287'), svgQR('AVBA-9999')]);
    const lee8 = x => x && x.valido ? x.texto : (x && x.puntos ? '(visto sin leer)' : '(nada)');
    ok(['viejo', 'viejoInv', 'local', 'fijo'].every(k => w8[k].texto === 'AVBA-0001' && typeof w8[k].ms === 'number'),
       'el hilo de ZXing entiende el mensaje de antes ({inv}) y el nuevo ({bin: local | fijo}): ' + ['viejo', 'viejoInv', 'local', 'fijo'].map(k => k + ' ' + lee8(w8[k])).join(' · '));
    ok(w8.dosLocal.texto === 'AVBA-0001' && w8.dosFijo.texto === 'AVBA-0001',
       'con dos QR en la imagen entrega el del centro (no el de la orilla: la siguiente persona de la fila): ' + lee8(w8.dosLocal) + ' / ' + lee8(w8.dosFijo));
    ok(w8.falsoLocal.texto === 'AVBA-0001' || w8.falsoFijo.texto === 'AVBA-0001',
       'con un «QR» que no se puede leer junto al verdadero, lee el verdadero: local ' + lee8(w8.falsoLocal) + ' · fijo ' + lee8(w8.falsoFijo));
    ok(!w8.soloFalso.valido, '…y el «QR» que no se puede leer solo nunca da una lectura: ' + lee8(w8.soloFalso));

    // ── 9) Con los botones (leer): sin los 300 ms fijos, la señal al leer, r.fotoLista y la cara sólo si se pide ──
    await p.waitForFunction(() => CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    await p.evaluate(() => {
      window.__osc = []; window.__vib = [];
      const st0 = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function () { window.__osc.push(this.frequency.value); return st0.apply(this, arguments); };
      navigator.vibrate = x => { window.__vib.push(x); return true; };
    });
    await p.evaluate(u => window.__escena(u, {}), svgQR('AVBA-0287'));
    const r9 = await p.evaluate(async o => {
      const pedidas = [];
      const r = await CA_LECTOR_QR.leer(Object.assign({}, o, { quiereCara: c => { pedidas.push(c); return true; } }));
      const sesion = CA_LECTOR_QR.medicion().sesiones.slice(-1)[0] || {};
      const foto = await r.fotoLista, cara = r.caraLista ? await r.caraLista : null;
      return { codigo: r.codigo, foto: r.foto, leidoEn: typeof r.leidoEn, f: foto.slice(0, 4), fl: foto.length, c: cara && cara.slice(0, 4), cl: cara ? cara.length : 0,
               pedidas, osc: window.__osc.slice(), vib: window.__vib.slice(), sesion };
    }, OPC);
    ok(r9.codigo === '00287' && r9.foto === undefined && r9.leidoEn === 'number' && r9.f === '/9j/' && r9.fl > 2000,
       'leer entrega r.fotoLista (el JPEG de la credencial, aparte: ' + r9.fl + ' caracteres en base64) y r.leidoEn; ya no r.foto');
    ok(r9.pedidas.join() === '00287' && r9.c === '/9j/' && r9.cl > 2000, 'con o.quiereCara (le pregunta por «' + r9.pedidas.join() + '»), r.caraLista: la cara de esa lectura (JPEG)');
    ok(r9.osc.length === 1 && r9.osc[0] === 520 && r9.vib.join() === '30',
       'al leer, un clic suave (' + r9.osc.join(', ') + ' Hz; el pitido es de 1650) y una vibración de ' + r9.vib.join() + ' ms');
    ok(typeof r9.sesion.gum_ms === 'number' && typeof r9.sesion.primera_ms === 'number' && r9.sesion.primera_ms < 150,
       'la primera imagen se analiza en cuanto la cámara la tiene (antes, 300 ms fijos): ' + r9.sesion.primera_ms + ' ms del video listo a la primera imagen');
    const r9b = await p.evaluate(async o => {
      const r = await CA_LECTOR_QR.leer(o), s = await CA_LECTOR_QR.leer(Object.assign({}, o, { foto: false }));
      return { cara: 'caraLista' in r, legado: CA_LECTOR_QR.caraDeLectura(r.codigo), foto: 'fotoLista' in s };
    }, OPC);
    ok(!r9b.cara && r9b.legado === '' && !r9b.foto, 'sin o.quiereCara no se aparta la cara (caraDeLectura da \'\') y con foto: false no hay r.fotoLista (el supervisor y el médico)');

    // ── 10) La tableta sola (continuo): primero la lectura, sin sonido, el letrero gris, el provisional sin tono y LECTOR.recibido ──
    await p.evaluate(() => {
      window.__osc = []; window.__fotos = [];
      const d0 = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (img) {
        if (arguments.length === 5 && img instanceof HTMLVideoElement) window.__fotos.push(performance.now());   // (la foto de la credencial)
        return d0.apply(this, arguments);
      };
    });
    await p.evaluate(([u, u2]) => { window.__qr2 = u2; return window.__escena(u, {}); }, [svgQR('AVBA-0287'), svgQR('AVBA-0412')]);
    const r10 = await p.evaluate(async o => {
      const ev = [], panel = () => { const x = document.querySelector('#lqr .lqr-panel'); return x.hidden ? '' : x.className + ' ' + x.textContent.slice(0, 20); };
      let acusar = false;
      CA_LECTOR_QR.addListener('lectura', r => {
        const t = performance.now();
        ev.push({ r, t, fotosAntes: window.__fotos.filter(x => x >= r.leidoEn).length, gris: document.querySelector('#lqr .lqr-leido').classList.contains('ver'), osc: window.__osc.length });
        if (acusar) CA_LECTOR_QR.recibido(r.codigo);
      });
      await CA_LECTOR_QR.continuo(Object.assign({}, o, { quiereCara: () => true }));
      const espera = (f, ms) => new Promise(ok => { const t0 = Date.now(); (function v() { if (f() || Date.now() - t0 > ms) ok(f()); else setTimeout(v, 20); })(); });
      await espera(() => ev.length >= 1, 6000);
      const a = ev[0] || {}, foto = a.r ? await a.r.fotoLista : '', cara = a.r && a.r.caraLista ? await a.r.caraLista : '';
      const fotosDespues = window.__fotos.filter(x => a.r && x >= a.r.leidoEn).length;
      await espera(() => /LEÍDA/.test(panel()), 4000);
      const provisional = panel(), oscProv = window.__osc.length;
      // Otra credencial, ahora con acuse de recibo: no sale el provisional; el letrero sigue hasta el resultado
      acusar = true;
      await window.__escena(window.__qr2, {});
      await espera(() => ev.length >= 2, 6000);
      await new Promise(ok => setTimeout(ok, 3200));
      const sinProv = panel(), grisSigue = document.querySelector('#lqr .lqr-leido').classList.contains('ver');
      await CA_LECTOR_QR.mostrar({ titulo: 'ENTRADA REGISTRADA', nombre: 'PERSONA DE PRUEBA', color: 'verde', segundos: 2, sonido: 'ok' });
      const grisTrasPanel = document.querySelector('#lqr .lqr-leido').classList.contains('ver'), m = CA_LECTOR_QR.medicion().lectura;
      await CA_LECTOR_QR.detener();
      return { n: ev.length, codigos: ev.map(x => x.r.codigo), fotosAntes: a.fotosAntes, fotosDespues, gris: a.gris, oscLeer: a.osc, foto: foto.slice(0, 4), cara: cara.slice(0, 4),
               provisional, oscProv, sinProv, grisSigue, grisTrasPanel, recibidos: m.recibido_ms && m.recibido_ms.n, resultados: m.resultado_ms && m.resultado_ms.n };
    }, OPC).catch(e => ({ error: String(e) }));
    ok(r10.n === 2 && r10.codigos.join() === '00287,00412', 'la lectura continua avisa cada credencial: ' + JSON.stringify(r10.codigos || r10));
    ok(r10.fotosAntes === 0 && r10.fotosDespues === 1 && r10.foto === '/9j/' && r10.cara === '/9j/',
       'el evento sale ANTES de dibujar la foto de la credencial (al avisar: ' + r10.fotosAntes + '; después: ' + r10.fotosDespues + '): r.fotoLista y r.caraLista llegan aparte');
    ok(r10.gris === true && r10.oscLeer === 0, 'al leer, sin sonido: sólo el letrero gris «LEÍDO · consultando…»');
    ok(/gris/.test(r10.provisional) && /LEÍDA/.test(r10.provisional) && r10.oscProv === 0,
       'sin acuse de la página, a los 2.5 s el provisional «LEÍDA» en gris y SIN el tono de «OK»: ' + r10.provisional);
    ok(r10.sinProv === '' && r10.grisSigue === true && r10.recibidos >= 1,
       'con LECTOR.recibido(codigo) no sale el provisional; el letrero gris sigue hasta el resultado: ' + JSON.stringify({ panel: r10.sinProv, gris: r10.grisSigue, recibidos: r10.recibidos }));
    ok(r10.grisTrasPanel === false && r10.resultados >= 1, 'el resultado (mostrar) quita el letrero y se mide de la lectura al panel: ' + JSON.stringify({ gris: r10.grisTrasPanel, resultados: r10.resultados }));

    // ── 11) La medición: en un momento libre, a APP_DIAGNOSTICO (tipo 'medicion'), sólo tiempos y a lo más una vez cada 2 horas ──
    await p.context().close();
    const enviados = [];
    p = await tableta(b, ctx => ctx.addInitScript(() => { window.CA_QR_MEDICION = { cadaMs: 0, libreMs: 400 }; }));
    p.on('request', rq => { const d = rq.postData() || ''; if (rq.method() === 'POST' && /APP_DIAGNOSTICO/.test(d)) enviados.push(d); });
    await p.waitForFunction(() => CA_LECTOR_QR.motor().motor === 'zxing', null, { timeout: 15000 }).catch(() => {});
    const antes11 = +sql("SELECT COUNT(*) FROM app_diagnosticos WHERE texto LIKE 'Medición del lector de QR%'") || 0;
    await p.evaluate(u => window.__escena(u, {}), svgQR('AVBA-0287'));
    l = await leer(p);
    await p.evaluate(() => CA_LECTOR_QR.anotar({ resultado_ms: 210, consulta: 'a_tiempo', consulta_ms: 123, php_ms: 4.5,
                                                 codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', consulta2: 'AVBA-0287' }));
    await new Promise(r => setTimeout(r, 1500));
    const env = enviados.map(x => { try { return JSON.parse(x); } catch (e) { return {}; } });
    const rep = env[0] && env[0].payload && env[0].payload.reportes && env[0].payload.reportes[0] || {};
    const inf = (() => { try { return JSON.parse(String(rep.texto || '').slice(String(rep.texto || '').indexOf('{'))); } catch (e) { return {}; } })();
    ok(l.r && l.r.codigo === '00287' && env.length === 1 && rep.tipo === 'medicion' && rep.pantalla === 'accesos.html',
       'al cerrar la cámara, en un momento libre, la medición va a APP_DIAGNOSTICO con el tipo «medicion»: ' + env.length + ' envío(s), tipo ' + rep.tipo);
    const s11 = (inf.sesiones || [])[0] || {};
    ok(typeof s11.gum_ms === 'number' && typeof s11.primera_ms === 'number' && s11.ajustes && s11.ajustes.width && inf.imagen && inf.imagen.captura_ms &&
       inf.imagen.lector_ms && inf.imagen.ida_vuelta_ms && inf.consulta && inf.consulta.a_tiempo === 1 && inf.consulta.ms && inf.consulta.php_ms &&
       inf.lectura.resultado_botones_ms && inf.apis && typeof inf.apis.VideoFrame === 'boolean' && inf.navegador,
       'trae los tiempos de la cámara (getUserMedia ' + s11.gum_ms + ' ms, primera imagen ' + s11.primera_ms + ' ms, ' + JSON.stringify(s11.ajustes) +
       '), de cada imagen (captura p50 ' + (inf.imagen && inf.imagen.captura_ms && inf.imagen.captura_ms.p50) + ' ms, ZXing p50 ' + (inf.imagen && inf.imagen.lector_ms && inf.imagen.lector_ms.p50) +
       ' ms), lo que anotó la página y qué tiene el navegador');
    ok(!/AVBA-0287|00287|RAMIRO|VILLARREAL/.test(enviados.join('')), '…y ni IDs ni nombres (aunque la página los mande por error a anotar)');
    await new Promise(r => setTimeout(r, 500));
    ok((+sql("SELECT COUNT(*) FROM app_diagnosticos WHERE texto LIKE 'Medición del lector de QR%'") || 0) === antes11 + 1, '…y queda en el «Diagnóstico de la app»');
    await p.evaluate(() => { window.CA_QR_MEDICION.cadaMs = 2 * 3600 * 1000; });
    await p.evaluate(u => window.__escena(u, {}), svgQR('AVBA-0412'));
    l = await leer(p);
    await new Promise(r => setTimeout(r, 1500));
    ok(l.r && l.r.codigo === '00412' && enviados.length === 1, 'otra lectura al rato no manda otra medición (a lo más una cada 2 horas por equipo): ' + enviados.length + ' envío(s)');
    ok(!p.errores.length, 'sin errores en la página' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await p.context().close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
